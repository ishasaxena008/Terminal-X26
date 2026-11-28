"""Engine tests. Owner: Person 2.   Run: cd backend && .venv/bin/python -m pytest -q tests/test_engine.py"""
import asyncio
import os
import tempfile
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

os.environ.setdefault("SIGNALGRID_DB", os.path.join(tempfile.mkdtemp(), "test.db"))
os.environ["WATCHER_ENABLED"] = "false"
os.environ["GEMINI_API_KEY"] = ""   # templates only in tests

import pytest  # noqa: E402

from app import events  # noqa: E402
from app.engine import (check_competitor, content_hash, detect_changes, extract_items,  # noqa: E402
                        is_duplicate, normalize_product)
from app.engine.fetch import html_to_text  # noqa: E402

FX = Path(__file__).parent / "fixtures_engine"
OUR = [{"product": "Latte", "price": 4.75}, {"product": "Blueberry Muffin", "price": 3.25}]


def page(name):
    html = (FX / name).read_text()
    data = extract_items(html_to_text(html), html)
    data["competitor_id"] = 1
    return data


# ---------- extraction ----------
def test_extract_from_data_attributes():
    d = page("daily_grind_base.html")
    assert len(d["items"]) == 8
    latte = next(i for i in d["items"] if i["product"] == "Latte")
    assert latte["price"] == 4.75 and latte["size_oz"] == 12 and latte["price_per_oz"] == pytest.approx(0.396, abs=0.001)
    assert d["policies"] and d["fees"] == []


def test_extract_heuristic_without_html():
    html = (FX / "bean_there_base.html").read_text()
    items = extract_items(html_to_text(html), "")["items"]
    assert len(items) == 8
    assert {i["product"] for i in items} >= {"Latte", "Drip Coffee", "Blueberry Muffin"}


def test_normalize_product():
    assert normalize_product("Caffè Latte (12 oz)") == "Latte"
    assert normalize_product("Iced Matcha") == "Matcha Latte"
    assert normalize_product("Cold Brew 16oz") == "Cold Brew"


# ---------- change detection ----------
def test_price_drop_is_high():
    ch = detect_changes(page("daily_grind_base.html"), page("daily_grind_cut.html"), OUR, "Daily Grind")
    drop = next(c for c in ch if c.kind == "price_down")
    assert drop.severity == "high" and drop.product == "Latte"
    assert (drop.before, drop.after) == (4.75, 3.95) and drop.pct == pytest.approx(-16.8, abs=0.1)
    assert "Daily Grind cut its latte from $4.75 to $3.95" in drop.summary and "below yours" in drop.summary


def test_new_fee_is_high():
    ch = detect_changes(page("daily_grind_base.html"), page("daily_grind_cut.html"), OUR, "Daily Grind")
    fee = next(c for c in ch if c.kind == "fee_added")
    assert fee.severity == "high" and "Oat milk" in fee.summary


def test_shrinkflation_is_medium():
    ch = detect_changes(page("bean_there_base.html"), page("bean_there_shrunk.html"), OUR, "Bean There Café")
    assert [c.kind for c in ch] == ["shrinkflation"]
    assert ch[0].severity == "medium" and (ch[0].before, ch[0].after) == (4.0, 3.0)


def test_no_change_no_alerts():
    d = page("daily_grind_base.html")
    assert detect_changes(d, d, OUR, "X") == []


def test_small_change_is_medium_and_other_kinds():
    prev = {"competitor_id": 1, "items": [{"product": "Latte", "price": 4.75, "size_oz": 12},
                                          {"product": "Croissant", "price": 3.5, "size_oz": None}],
            "fees": ["Delivery fee: $1"], "policies": ["Open 7-5"]}
    new = {"competitor_id": 1, "items": [{"product": "Latte", "price": 4.50, "size_oz": 12},
                                         {"product": "Bagel", "price": 2.0, "size_oz": None}],
           "fees": [], "policies": ["Open 8-4"]}
    kinds = {c.kind: c for c in detect_changes(prev, new, OUR, "X")}
    assert kinds["price_down"].severity == "medium"        # 5% drop
    assert kinds["item_added"].severity == "low" and kinds["item_removed"].severity == "low"
    assert kinds["fee_removed"].severity == "low" and kinds["policy_changed"].severity == "medium"


def test_big_drop_on_product_we_dont_sell_is_low():
    prev = {"competitor_id": 1, "items": [{"product": "Bagel", "price": 4.0, "size_oz": None}], "fees": [], "policies": []}
    new = {"competitor_id": 1, "items": [{"product": "Bagel", "price": 2.0, "size_oz": None}], "fees": [], "policies": []}
    assert detect_changes(prev, new, OUR, "X")[0].severity == "low"


# ---------- snapshots ----------
def test_snapshot_hash_ignores_whitespace():
    assert content_hash("Latte  $4.75\n") == content_hash(" latte $4.75")
    assert is_duplicate(content_hash("a b"), "a   b") and not is_duplicate(content_hash("a"), "b")
    assert not is_duplicate(None, "a")


# ---------- end to end: fetch -> detect -> save -> events (a tiny local web server) ----------
@pytest.fixture
def site(tmp_path):
    handler = partial(SimpleHTTPRequestHandler, directory=str(tmp_path))
    handler.log_message = lambda *a, **k: None
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield tmp_path, f"http://127.0.0.1:{srv.server_port}"
    srv.shutdown()


def test_check_competitor_end_to_end(site):
    from sqlmodel import select
    from app.db import init_db, new_session
    from app.models import Change, Competitor, OurMenuItem, Snapshot

    root, base = site
    (root / "dg.html").write_text((FX / "daily_grind_base.html").read_text())
    init_db()
    with new_session() as s:
        if not s.exec(select(OurMenuItem).where(OurMenuItem.product == "Latte")).first():
            s.add(OurMenuItem(product="Latte", price=4.75, size_oz=12))
        c = Competitor(name="E2E Grind", slug=f"e2e-{time.time_ns()}", kind="web", url=f"{base}/dg.html")
        s.add(c); s.commit(); s.refresh(c)
        base_items = page("daily_grind_base.html")
        s.add(Snapshot(competitor_id=c.id, source="seed", content_hash="seed", text="",
                       items=base_items["items"], fees=[], policies=base_items["policies"]))
        s.commit()
        n0 = len(events.recent)

        assert asyncio.run(check_competitor(s, c)) == []        # first scan: same as baseline -> nothing
        (root / "dg.html").write_text((FX / "daily_grind_cut.html").read_text())
        t0 = time.perf_counter()
        changes = asyncio.run(check_competitor(s, c))
        elapsed = time.perf_counter() - t0
        assert sorted(ch.kind for ch in changes) == ["fee_added", "price_down"]
        assert all(ch.severity == "high" and ch.id for ch in changes)
        assert elapsed < 1.5, f"demo-site check took {elapsed:.2f}s"

        assert asyncio.run(check_competitor(s, c)) == []        # unchanged page -> no duplicate snapshot
        assert len(s.exec(select(Snapshot).where(Snapshot.competitor_id == c.id)).all()) == 3
        types = [e["type"] for e in list(events.recent)[n0:]]
        assert types.count("change_detected") == 2 and "scan_started" in types and "scan_finished" in types
        assert s.get(Competitor, c.id).status == "ok"


def test_unreachable_site_emits_error_and_does_not_crash():
    from app.db import init_db, new_session
    from app.models import Competitor
    init_db()
    with new_session() as s:
        c = Competitor(name="Dead", slug=f"dead-{time.time_ns()}", kind="web", url="http://127.0.0.1:9/nope")
        s.add(c); s.commit(); s.refresh(c)
        n0 = len(events.recent)
        assert asyncio.run(check_competitor(s, c)) == []
        assert any(e["type"] == "error" for e in list(events.recent)[n0:])
        assert s.get(Competitor, c.id).status == "error"


# ---------- Nimble (mocked: no real key/network needed) ----------
def test_nimble_used_for_real_urls_and_falls_back(monkeypatch):
    from app.engine import fetch
    calls = []
    good = "<html><body>" + "<p>Pilot Coffee latte $4.50 menu page text</p>" * 3 + "</body></html>"

    async def fake_post(payload, key):
        calls.append(payload)
        return {"status": "success", "data": {"html": good}}

    async def robots_ok(url):
        return True

    monkeypatch.setenv("NIMBLE_API_KEY", "k"); monkeypatch.setenv("USE_NIMBLE", "true")
    monkeypatch.setattr(fetch, "_nimble_post", fake_post); monkeypatch.setattr(fetch, "_robots_allows", robots_ok)
    r = asyncio.run(fetch.fetch_page("https://example-cafe.com/menu"))
    assert r["source"] == "nimble" and "Pilot Coffee" in r["text"]
    assert calls[0]["url"] == "https://example-cafe.com/menu" and calls[0]["formats"] == ["html"]

    # local/demo URLs never go to Nimble
    calls.clear()
    async def fake_local(url):
        return "<html><body>" + "x " * 40 + "</body></html>"
    monkeypatch.setattr(fetch, "_httpx_fetch", fake_local)
    assert asyncio.run(fetch.fetch_page("http://localhost:8200/daily-grind"))["source"] == "httpx"
    assert calls == []

    # Nimble failure -> falls back to httpx (which also fails here -> clean error, no crash of the process)
    async def boom(payload, key):
        raise RuntimeError("nimble down")
    async def fake_httpx(url):
        return good
    monkeypatch.setattr(fetch, "_nimble_post", boom); monkeypatch.setattr(fetch, "_httpx_fetch", fake_httpx)
    assert asyncio.run(fetch.fetch_page("https://example-cafe.com/menu"))["source"] == "httpx"

    # no key -> straight to httpx
    monkeypatch.setenv("NIMBLE_API_KEY", "")
    assert asyncio.run(fetch.fetch_page("https://example-cafe.com/menu"))["source"] == "httpx"



# ---------- Gemini last-resort extraction (mocked) ----------
def test_gemini_fallback_only_when_nothing_else_works_and_rejects_invented_prices(monkeypatch):
    from app import llm
    text = "Our menu\nHouse blend, big cup .... 3.80\nOat flat white 5.20\n"   # no $ signs: regexes find nothing
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "generate_json", lambda *a, **k: {
        "items": [{"product": "Flat White", "price": 5.20, "size_oz": None},
                  {"product": "Drip", "price": 3.80, "size_oz": 12},
                  {"product": "Invented Latte", "price": 9.99, "size_oz": 12}],      # not on the page
        "fees": ["Delivery fee $2"], "policies": []})
    d = extract_items(text, "")
    assert [(i["product"], i["price"]) for i in d["items"]] == [("Flat White", 5.2), ("Drip Coffee", 3.8)]
    assert d["fees"] == ["Delivery fee $2"]

    # a page the normal path can read never calls the LLM
    monkeypatch.setattr(llm, "generate_json", lambda *a, **k: pytest.fail("LLM should not be called"))
    html = (FX / "daily_grind_base.html").read_text()
    assert len(extract_items(html_to_text(html), html)["items"]) == 8


def test_gemini_fallback_without_key_returns_nothing(monkeypatch):
    from app import llm
    monkeypatch.setattr(llm, "available", lambda: False)
    assert extract_items("Some words with no prices at all", "")["items"] == []

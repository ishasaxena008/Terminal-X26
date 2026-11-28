"""API smoke tests. Owner: Person 1.   Run: cd backend && python -m pytest -q tests/test_api.py"""
import os
import tempfile

os.environ["SIGNALGRID_DB"] = os.path.join(tempfile.mkdtemp(), "test.db")
os.environ["WATCHER_ENABLED"] = "false"
os.environ["API_TOKEN"] = "testtoken"
os.environ["GEMINI_API_KEY"] = ""   # templates only in tests

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import events  # noqa: E402
from app.db import new_session  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Change, utcnow  # noqa: E402

H = {"Authorization": "Bearer testtoken"}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        c.post("/api/reset", headers=H)
        yield c


def types_since(n):
    return [e["type"] for e in list(events.recent)[n:]]


def test_health(client):
    assert client.get("/api/health").json() == {"ok": True}


def test_state_shape(client):
    s = client.get("/api/state").json()
    for k in ("our_menu", "competitors", "grid", "threats", "insights", "signals", "research", "listening", "last_scan_at"):
        assert k in s
    assert len(s["competitors"]) == 4
    assert len(s["our_menu"]) == 8
    g = s["grid"]
    assert g["columns"][0] == {"slug": "us", "name": "Priya's Café", "is_us": True}
    cell = next(c for c in g["cells"] if c["slug"] == "daily-grind" and c["product"] == "Latte")
    assert cell["price"] == 4.75 and cell["delta_pct"] == 0.0
    for k in ("product", "slug", "price", "size_oz", "price_per_oz", "source", "delta_pct", "cheapest"):
        assert k in cell
    assert any(c["source"] == "phone" for c in g["cells"])
    assert {t["slug"] for t in s["threats"]} == {"daily-grind", "bean-there", "joes-bakery", "starbucks"}
    assert any(sig["type"] == "opening" and sig["demo"] for sig in s["signals"])


def test_writes_need_token(client):
    assert client.post("/api/ask", json={"question": "hi"}).status_code == 401


def test_history(client):
    h = client.get("/api/history", params={"competitor": "bean-there", "product": "Latte", "days": 30}).json()
    assert len(h) == 1 and h[0]["competitor"] == "bean-there"
    prices = [p["price"] for p in h[0]["points"]]
    assert 4.75 in prices and prices[-1] == 4.95


def test_change_to_approval_flow(client):
    # simulate what the engine does for the main scenario
    with new_session() as s:
        from app import brain, schemas
        dg = schemas.competitor_by_slug(s, "daily-grind")
        ch = Change(competitor_id=dg.id, detected_at=utcnow(), kind="price_down", product="Latte", before=4.75,
                    after=3.95, pct=-16.84, severity="high",
                    summary="Daily Grind cut its latte from $4.75 to $3.95 (−17%), now 17% below yours.")
        s.add(ch)
        s.commit()
        s.refresh(ch)
        n = len(events.recent)
        events.emit("change_detected", schemas.change_out(s, ch))
        ins = brain.on_change(s, ch)
        t = types_since(n)
        assert "ui_action" in t           # auto-focus hook
        assert "insight" in t and "action_suggested" in t
        assert ins.connection and "Corner Bean" in ins.connection

    a = client.post("/api/actions/select", json={"option_text": "run the weekend promo"}, headers=H).json()
    assert a["status"] == "awaiting_approval" and a["kind"] == "promo"
    assert client.get("/api/state").json()["our_menu"][0]["price"] == 4.75   # nothing changes before approval
    ok = client.post("/api/approve", headers=H).json()
    assert ok["status"] == "approved"
    latte = next(m for m in client.get("/api/state").json()["our_menu"] if m["product"] == "Latte")
    assert latte["price"] == a["draft"]["new_price"]


def test_ask_with_hover(client):
    client.post("/api/context", headers=H, json={"element_id": "cell:daily-grind:Latte", "kind": "price_cell",
                                                 "competitor": "daily-grind", "product": "Latte",
                                                 "label": "Daily Grind latte"})
    out = client.post("/api/ask", headers=H, json={"question": "why did this drop?"}).json()
    assert out["anchor"] == "cell:daily-grind:Latte"
    assert "3.95" in out["answer"] and out["sources"]


def test_voiceos_header_emits_toast(client):
    n = len(events.recent)
    client.post("/api/ui", headers={**H, "X-Source": "voiceos"}, json={"command": "show me Daily Grind over the last month"})
    evs = list(events.recent)[n:]
    vc = next(e for e in evs if e["type"] == "voice_command")
    assert vc["payload"]["tool"] == "show" and "Daily Grind" in vc["payload"]["text"]
    ui = next(e for e in evs if e["type"] == "ui_action")
    assert ui["payload"]["action"] in ("zoom", "filter")   # the web view treats both the same
    assert ui["payload"]["params"].get("competitor") == "daily-grind"


def test_mentions_and_listen(client):
    assert client.post("/api/listen", headers=H, json={"on": True}).json() == {"on": True}
    out = client.post("/api/mentions", headers=H, json={"text": "apparently a new café called Pilot Coffee opened near Dundas Square", "source": "listen"}).json()
    assert "Pilot Coffee" in out["entities"]
    assert client.get("/api/state").json()["listening"] is True
    client.post("/api/listen", headers=H, json={"on": False})


def test_misc_endpoints(client):
    assert isinstance(client.get("/api/briefing").json()["sentences"], list)
    for p in ("/api/changes", "/api/signals", "/api/threats", "/api/insights", "/api/research", "/api/competitors"):
        assert client.get(p).status_code == 200
    assert client.post("/api/scan/daily-grind", headers=H).status_code in (200, 504)


def test_ws_receives_events(client):
    with client.websocket_connect("/ws") as ws:
        assert ws.receive_json()["type"] == "hello"
        client.post("/api/debug/emit", headers=H, json={"type": "toast", "payload": {"text": "hi"}})
        msg = ws.receive_json()
        assert msg["type"] == "toast"


def test_reset_is_clean_and_fast(client):
    import time
    t0 = time.time()
    assert client.post("/api/reset", headers=H).json() == {"ok": True}
    assert time.time() - t0 < 5
    s = client.get("/api/state").json()
    assert s["insights"][0]["change"]["competitor_slug"] == "bean-there"
    latte = next(m for m in s["our_menu"] if m["product"] == "Latte")
    assert latte["price"] == 4.75


def test_threat_breakdown_adds_up(client):
    client.post("/api/reset", headers=H)
    for t in client.get("/api/threats").json():
        b = client.get(f"/api/threats/{t['slug']}/breakdown").json()
        assert b["score"] == t["score"]
        assert sum(f["points"] for f in b["factors"]) == t["score"]
        assert {f["key"] for f in b["factors"]} == {"distance", "drops", "opening", "gap", "reviews"}
    assert client.get("/api/threats/nope/breakdown").status_code == 404

"""Brain tests. Owner: Person 3.   Run: cd backend && .venv/bin/python -m pytest -q tests/test_brain.py
Everything here runs with NO Gemini key (template tier) - that is the demo-safe fallback."""
import os
import tempfile
from datetime import timedelta

os.environ.setdefault("SIGNALGRID_DB", os.path.join(tempfile.mkdtemp(), "test.db"))
os.environ["WATCHER_ENABLED"] = "false"
os.environ["GEMINI_API_KEY"] = ""
os.environ["GOOGLE_API_KEY"] = ""

import pytest  # noqa: E402
from sqlmodel import select  # noqa: E402

from app import brain, events, llm  # noqa: E402
from app.brain import threat  # noqa: E402
from app.db import init_db, new_session, wipe_db  # noqa: E402
from app.models import Action, Change, Competitor, Insight, OurMenuItem, utcnow  # noqa: E402
from app import seed  # noqa: E402


@pytest.fixture()
def s():
    init_db()
    with new_session() as session:
        wipe_db(session)
        seed.seed(session)
        yield session


def slug_id(s, slug):
    return s.exec(select(Competitor).where(Competitor.slug == slug)).first().id


def demo_change(s):
    ch = Change(competitor_id=slug_id(s, "daily-grind"), kind="price_down", product="Latte", before=4.75, after=3.95,
                pct=-16.8, severity="high", detected_at=utcnow(),
                summary="Daily Grind cut its latte from $4.75 to $3.95 (−17%), now 17% below yours.")
    s.add(ch); s.commit(); s.refresh(ch)
    return ch


def fee_change(s):
    ch = Change(competitor_id=slug_id(s, "daily-grind"), kind="fee_added", severity="high", detected_at=utcnow(),
                summary="Daily Grind added a new fee: Oat milk surcharge: $0.50.")
    s.add(ch); s.commit(); s.refresh(ch)
    return ch


def acts(s, ins):
    return s.exec(select(Action).where(Action.insight_id == ins.id)).all()


# ---------- insight, connection, actions ----------
def test_demo_change_gives_insight_connection_and_three_actions(s):
    n0 = len(events.recent)
    ins = brain.on_change(s, demo_change(s))
    assert sorted(a.kind for a in acts(s, ins)) == ["hold", "match", "promo"]
    labels = {a.kind: a.label for a in acts(s, ins)}
    assert labels["match"] == "Match: latte $3.95" and labels["promo"] == "Weekend latte $3.75 Sat–Sun"
    assert ins.connection == "Daily Grind cut its latte 3 days after Corner Bean opened 200m away."
    types = [e["type"] for e in list(events.recent)[n0:]]
    assert {"insight", "action_suggested", "threat_updated"} <= set(types)


def test_fee_change_also_gets_three_actions(s):
    ins = brain.on_change(s, fee_change(s))
    assert sorted(a.kind for a in acts(s, ins)) == ["hold", "match", "promo"]
    assert "fee" in ins.connection and "Corner Bean" in ins.connection


def test_no_connection_when_data_shows_none(s):
    ch = Change(competitor_id=slug_id(s, "bean-there"), kind="price_down", product="Latte", before=4.95, after=4.50,
                severity="medium", detected_at=utcnow(), summary="Bean There Café cut its latte from $4.95 to $4.50.")
    s.add(ch); s.commit(); s.refresh(ch)
    assert brain.on_change(s, ch).connection is None


# ---------- select -> approve ----------
def test_weekend_promo_then_approve_updates_our_menu(s):
    brain.on_change(s, demo_change(s))
    a = brain.select_action(s, None, "run the weekend promo")
    assert a.kind == "promo" and a.status == "awaiting_approval"
    assert a.draft["new_price"] == 3.75 and "3.75" in a.draft["promo_post"] and "3.75" in a.draft["email"]
    assert s.exec(select(OurMenuItem).where(OurMenuItem.product == "Latte")).first().price == 4.75   # nothing yet
    done = brain.approve(s, None)
    assert done.status == "approved"
    assert s.exec(select(OurMenuItem).where(OurMenuItem.product == "Latte")).first().price == 3.75


def test_weekend_promo_still_finds_the_latte_promo_after_a_fee_alert(s):
    """Regression: the newest insight (the fee) must not hide the latte promo."""
    brain.on_change(s, demo_change(s))
    brain.on_change(s, fee_change(s))
    a = brain.select_action(s, None, "run the weekend promo")
    assert a.draft.get("new_price") == 3.75


def test_match_hold_and_deny(s):
    brain.on_change(s, demo_change(s))
    assert brain.select_action(s, None, "match it").draft["new_price"] == 3.95
    assert brain.select_action(s, None, "hold").kind == "hold"
    d = brain.deny(s, None)
    assert d.status == "dismissed"
    assert brain.approve(s, None) is None                                   # nothing pending any more
    assert s.exec(select(OurMenuItem).where(OurMenuItem.product == "Latte")).first().price == 4.75


def test_select_with_nothing_suggested_returns_none(s):
    assert brain.select_action(s, None, "run the promo") is None


# ---------- ask ----------
def hover_latte():
    return {"element_id": "cell:daily-grind:Latte", "kind": "price_cell", "competitor": "daily-grind", "product": "Latte", "label": "x"}


def test_ask_hover_cites_the_change(s):
    ch = demo_change(s)
    brain.on_change(s, ch)
    out = brain.ask(s, "why did this drop?", hover_latte(), None)
    assert "3.95" in out["answer"] and out["anchor"] == "cell:daily-grind:Latte"
    assert {"type": "change", "id": ch.id} == {k: out["sources"][0][k] for k in ("type", "id")}
    assert any(x["type"] == "signal" for x in out["sources"])               # the Corner Bean link
    assert 1 <= out["answer"].count(". ") + 1 <= 2


def test_ask_no_data_and_investment(s):
    assert brain.ask(s, "what is the weather?", None, None)["answer"] == "I don't have data on that."
    assert brain.ask(s, "should I buy Starbucks stock?", None, None)["answer"] == "I don't give investment advice."


def test_ask_worry_uses_threat_and_named_competitor(s):
    brain.on_change(s, demo_change(s))
    out = brain.ask(s, "should I worry about Daily Grind?", None, None)
    assert "threat score" in out["answer"] and out["sources"]


def test_ask_compare_these(s):
    hv = {"element_id": "cell:daily-grind:Latte", "kind": "price_cell", "competitor": "daily-grind", "product": "Latte"}
    pv = {"element_id": "cell:bean-there:Latte", "kind": "price_cell", "competitor": "bean-there", "product": "Latte"}
    out = brain.ask(s, "compare these", hv, pv)
    assert "cheaper" in out["answer"] and len(out["sources"]) >= 2


# ---------- voice UI parser ----------
@pytest.mark.parametrize("text,action,params", [
    ("show me Daily Grind over the last month", "zoom", {"competitor": "daily-grind", "days": 30}),
    ("go back", "back", {}),
    ("compare these", "compare", {}),
    ("full screen the chart", "fullscreen", {"target": "timeline"}),
    ("show me Daily Grind over the last two weeks", "zoom", {"competitor": "daily-grind", "days": 14}),
    ("only show lattes", "filter", {"product": "Latte"}),
])
def test_ui_regex(s, text, action, params):
    out = brain.parse_ui_command(text)
    assert out["action"] == action and out["params"] == params and out["toast"]


def test_ui_toast_and_unknown(s):
    assert brain.parse_ui_command("show me Daily Grind over the last month")["toast"] == "Showing Daily Grind · last 30 days"
    assert brain.parse_ui_command("sing me a song")["action"] == "highlight"


# ---------- threat ----------
def test_threat_score_known_input():
    # gap 21% (clamped to 20% -> 40), one latte cut (+10), 250 m (+20), opening (+10), reviews 0  => 80
    parts = threat.score_parts(0.21, ["Latte"], 250, True, 0)
    assert threat.total(parts) == 80
    assert threat.reason(parts, "↑") == "Threat ↑: prices 21% below you, cut latte this week"
    # they are pricier, far away, nothing happening
    assert threat.total(threat.score_parts(-0.04, [], 1500, False, 0)) == 0
    assert threat.reason(threat.score_parts(-0.04, [], 1500, False, 0), "") == "Low threat"
    # caps: 3 drops count 20 max; review trend clamps to +-10; total never above 100
    assert threat.total(threat.score_parts(0.5, ["a", "b", "c"], 100, True, 25 if False else 10)) <= 100
    assert threat.review_points(["Daily Grind rated 5-star by locals"] * 5) == 10
    assert threat.review_points(["customers complain about Daily Grind"]) == -5


def test_recompute_moves_after_the_cut(s):
    before = {t.competitor_id: t.score for t in brain.recompute_threats(s)}
    ch = demo_change(s)
    from app.models import Item
    s.add(Item(competitor_id=ch.competitor_id, product="Latte", price=3.95, size_oz=12, source="web"))
    s.commit()
    after = {t.competitor_id: t for t in brain.recompute_threats(s)}
    dg = slug_id(s, "daily-grind")
    assert after[dg].score > before[dg] and after[dg].reason.startswith("Threat ↑")


# ---------- briefing ----------
def test_briefing_three_to_five_sentences_and_speak_event(s):
    brain.on_change(s, demo_change(s))
    n0 = len(events.recent)
    b = brain.briefing(s)
    assert 3 <= len(b["sentences"]) <= 5 and "−" not in b["text"]
    assert any(e["type"] == "speak" for e in list(events.recent)[n0:])
    assert "cut its latte" in b["text"]


def test_briefing_quiet_day(s):
    b = brain.briefing(s)
    assert 3 <= len(b["sentences"]) <= 5 and "Quiet" in b["sentences"][0]


# ---------- Gemini guard rails (mocked) ----------
def test_llm_invented_numbers_and_ids_are_rejected(s, monkeypatch):
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "generate_json", lambda *a, **k: {
        "text": "Daily Grind slashed its latte to $1.99.",                       # invented price
        "connection": "Daily Grind cut after Joe's opened.", "used": ["signal:999"]})   # unknown id
    ins = brain.on_change(s, demo_change(s))
    assert "1.99" not in ins.text and ins.text.startswith("Daily Grind cut its latte from $4.75")
    assert ins.connection == "Daily Grind cut its latte 3 days after Corner Bean opened 200m away."


def test_llm_valid_answer_is_used(s, monkeypatch):
    ch = demo_change(s)
    brain.on_change(s, ch)
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "generate_json", lambda *a, **k: {"answer": "It dropped from $4.75 to $3.95.", "used": ["f1"]})
    out = brain.ask(s, "why did this drop?", hover_latte(), None)
    assert out["answer"] == "It dropped from $4.75 to $3.95." and out["sources"][0]["id"] == ch.id
    monkeypatch.setattr(llm, "generate_json", lambda *a, **k: {"answer": "It dropped 40% because of a sale.", "used": ["f1"]})
    assert "40%" not in brain.ask(s, "why did this drop?", hover_latte(), None)["answer"]

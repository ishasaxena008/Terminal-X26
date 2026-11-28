"""Smoke and unit tests for Person 3: The Brain (`backend/app/brain/`).

Runs cleanly with either:
- `pytest backend/tests/test_brain.py` (after merging with Person 1's backend)
- `python3 -m unittest backend/tests/test_brain.py` (standalone, stdlib only)
"""

from __future__ import annotations

import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

# Ensure `backend/` is on sys.path whether run from repo root or `backend/`
_BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.brain import (  # noqa: E402
    approve,
    ask,
    briefing,
    deny,
    on_change,
    parse_ui_command,
    recompute_threats,
    select_action,
)
from app.brain.compat import get_model, load_json_field, set_event_hook  # noqa: E402


class InMemorySession:
    """Lightweight SQLModel-compatible session for standalone testing without SQLite."""

    def __init__(self) -> None:
        self._store: dict[type, list[Any]] = {}
        self._seq: dict[type, int] = {}

    def add(self, obj: Any) -> None:
        cls = type(obj)
        rows = self._store.setdefault(cls, [])
        if obj in rows:
            return
        if hasattr(obj, "id") and getattr(obj, "id", None) is None:
            next_id = self._seq.get(cls, 0) + 1
            self._seq[cls] = next_id
            obj.id = next_id
        rows.append(obj)

    def commit(self) -> None:
        pass

    def flush(self) -> None:
        pass

    def refresh(self, obj: Any) -> None:
        pass

    def get(self, model_cls: type, obj_id: Any) -> Any | None:
        for row in self._store.get(model_cls, []):
            if getattr(row, "id", None) == obj_id:
                return row
        return None

    def all_of(self, model_cls: type) -> list[Any]:
        return list(self._store.get(model_cls, []))


def _make_session() -> Any:
    """Use SQLModel in-memory SQLite when Person 1's app.models + sqlmodel exist; else InMemorySession."""
    try:
        from sqlmodel import Session, SQLModel, create_engine  # type: ignore
        import app.models  # type: ignore  # noqa: F401

        engine = create_engine("sqlite://", echo=False)
        SQLModel.metadata.create_all(engine)
        return Session(engine)
    except Exception:
        return InMemorySession()


def _seed_demo_data(session: Any) -> dict[str, Any]:
    """Seed Priya's Café menu, Daily Grind, Bean There, and DEMO signals (§C.9)."""
    Competitor = get_model("Competitor")
    OurMenuItem = get_model("OurMenuItem")
    Item = get_model("Item")
    Signal = get_model("Signal")

    now = datetime.now(timezone.utc)

    # Priya's Café menu (§C.9)
    our_menu = [
        OurMenuItem(product="Latte", price=4.75, size_oz=12),
        OurMenuItem(product="Cappuccino", price=4.25, size_oz=8),
        OurMenuItem(product="Drip Coffee", price=2.75, size_oz=12),
        OurMenuItem(product="Cold Brew", price=4.95, size_oz=16),
        OurMenuItem(product="Matcha Latte", price=5.25, size_oz=12),
        OurMenuItem(product="Croissant", price=3.50, size_oz=None),
        OurMenuItem(product="Blueberry Muffin", price=3.25, size_oz=4),
        OurMenuItem(product="Breakfast Sandwich", price=7.50, size_oz=None),
    ]
    for m in our_menu:
        session.add(m)

    daily_grind = Competitor(
        name="Daily Grind",
        slug="daily-grind",
        kind="web",
        url="http://localhost:8200/daily-grind",
        distance_m=250,
        status="ok",
    )
    bean_there = Competitor(
        name="Bean There Café",
        slug="bean-there",
        kind="web",
        url="http://localhost:8200/bean-there",
        distance_m=600,
        status="ok",
    )
    session.add(daily_grind)
    session.add(bean_there)
    session.commit()
    session.refresh(daily_grind)
    session.refresh(bean_there)

    # Initial competitor prices
    items = [
        Item(competitor_id=daily_grind.id, product="Latte", price=3.95, size_oz=12, source="web", observed_at=now),
        Item(competitor_id=daily_grind.id, product="Cappuccino", price=4.25, size_oz=8, source="web", observed_at=now),
        Item(competitor_id=bean_there.id, product="Latte", price=4.95, size_oz=12, source="web", observed_at=now),
        Item(competitor_id=bean_there.id, product="Blueberry Muffin", price=3.25, size_oz=4, source="web", observed_at=now),
    ]
    for it in items:
        session.add(it)

    # Seeded DEMO signals (§C.9)
    opening_signal = Signal(
        competitor_id=None,
        type="opening",
        headline="New café 'Corner Bean' opened on Gould St, 200m from Daily Grind",
        url=None,
        source="demo",
        at=now - timedelta(days=3),
        demo=True,
    )
    hiring_signal = Signal(
        competitor_id=daily_grind.id,
        type="hiring",
        headline="Daily Grind posting for 2 baristas",
        url=None,
        source="demo",
        at=now - timedelta(days=10),
        demo=True,
    )
    session.add(opening_signal)
    session.add(hiring_signal)
    session.commit()
    session.refresh(opening_signal)

    return {
        "daily_grind": daily_grind,
        "bean_there": bean_there,
        "opening_signal": opening_signal,
        "now": now,
    }


class TestSignalGridBrain(unittest.TestCase):
    def setUp(self) -> None:
        # Force offline template fallback in tests so they are deterministic & fast
        self._old_key = os.environ.pop("ANTHROPIC_API_KEY", None)
        self.events: list[tuple[str, Any]] = []
        set_event_hook(lambda event_type, payload: self.events.append((event_type, payload)))
        self.session = _make_session()
        self.seeded = _seed_demo_data(self.session)

    def tearDown(self) -> None:
        set_event_hook(None)
        if self._old_key is not None:
            os.environ["ANTHROPIC_API_KEY"] = self._old_key
        if hasattr(self.session, "close"):
            self.session.close()

    def _create_demo_latte_change(self) -> Any:
        Change = get_model("Change")
        ch = Change(
            competitor_id=self.seeded["daily_grind"].id,
            detected_at=self.seeded["now"],
            kind="price_down",
            product="Latte",
            before=4.75,
            after=3.95,
            pct=-16.8,
            severity="high",
            summary="Daily Grind cut its Latte from $4.75 to $3.95 (-16.8%), now 16.8% below yours.",
        )
        self.session.add(ch)
        self.session.commit()
        self.session.refresh(ch)
        return ch

    def test_1_demo_change_gives_insight_connection_and_3_actions(self) -> None:
        change = self._create_demo_latte_change()
        insight = on_change(self.session, change)

        self.assertIsNotNone(insight)
        self.assertIn("Daily Grind", insight.text)
        self.assertIn("$3.95", insight.text)

        # Connection links Corner Bean opening 3 days earlier
        self.assertIsNotNone(insight.connection)
        self.assertIn("Corner Bean", insight.connection)
        self.assertIn("3 days", insight.connection)

        # Sources cite both the change and the opening signal
        sources = load_json_field(insight.sources, [])
        src_types = {s["type"] for s in sources}
        self.assertIn("change", src_types)
        self.assertIn("signal", src_types)

        # Exactly 3 actions: match, promo, hold
        Action = get_model("Action")
        actions = [
            a
            for a in (
                self.session.all_of(Action)
                if hasattr(self.session, "all_of")
                else self.session.query(Action).all()
            )
            if a.insight_id == insight.id
        ]
        self.assertEqual(len(actions), 3)
        self.assertEqual([a.kind for a in actions], ["match", "promo", "hold"])
        self.assertTrue(all(a.status == "suggested" for a in actions))
        promo_action = next(a for a in actions if a.kind == "promo")
        self.assertIn("$3.75", promo_action.label)

        # Required WS events emitted
        emitted_types = [t for t, _ in self.events]
        self.assertIn("insight", emitted_types)
        self.assertIn("action_suggested", emitted_types)
        self.assertIn("threat_updated", emitted_types)

    def test_2_select_action_then_approve_updates_our_menu(self) -> None:
        change = self._create_demo_latte_change()
        on_change(self.session, change)
        self.events.clear()

        # Select by spoken words ("run the weekend promo")
        selected = select_action(self.session, None, "run the weekend promo")
        self.assertEqual(selected.kind, "promo")
        self.assertEqual(selected.status, "awaiting_approval")

        draft = load_json_field(selected.draft, {})
        self.assertEqual(draft.get("product"), "Latte")
        self.assertEqual(draft.get("new_price"), 3.75)
        self.assertTrue(draft.get("promo_post"))
        self.assertTrue(draft.get("email"))

        # CRITICAL SAFETY RULE: our_menu must NOT change before approve()
        OurMenuItem = get_model("OurMenuItem")
        our_items = (
            self.session.all_of(OurMenuItem)
            if hasattr(self.session, "all_of")
            else self.session.query(OurMenuItem).all()
        )
        latte_before = next(i for i in our_items if i.product == "Latte")
        self.assertEqual(latte_before.price, 4.75)
        self.assertIn("awaiting_approval", [t for t, _ in self.events])

        # Approve -> updates our_menu and emits approved + prices_updated
        self.events.clear()
        approved = approve(self.session, None)
        self.assertEqual(approved.status, "approved")

        our_items_after = (
            self.session.all_of(OurMenuItem)
            if hasattr(self.session, "all_of")
            else self.session.query(OurMenuItem).all()
        )
        latte_after = next(i for i in our_items_after if i.product == "Latte")
        self.assertEqual(latte_after.price, 3.75)

        emitted_types = [t for t, _ in self.events]
        self.assertIn("approved", emitted_types)
        self.assertIn("prices_updated", emitted_types)
        grid_payload = next(p for t, p in self.events if t == "prices_updated")
        self.assertIn("products", grid_payload)
        self.assertIn("columns", grid_payload)
        self.assertIn("cells", grid_payload)

    def test_2b_deny_dismisses_without_changing_menu(self) -> None:
        change = self._create_demo_latte_change()
        on_change(self.session, change)

        selected = select_action(self.session, None, "match it")
        self.assertEqual(selected.kind, "match")
        self.assertEqual(selected.status, "awaiting_approval")

        dismissed = deny(self.session, None)
        self.assertEqual(dismissed.status, "dismissed")

        OurMenuItem = get_model("OurMenuItem")
        our_items = (
            self.session.all_of(OurMenuItem)
            if hasattr(self.session, "all_of")
            else self.session.query(OurMenuItem).all()
        )
        latte = next(i for i in our_items if i.product == "Latte")
        self.assertEqual(latte.price, 4.75)

    def test_3_ask_with_hover_cites_daily_grind_latte_change(self) -> None:
        change = self._create_demo_latte_change()
        on_change(self.session, change)
        self.events.clear()

        hover = {
            "element_id": "cell-daily-grind-latte",
            "kind": "price_cell",
            "competitor": "daily-grind",
            "product": "Latte",
            "value": 3.95,
            "label": "Daily Grind · Latte $3.95",
        }
        res = ask(self.session, "Why did this drop?", hover=hover, prev_hover=None)

        self.assertEqual(res["anchor"], "cell-daily-grind-latte")
        self.assertIn("$3.95", res["answer"])
        self.assertIn("Corner Bean", res["answer"])
        # Must cite the triggering change ID
        change_citations = [s for s in res["sources"] if s["type"] == "change" and s["id"] == change.id]
        self.assertTrue(len(change_citations) >= 1)
        # Emit answer event
        self.assertIn("answer", [t for t, _ in self.events])

    def test_3b_ask_guardrails_investment_and_no_data_and_compare(self) -> None:
        # Investment advice guardrail
        inv = ask(self.session, "Should I buy Starbucks stock right now?", hover=None, prev_hover=None)
        self.assertEqual(inv["answer"], "I don't give investment advice.")
        self.assertEqual(inv["sources"], [])

        # Unknown entity -> no data
        nodata = ask(self.session, "Why did Tim Hortons change its bagel price?", hover=None, prev_hover=None)
        self.assertEqual(nodata["answer"], "I don't have data on that.")

        # Compare two hovered cells
        prev_hover = {
            "element_id": "cell-us-latte",
            "kind": "price_cell",
            "competitor": "us",
            "product": "Latte",
            "value": 4.75,
            "label": "Priya's Café · Latte $4.75",
        }
        hover = {
            "element_id": "cell-daily-grind-latte",
            "kind": "price_cell",
            "competitor": "daily-grind",
            "product": "Latte",
            "value": 3.95,
            "label": "Daily Grind · Latte $3.95",
        }
        cmp_res = ask(self.session, "Compare these", hover=hover, prev_hover=prev_hover)
        self.assertIn("$0.80", cmp_res["answer"])
        self.assertEqual(cmp_res["anchor"], "cell-daily-grind-latte")

    def test_4_regex_ui_parser_covers_all_demo_lines(self) -> None:
        r1 = parse_ui_command("Show me Daily Grind over the last month")
        self.assertEqual(r1["action"], "filter")
        self.assertEqual(r1["params"]["competitor"], "daily-grind")
        self.assertEqual(r1["params"]["days"], 30)
        self.assertEqual(r1["toast"], "Showing Daily Grind · last 30 days")

        r2 = parse_ui_command("Go back")
        self.assertEqual(r2["action"], "back")

        r3 = parse_ui_command("Compare these")
        self.assertEqual(r3["action"], "compare")
        self.assertTrue(r3["params"].get("use_hover"))

        r4 = parse_ui_command("Full screen the chart")
        self.assertEqual(r4["action"], "fullscreen")
        self.assertEqual(r4["params"]["target"], "timeline")
        self.assertTrue(r4["params"]["enabled"])

        r5 = parse_ui_command("Zoom to last 7 days")
        self.assertEqual(r5["action"], "zoom")
        self.assertEqual(r5["params"]["days"], 7)

        emitted_ui = [p for t, p in self.events if t == "ui_action"]
        self.assertEqual(len(emitted_ui), 5)

    def test_5_threat_score_exact_formula_for_known_input(self) -> None:
        """Verify exact point math for a known competitor setup."""
        session = _make_session()
        Competitor = get_model("Competitor")
        OurMenuItem = get_model("OurMenuItem")
        Item = get_model("Item")
        Change = get_model("Change")
        Signal = get_model("Signal")

        now = datetime.now(timezone.utc)
        # Our price: $5.00; Their price: $4.25 -> gap = (5.00 - 4.25)/5.00 = 0.15 -> 0.15 * 200 = 30 pts
        session.add(OurMenuItem(product="Latte", price=5.00, size_oz=12))
        comp = Competitor(name="Test Café", slug="test-cafe", kind="web", distance_m=250, status="ok")
        session.add(comp)
        session.commit()
        session.refresh(comp)

        session.add(Item(competitor_id=comp.id, product="Latte", price=4.25, size_oz=12, source="web", observed_at=now))
        # 1 price drop in last 14d -> +10 pts
        session.add(
            Change(
                competitor_id=comp.id,
                detected_at=now - timedelta(days=2),
                kind="price_down",
                product="Latte",
                before=5.00,
                after=4.25,
                pct=-15.0,
                severity="high",
                summary="Test Café cut Latte to $4.25",
            )
        )
        # Distance < 300m -> +20 pts
        # Opening signal within 1km in last 14d -> +10 pts
        session.add(
            Signal(
                competitor_id=comp.id,
                type="opening",
                headline="New café opened 200m away",
                source="demo",
                at=now - timedelta(days=3),
                demo=True,
            )
        )
        # Positive review trend -> +5 pts
        session.add(
            Signal(
                competitor_id=comp.id,
                type="review",
                headline="Google reviews rising to 4.9 stars",
                source="demo",
                at=now - timedelta(days=4),
                demo=True,
            )
        )
        session.commit()

        # Expected: 30 (gap) + 10 (1 drop) + 20 (<300m) + 10 (opening) + 5 (review) = 75
        threats = recompute_threats(session)
        self.assertEqual(len(threats), 1)
        self.assertEqual(threats[0].score, 75)
        self.assertIn("prices 15% below you", threats[0].reason)
        self.assertIn("250m away", threats[0].reason)

    def test_6_briefing_returns_3_to_5_sentences_and_emits_speak(self) -> None:
        # Compute baseline threat before change, then trigger change so threat shifts
        recompute_threats(self.session)
        change = self._create_demo_latte_change()
        on_change(self.session, change)
        self.events.clear()

        res = briefing(self.session)
        self.assertIn("text", res)
        self.assertIn("sentences", res)
        self.assertGreaterEqual(len(res["sentences"]), 3)
        self.assertLessEqual(len(res["sentences"]), 5)
        self.assertIn("Daily Grind", res["text"])
        self.assertIn("threat", res["text"].lower())

        speak_events = [p for t, p in self.events if t == "speak"]
        self.assertEqual(len(speak_events), 1)
        self.assertEqual(speak_events[0]["text"], res["text"])

    def test_7_full_main_demo_scenario_latte_cut_plus_oat_fee(self) -> None:
        """Main demo emits Latte price_down AND oat-milk fee_added in the same scan.

        The fee must fold into the Latte alert (not create a separate alert),
        its wording must not wrongly say 'cut prices', and saying 'run the
        weekend promo' -> approve must update Priya's Latte to $3.75.
        """
        Change = get_model("Change")
        Insight = get_model("Insight")
        latte_cut = self._create_demo_latte_change()
        latte_insight = on_change(self.session, latte_cut)

        fee_change = Change(
            competitor_id=self.seeded["daily_grind"].id,
            detected_at=self.seeded["now"] + timedelta(seconds=1),
            kind="fee_added",
            product=None,
            before=None,
            after=None,  # the engine stores fees with after=None; the fee text lives in summary
            pct=None,
            severity="high",
            summary="Daily Grind added a $0.50 oat-milk fee.",
        )
        self.session.add(fee_change)
        self.session.commit()
        self.session.refresh(fee_change)
        folded_insight = on_change(self.session, fee_change)

        # Fee was folded into the existing Latte insight (same insight ID, no separate alert)
        self.assertEqual(folded_insight.id, latte_insight.id)
        all_insights = (
            self.session.all_of(Insight)
            if hasattr(self.session, "all_of")
            else self.session.query(Insight).all()
        )
        self.assertEqual(len(all_insights), 1)
        self.assertIn("$0.50 oat-milk fee", folded_insight.text)
        self.assertNotIn("cut prices", folded_insight.text.lower())

        # Saying "run the weekend promo" picks the Latte $3.75 promo and updates our_menu
        selected = select_action(self.session, None, "run the weekend promo")
        self.assertEqual(selected.kind, "promo")
        draft = load_json_field(selected.draft, {})
        self.assertEqual(draft.get("product"), "Latte")
        self.assertEqual(draft.get("new_price"), 3.75)
        approve(self.session, None)

        OurMenuItem = get_model("OurMenuItem")
        our_items = (
            self.session.all_of(OurMenuItem)
            if hasattr(self.session, "all_of")
            else self.session.query(OurMenuItem).all()
        )
        latte = next(i for i in our_items if i.product == "Latte")
        self.assertEqual(latte.price, 3.75)

        # Hovering Daily Grind Latte still explains the Latte cut (not the fee)
        hover = {
            "element_id": "cell-daily-grind-latte",
            "kind": "price_cell",
            "competitor": "daily-grind",
            "product": "Latte",
            "value": 3.95,
            "label": "Daily Grind · Latte $3.95",
        }
        ans = ask(self.session, "Why did this drop?", hover=hover, prev_hover=None)
        self.assertIn("$3.95", ans["answer"])
        self.assertTrue(any(s["type"] == "change" and s["id"] == latte_cut.id for s in ans["sources"]))

    def test_8_voice_select_searches_recent_alerts_not_just_newest_and_fee_copy_is_accurate(self) -> None:
        """Even if a newer alert only offers Hold, 'run the weekend promo' matches the recent Latte promo."""
        Change = get_model("Change")
        Insight = get_model("Insight")
        Action = get_model("Action")

        # Alert 1 (1 min ago): Latte cut with match / promo / hold
        latte_cut = self._create_demo_latte_change()
        on_change(self.session, latte_cut)

        # Alert 2 (newer, different competitor): a hold-only alert
        hold_only_insight = Insight(
            change_id=999,
            text="Bean There Café added a $0.50 oat-milk fee.",
            connection=None,
            sources=[],
            created_at=self.seeded["now"] + timedelta(seconds=30),
        )
        self.session.add(hold_only_insight)
        self.session.commit()
        self.session.refresh(hold_only_insight)
        hold_only_action = Action(
            insight_id=hold_only_insight.id,
            kind="hold",
            label="Hold $0 alt-milk fee",
            status="suggested",
            draft=None,
        )
        self.session.add(hold_only_action)
        self.session.commit()

        # Speaking "run the weekend promo" must find the Latte promo from Alert 1, NOT Alert 2's Hold
        selected = select_action(self.session, None, "run the weekend promo")
        self.assertEqual(selected.kind, "promo")
        self.assertIn("Latte", selected.label)

        # Standalone fee_added alert (no recent price cut for Bean There) must never say "cut prices"
        standalone_fee = Change(
            competitor_id=self.seeded["bean_there"].id,
            detected_at=self.seeded["now"] + timedelta(minutes=1),
            kind="fee_added",
            product=None,
            before=None,
            after=None,  # the engine stores fees with after=None; the fee text lives in summary
            pct=None,
            severity="high",
            summary="Bean There Café added a $0.50 oat-milk fee.",
        )
        self.session.add(standalone_fee)
        self.session.commit()
        self.session.refresh(standalone_fee)
        fee_ins = on_change(self.session, standalone_fee)
        self.assertNotIn("cut prices", fee_ins.text.lower())
        self.assertIn("fee", fee_ins.text.lower())


if __name__ == "__main__":
    unittest.main()

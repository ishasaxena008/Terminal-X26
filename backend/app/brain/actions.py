"""Action selection, draft creation, approval, and denial (§B Person 3, Task 2).

Hard safety rule: NOTHING changes in `our_menu` without explicit `approve()`.
"""

from __future__ import annotations

import difflib
import json
import re
from typing import Any

from .compat import (
    emit_event,
    format_dt_for_model,
    format_json_for_model,
    get_by_id,
    get_model,
    load_json_field,
    normalize_product,
    parse_dt,
    parse_float,
    query_all,
    save_obj,
    utc_now,
)
from .llm import call_claude_json
from .serializers import build_price_grid, serialize_action
from .threats import recompute_threats

_KIND_KEYWORDS: dict[str, tuple[str, ...]] = {
    "promo": ("promo", "weekend", "special", "sat", "sun", "deal", "discount", "offer", "campaign"),
    "match": ("match", "same price", "cut", "lower", "meet", "equal", "copy"),
    "hold": ("hold", "keep", "stay", "wait", "ignore", "nothing", "protect", "margin"),
}

_ORDINAL_MAP: dict[str, int] = {
    "first": 0,
    "1": 0,
    "option 1": 0,
    "one": 0,
    "second": 1,
    "2": 1,
    "option 2": 1,
    "two": 1,
    "third": 2,
    "3": 2,
    "option 3": 2,
    "three": 2,
}


RECENT_ALERTS_WINDOW_SECONDS = 600  # Look back 10 minutes across recent alerts


def _recent_insight_action_groups(
    session: Any,
    window_seconds: int = RECENT_ALERTS_WINDOW_SECONDS,
) -> list[list[Any]]:
    """Return action lists for all insights from the last few minutes, newest first.

    Falls back to the latest insight(s) if no insights fall inside `window_seconds`.
    """
    Insight = get_model("Insight")
    Action = get_model("Action")

    insights = query_all(session, Insight)
    actions = query_all(session, Action)
    if not actions:
        return []

    by_insight: dict[Any, list[Any]] = {}
    for act in actions:
        by_insight.setdefault(getattr(act, "insight_id", None), []).append(act)

    if insights:
        now = utc_now()
        insights.sort(
            key=lambda ins: (
                parse_dt(getattr(ins, "created_at", None)) or now,
                getattr(ins, "id", 0) or 0,
            ),
            reverse=True,
        )
        valid_insights = [ins for ins in insights if by_insight.get(getattr(ins, "id", None))]
        if not valid_insights:
            return []

        newest_dt = parse_dt(getattr(valid_insights[0], "created_at", None)) or now
        recent_groups: list[list[Any]] = []
        for ins in valid_insights:
            ins_dt = parse_dt(getattr(ins, "created_at", None))
            if ins_dt is None or abs((newest_dt - ins_dt).total_seconds()) <= window_seconds:
                recent_groups.append(by_insight[getattr(ins, "id", None)])

        return recent_groups or [by_insight[getattr(valid_insights[0], "id", None)]]

    # Fallback when Insight rows aren't present: return groups ordered by insight_id desc
    ordered_iids = sorted(by_insight.keys(), key=lambda k: k or 0, reverse=True)
    return [by_insight[iid] for iid in ordered_iids]


def _latest_insight_actions(session: Any, option_text: str | None = None) -> list[Any]:
    """Return candidate actions across all recent alerts (last few minutes)."""
    groups = _recent_insight_action_groups(session)
    if not groups:
        return []
    # Flatten preserving newest-first order so fuzzy matching inspects all recent alerts
    flattened: list[Any] = []
    for group in groups:
        flattened.extend(group)
    return flattened


def _score_action_match(text: str, action: Any, recency_rank: int) -> float:
    """Score how well spoken `text` matches `action`, with a tiny recency tie-breaker."""
    kind = (getattr(action, "kind", "") or "").lower()
    label = (getattr(action, "label", "") or "").lower()
    status = (getattr(action, "status", "suggested") or "suggested").lower()

    score = difflib.SequenceMatcher(None, text, label).ratio()
    score = max(score, difflib.SequenceMatcher(None, text, kind).ratio())

    # Strong keyword boost for natural spoken intent ("run the weekend promo", "match it", "hold")
    for kw in _KIND_KEYWORDS.get(kind, ()):
        if re.search(rf"\b{re.escape(kw)}", text):
            score += 0.85

    # Token overlap with label words (e.g. "latte", "weekend", "3.75", "oat")
    text_tokens = set(re.findall(r"[a-z0-9]+", text))
    label_tokens = set(re.findall(r"[a-z0-9]+", label))
    if label_tokens:
        overlap = len(text_tokens & label_tokens) / max(1, len(text_tokens))
        score += overlap * 0.45

    # Prefer actionable (suggested) options over already approved/dismissed ones
    if status == "suggested":
        score += 0.10
    elif status in ("approved", "dismissed"):
        score -= 0.50

    # Small recency tie-breaker so among equally good matches, the newest alert wins
    score += max(0.0, 0.05 - recency_rank * 0.01)
    return score


def _fuzzy_match_action(option_text: str, action_groups: list[list[Any]]) -> Any:
    """Fuzzy-match spoken words across the last few minutes of alerts."""
    if not action_groups:
        raise ValueError("No candidate actions available to select.")

    text = option_text.strip().lower()

    # 1. Explicit ordinal match ("option 1", "second") refers to the newest alert
    newest_group = action_groups[0]
    for phrase, idx in _ORDINAL_MAP.items():
        if re.search(rf"\b{re.escape(phrase)}\b", text) and idx < len(newest_group):
            return newest_group[idx]

    best_action: Any = None
    best_score = -999.0

    for rank, group in enumerate(action_groups):
        for action in group:
            score = _score_action_match(text, action, recency_rank=rank)
            if score > best_score:
                best_score = score
                best_action = action

    if best_action is None:
        raise ValueError("No candidate actions available to select.")
    return best_action


def _extract_price_from_label(label: str) -> float | None:
    match = re.search(r"\$\s*(\d+(?:\.\d{1,2})?)", label or "")
    if match:
        return round(float(match.group(1)), 2)
    return None


def _build_draft(session: Any, action: Any) -> dict[str, Any]:
    """Build the approval draft: new_price (for our_menu), product, promo_post, email."""
    Insight = get_model("Insight")
    Change = get_model("Change")
    Competitor = get_model("Competitor")
    OurMenuItem = get_model("OurMenuItem")

    insight = get_by_id(session, Insight, getattr(action, "insight_id", None))
    change = get_by_id(session, Change, getattr(insight, "change_id", None)) if insight else None
    competitor = (
        get_by_id(session, Competitor, getattr(change, "competitor_id", None)) if change else None
    )

    comp_name = getattr(competitor, "name", "a nearby competitor") if competitor else "a nearby competitor"
    kind = (getattr(action, "kind", "hold") or "hold").lower()
    label = getattr(action, "label", "") or ""
    product = normalize_product(getattr(change, "product", None)) if change else None

    # Infer product from label if change had no product (e.g. fee_added)
    if not product:
        for item in query_all(session, OurMenuItem):
            p = getattr(item, "product", "")
            if p and p.lower() in label.lower():
                product = normalize_product(p)
                break

    our_item = None
    if product:
        for item in query_all(session, OurMenuItem):
            if normalize_product(getattr(item, "product", "")) == product:
                our_item = item
                break
    our_price = parse_float(getattr(our_item, "price", None)) if our_item else None

    # Determine target new_price (never change price on "hold")
    new_price: float | None = None
    if kind in ("match", "promo"):
        label_price = _extract_price_from_label(label)
        change_after = parse_float(getattr(change, "after", None)) if change else None
        if label_price is not None:
            new_price = label_price
        elif kind == "match" and change_after is not None:
            new_price = round(change_after, 2)
        elif kind == "promo" and change_after is not None:
            new_price = round(max(1.00, change_after - 0.20), 2)
        elif kind == "promo" and our_price is not None:
            new_price = round(max(1.00, our_price - 0.50), 2)

    # Try Claude for punchy promo_post & email, keeping exact product & new_price locked
    promo_post: str | None = None
    email: str | None = None
    llm_resp = call_claude_json(
        system_prompt=(
            "You draft concise, warm local-café marketing copy for Priya's Café near TMU in Toronto. "
            "Use ONLY the exact product and price provided — never invent discounts or prices. "
            "Return JSON with keys:\n"
            '- "promo_post": short Instagram/signage post (<= 200 chars).\n'
            '- "email": short 2-3 sentence customer email with a Subject line.'
        ),
        user_prompt=json.dumps(
            {
                "action_kind": kind,
                "action_label": label,
                "product": product,
                "new_price": new_price,
                "current_our_price": our_price,
                "competitor": comp_name,
            }
        ),
        max_tokens=260,
    )
    if llm_resp:
        if isinstance(llm_resp.get("promo_post"), str) and llm_resp["promo_post"].strip():
            promo_post = llm_resp["promo_post"].strip()
        if isinstance(llm_resp.get("email"), str) and llm_resp["email"].strip():
            email = llm_resp["email"].strip()

    # Deterministic template fallback
    prod_display = product or "your favorite drink"
    if not promo_post or not email:
        if kind == "promo" and new_price is not None:
            promo_post = promo_post or (
                f"Weekend treat at Priya's Café! Grab a fresh {prod_display} for ${new_price:.2f} "
                f"this Saturday & Sunday — right by TMU. No surprise fees, just great coffee."
            )
            email = email or (
                f"Subject: Weekend {prod_display} Special — ${new_price:.2f} Sat–Sun!\n\n"
                f"Hi neighbor,\n\n"
                f"Stop by Priya's Café this weekend for our {prod_display} at ${new_price:.2f} "
                f"(Saturday & Sunday only). Same full-size pour and house-roasted beans — see you soon!\n\n"
                f"— Priya's Café"
            )
        elif kind == "match" and new_price is not None:
            promo_post = promo_post or (
                f"New everyday price at Priya's Café: {prod_display} is now ${new_price:.2f}. "
                f"Same locally roasted beans, right around the corner from TMU."
            )
            email = email or (
                f"Subject: Lower everyday price on our {prod_display} (${new_price:.2f})\n\n"
                f"Hi neighbor,\n\n"
                f"Good news — we've updated our {prod_display} to ${new_price:.2f} every day at Priya's Café. "
                f"Drop in on your next campus walk!\n\n"
                f"— Priya's Café"
            )
        else:
            price_txt = f" (${our_price:.2f})" if our_price is not None else ""
            promo_post = promo_post or (
                f"Small-batch roast, full-size pours, and zero surprise add-on fees at Priya's Café. "
                f"Come grab your {prod_display}{price_txt} today!"
            )
            email = email or (
                f"Subject: Why regulars stick with Priya's Café\n\n"
                f"Hi neighbor,\n\n"
                f"Thanks for supporting your neighborhood café near TMU. We're keeping our {prod_display} "
                f"full-sized, freshly roasted, and free of sneaky add-on fees.\n\n"
                f"— Priya's Café"
            )

    draft: dict[str, Any] = {
        "product": product,
        "new_price": new_price,
        "promo_post": promo_post,
        "email": email,
    }
    return draft


def select_action(
    session: Any,
    action_id: int | None = None,
    option_text: str | None = None,
) -> Any:
    """Select an action by ID or fuzzy-matched spoken option text and build a draft.

    Sets status to `awaiting_approval` and emits `awaiting_approval`.
    Does NOT modify `our_menu`.
    """
    Action = get_model("Action")
    action = None

    if action_id is not None:
        action = get_by_id(session, Action, action_id)
        if action is None:
            raise ValueError(f"Action {action_id} not found.")
    elif option_text:
        groups = _recent_insight_action_groups(session)
        action = _fuzzy_match_action(option_text, groups)
    else:
        candidates = _latest_insight_actions(session)
        if not candidates:
            raise ValueError("No actions available to select.")
        action = candidates[0]

    draft = _build_draft(session, action)
    action.draft = format_json_for_model(Action, "draft", draft)
    action.status = "awaiting_approval"
    action = save_obj(session, action)

    emit_event("awaiting_approval", serialize_action(action))
    return action


def _find_pending_action(session: Any, action_id: int | None) -> Any:
    Action = get_model("Action")
    if action_id is not None:
        action = get_by_id(session, Action, action_id)
        if action is None:
            raise ValueError(f"Action {action_id} not found.")
        return action

    pending = [
        a
        for a in query_all(session, Action)
        if (getattr(a, "status", "") or "").lower() == "awaiting_approval"
    ]
    if not pending:
        raise ValueError("No action is currently awaiting approval.")
    pending.sort(key=lambda a: getattr(a, "id", 0) or 0, reverse=True)
    return pending[0]


def approve(session: Any, action_id: int | None = None) -> Any:
    """Approve a pending action, applying its draft price to `our_menu`.

    Emits `approved` and `prices_updated`.
    """
    OurMenuItem = get_model("OurMenuItem")
    Item = get_model("Item")

    action = _find_pending_action(session, action_id)
    draft = load_json_field(getattr(action, "draft", None), {}) or {}

    kind = (getattr(action, "kind", "") or "").lower()
    product = normalize_product(draft.get("product"))
    new_price = parse_float(draft.get("new_price"))

    if kind != "hold" and product and new_price is not None:
        matched_menu_item = None
        for item in query_all(session, OurMenuItem):
            if normalize_product(getattr(item, "product", "")) == product:
                matched_menu_item = item
                break

        if matched_menu_item is not None:
            matched_menu_item.price = round(new_price, 2)
            save_obj(session, matched_menu_item)
        else:
            new_menu_row = OurMenuItem(
                product=product,
                price=round(new_price, 2),
                size_oz=12.0 if "latte" in product.lower() else None,
            )
            save_obj(session, new_menu_row)

        # Record our updated price in Item history if table is present
        now = utc_now()
        try:
            our_size = getattr(matched_menu_item, "size_oz", None) if matched_menu_item else None
            our_obs = Item(
                competitor_id=None,
                product=product,
                price=round(new_price, 2),
                size_oz=our_size,
                source="us",
                observed_at=format_dt_for_model(Item, "observed_at", now),
            )
            save_obj(session, our_obs)
        except Exception:
            pass

    action.status = "approved"
    action = save_obj(session, action)

    # Recompute threats to reflect our updated menu price
    recompute_threats(session, emit_updates=True)

    emit_event("approved", serialize_action(action))
    emit_event("prices_updated", build_price_grid(session))
    return action


def deny(session: Any, action_id: int | None = None) -> Any:
    """Deny a pending action. Sets status to `dismissed` without changing `our_menu`."""
    action = _find_pending_action(session, action_id)
    action.status = "dismissed"
    action = save_obj(session, action)
    return action

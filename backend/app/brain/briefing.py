"""24-hour spoken executive briefing (§B Person 3, Task 6).

Returns `{text, sentences: list[str]}` with 3–5 spoken-style sentences about
the last 24h, including threat score changes. Emits WS event `speak`.
"""

from __future__ import annotations

import json
import re
from datetime import timedelta
from typing import Any

from .compat import (
    emit_event,
    get_model,
    iso_utc,
    parse_dt,
    query_all,
    utc_now,
)
from .llm import call_claude_json
from ..business import our_name


def _split_sentences(text: str) -> list[str]:
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        return []
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"'“])", cleaned)
    return [p.strip() for p in parts if p.strip()]


def _gather_briefing_data(session: Any) -> dict[str, Any]:
    Competitor = get_model("Competitor")
    Change = get_model("Change")
    Threat = get_model("Threat")
    Signal = get_model("Signal")
    Action = get_model("Action")
    Insight = get_model("Insight")

    now = utc_now()
    cutoff_24h = now - timedelta(hours=24)

    competitors = query_all(session, Competitor)
    comp_by_id = {getattr(c, "id", None): c for c in competitors}

    all_changes = query_all(session, Change)
    recent_changes = [
        ch
        for ch in all_changes
        if (parse_dt(getattr(ch, "detected_at", None)) or now) >= cutoff_24h
    ]
    severity_rank = {"high": 3, "medium": 2, "low": 1}
    recent_changes.sort(
        key=lambda c: (
            severity_rank.get(getattr(c, "severity", "low"), 1),
            parse_dt(getattr(c, "detected_at", None)) or now,
        ),
        reverse=True,
    )

    threats = query_all(session, Threat)
    threats.sort(key=lambda t: int(getattr(t, "score", 0)), reverse=True)

    changed_threats = [
        t for t in threats if int(getattr(t, "score", 0)) != int(getattr(t, "prev_score", 0))
    ]
    changed_threats.sort(
        key=lambda t: abs(int(getattr(t, "score", 0)) - int(getattr(t, "prev_score", 0))),
        reverse=True,
    )

    all_signals = query_all(session, Signal)
    recent_signals = [
        s
        for s in all_signals
        if (parse_dt(getattr(s, "at", None)) or now) >= (now - timedelta(days=7))
    ]
    recent_signals.sort(key=lambda s: parse_dt(getattr(s, "at", None)) or now, reverse=True)

    pending_actions = [
        a
        for a in query_all(session, Action)
        if getattr(a, "status", "") == "awaiting_approval"
    ]
    approved_actions = [
        a
        for a in query_all(session, Action)
        if getattr(a, "status", "") == "approved"
    ]

    insights = query_all(session, Insight)
    latest_connection = next(
        (getattr(i, "connection", None) for i in reversed(insights) if getattr(i, "connection", None)),
        None,
    )

    return {
        "competitors": competitors,
        "comp_by_id": comp_by_id,
        "recent_changes": recent_changes,
        "threats": threats,
        "changed_threats": changed_threats,
        "recent_signals": recent_signals,
        "pending_actions": pending_actions,
        "approved_actions": approved_actions,
        "latest_connection": latest_connection,
    }


def _template_briefing(data: dict[str, Any]) -> list[str]:
    """Deterministic 3–5 spoken sentences covering last 24h changes and threat shifts."""
    competitors = data["competitors"]
    comp_by_id = data["comp_by_id"]
    recent_changes = data["recent_changes"]
    threats = data["threats"]
    changed_threats = data["changed_threats"]
    pending_actions = data["pending_actions"]
    approved_actions = data["approved_actions"]
    latest_connection = data["latest_connection"]

    n_comps = len(competitors)
    sentences: list[str] = []

    # Sentence 1: 24h headline
    if recent_changes:
        noun = "change" if len(recent_changes) == 1 else "changes"
        high_count = sum(1 for c in recent_changes if getattr(c, "severity", "") == "high")
        high_note = f", including {high_count} high-priority alert{'s' if high_count != 1 else ''}" if high_count else ""
        sentences.append(
            f"Over the last 24 hours, SignalGrid detected {len(recent_changes)} competitor {noun} across your {n_comps} watched cafés{high_note}."
        )
    else:
        sentences.append(
            f"It has been a quiet last 24 hours across your {n_comps} watched competitors, with no new menu price changes detected."
        )

    # Sentence 2: Biggest change detail (or stable menu summary)
    if recent_changes:
        top = recent_changes[0]
        summary = (getattr(top, "summary", "") or "").strip()
        if not summary:
            comp = comp_by_id.get(getattr(top, "competitor_id", None))
            comp_name = getattr(comp, "name", "A competitor") if comp else "A competitor"
            summary = f"{comp_name} updated {getattr(top, 'product', None) or 'its menu'}."
        elif not summary.endswith("."):
            summary += "."
        if len(recent_changes) > 1:
            second = recent_changes[1]
            sec_kind = getattr(second, "kind", "")
            if sec_kind == "fee_added":
                from .insights import fee_description
                summary = summary.rstrip(".") + f", alongside a new fee ({fee_description(second)})."
        sentences.append(f"The biggest move: {summary}")
    elif data["recent_signals"]:
        sig = data["recent_signals"][0]
        sentences.append(f"The main local signal to keep an eye on is: {getattr(sig, 'headline', '')}.")

    # Sentence 3: Threat score changes
    if changed_threats:
        t = changed_threats[0]
        comp = comp_by_id.get(getattr(t, "competitor_id", None))
        comp_name = getattr(comp, "name", "A competitor") if comp else "A competitor"
        direction = "jumped" if t.score > t.prev_score else "eased"
        sentences.append(
            f"{comp_name}'s threat score {direction} from {t.prev_score} to {t.score} out of 100, driven by {t.reason.split(':', 1)[-1].strip()}."
        )
    elif threats:
        top_t = threats[0]
        comp = comp_by_id.get(getattr(top_t, "competitor_id", None))
        comp_name = getattr(comp, "name", "Your top competitor") if comp else "Your top competitor"
        sentences.append(
            f"Your highest-threat competitor remains {comp_name} at {top_t.score} out of 100, with threat scores holding steady."
        )
    else:
        sentences.append("All competitor threat scores are currently baseline with no major shifts.")

    # Sentence 4: Connection or action status (keeps total strictly within 3–5 sentences)
    if latest_connection:
        conn = latest_connection.strip()
        if not conn.endswith("."):
            conn += "."
        sentences.append(conn)

    if pending_actions:
        act = pending_actions[0]
        sentences.append(
            f"You have one response awaiting approval: {getattr(act, 'label', 'your drafted action')} — just say approve when you're ready."
        )
    elif approved_actions:
        act = approved_actions[-1]
        sentences.append(
            f"Your approved response, {getattr(act, 'label', 'menu update')}, is already live on your menu."
        )
    elif len(sentences) < 4:
        sentences.append("You're all caught up — point to any price on the grid and ask if you want to dig deeper.")

    return sentences[:5]


def _claude_briefing(data: dict[str, Any]) -> list[str] | None:
    comp_by_id = data["comp_by_id"]
    payload = {
        "watched_competitors": len(data["competitors"]),
        "last_24h_changes": [
            {
                "competitor": getattr(comp_by_id.get(getattr(c, "competitor_id", None)), "name", "Unknown"),
                "kind": getattr(c, "kind", None),
                "product": getattr(c, "product", None),
                "before": getattr(c, "before", None),
                "after": getattr(c, "after", None),
                "severity": getattr(c, "severity", None),
                "summary": getattr(c, "summary", ""),
                "detected_at": iso_utc(getattr(c, "detected_at", None)),
            }
            for c in data["recent_changes"][:5]
        ],
        "threats": [
            {
                "competitor": getattr(comp_by_id.get(getattr(t, "competitor_id", None)), "name", "Unknown"),
                "score": getattr(t, "score", 0),
                "prev_score": getattr(t, "prev_score", 0),
                "reason": getattr(t, "reason", ""),
            }
            for t in data["threats"][:4]
        ],
        "latest_connection": data["latest_connection"],
        "pending_approvals": [getattr(a, "label", "") for a in data["pending_actions"][:2]],
    }

    system_prompt = (
        f"You are SignalGrid delivering a brief spoken morning update for {our_name()}. "
        "Use ONLY the provided JSON data — never invent prices, numbers, or causes. "
        "Write 3 to 5 crisp, natural spoken-style sentences summarizing the last 24 hours and any threat score changes. "
        'Return strict JSON: {"sentences": ["Sentence 1.", "Sentence 2.", "Sentence 3."]}.'
    )
    resp = call_claude_json(
        system_prompt=system_prompt,
        user_prompt=json.dumps(payload, default=str),
        max_tokens=280,
    )
    if not resp or not isinstance(resp.get("sentences"), list):
        return None
    sentences = [str(s).strip() for s in resp["sentences"] if str(s).strip()]
    if len(sentences) < 3 or len(sentences) > 5:
        return None
    return sentences


def briefing(session: Any) -> dict[str, Any]:
    """Generate a 3–5 sentence spoken briefing on the last 24h and emit `speak`."""
    data = _gather_briefing_data(session)
    sentences = _claude_briefing(data)
    if not sentences:
        sentences = _template_briefing(data)

    # Guarantee 3–5 sentences
    if len(sentences) > 5:
        sentences = sentences[:5]
    text = " ".join(sentences)

    emit_event("speak", {"text": text})
    return {
        "text": text,
        "sentences": sentences,
    }

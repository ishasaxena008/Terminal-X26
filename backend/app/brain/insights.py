"""Change -> plain-English insight, connection sentence, 3 actions, threat update (§B Person 3, Task 1)."""

from __future__ import annotations

import json
import re
from datetime import timedelta
from typing import Any

from .compat import (
    emit_event,
    format_dt_for_model,
    format_json_for_model,
    get_by_id,
    get_model,
    iso_utc,
    load_json_field,
    normalize_product,
    parse_dt,
    parse_float,
    query_all,
    save_obj,
    utc_now,
)
from .llm import call_claude_json, limit_sentences
from .serializers import serialize_action, serialize_insight, serialize_threat
from .threats import recompute_threats
from ..business import our_name


def fee_description(change: Any) -> str:
    """Human wording for a fee change, e.g. "Oat milk surcharge: $0.50".

    The engine stores fee changes with numeric before/after = None and puts the fee text in `summary`
    ("Daily Grind added a new fee: Oat milk surcharge: $0.50."), so read it from there.
    """
    kind = getattr(change, "kind", "")
    raw = getattr(change, "before" if kind == "fee_removed" else "after", None)
    if isinstance(raw, str) and raw.strip():
        return raw.strip()
    summary = (getattr(change, "summary", "") or "").strip()
    m = re.search(r"\bfee:\s*(.+?)\.?$", summary, re.IGNORECASE)            # "...added a new fee: X."
    if m:
        return m.group(1).strip()
    m = re.search(r"\b(?:added|removed)\s+(?:a\s+|an\s+|the\s+|its\s+)?(.+?\bfee)\b", summary, re.IGNORECASE)
    if m and not re.fullmatch(r"(?:a\s+)?new\s+fee", m.group(1), re.IGNORECASE):  # "...added a $0.50 oat-milk fee."
        return m.group(1).strip()
    if isinstance(raw, (int, float)):
        return f"${raw:.2f} fee"
    return "a new add-on fee" if kind != "fee_removed" else "a fee"


def _find_our_menu_item(session: Any, product: str | None) -> Any | None:
    if not product:
        return None
    OurMenuItem = get_model("OurMenuItem")
    target = normalize_product(product)
    for item in query_all(session, OurMenuItem):
        if normalize_product(getattr(item, "product", "")) == target:
            return item
    return None


def _gather_recent_context(
    session: Any,
    competitor: Any,
    change: Any,
) -> tuple[list[Any], list[Any]]:
    """Gather the competitor's last 14 days of changes and relevant signals."""
    Change = get_model("Change")
    Signal = get_model("Signal")

    comp_id = getattr(competitor, "id", None)
    comp_name = (getattr(competitor, "name", "") or "").lower()
    change_id = getattr(change, "id", None)
    ref_dt = parse_dt(getattr(change, "detected_at", None)) or utc_now()
    cutoff = ref_dt - timedelta(days=14)

    recent_changes: list[Any] = []
    for ch in query_all(session, Change):
        if getattr(ch, "competitor_id", None) != comp_id:
            continue
        if change_id is not None and getattr(ch, "id", None) == change_id:
            continue
        ch_dt = parse_dt(getattr(ch, "detected_at", None))
        if ch_dt is None or ch_dt >= cutoff:
            recent_changes.append(ch)
    recent_changes.sort(
        key=lambda c: parse_dt(getattr(c, "detected_at", None)) or ref_dt,
        reverse=True,
    )

    recent_signals: list[Any] = []
    for sig in query_all(session, Signal):
        sig_dt = parse_dt(getattr(sig, "at", None))
        if sig_dt is not None and sig_dt < cutoff:
            continue
        sig_cid = getattr(sig, "competitor_id", None)
        headline_lower = (getattr(sig, "headline", "") or "").lower()
        sig_type = (getattr(sig, "type", "") or "").lower()
        if (
            sig_cid == comp_id
            or (comp_name and comp_name in headline_lower)
            or (sig_cid is None and sig_type == "opening")
        ):
            recent_signals.append(sig)
    recent_signals.sort(
        key=lambda s: parse_dt(getattr(s, "at", None)) or ref_dt,
        reverse=True,
    )

    return recent_changes, recent_signals


def _days_between(earlier: Any, later: Any) -> int | None:
    d1 = parse_dt(earlier)
    d2 = parse_dt(later)
    if d1 is None or d2 is None:
        return None
    return max(0, int(round((d2 - d1).total_seconds() / 86400.0)))


def _format_opening_connection(
    comp_name: str,
    product: str | None,
    change: Any,
    signal: Any,
) -> str:
    """Build a crisp, grounded connection linking a price change to an opening signal."""
    days = _days_between(getattr(signal, "at", None), getattr(change, "detected_at", None))
    if days is None:
        timing = "shortly after"
    elif days == 0:
        timing = "the same day"
    elif days == 1:
        timing = "1 day after"
    else:
        timing = f"{days} days after"

    headline = (getattr(signal, "headline", "") or "").strip()
    prod_phrase = f"its {(product or 'menu').lower()}" if product else "its menu prices"

    # Extract clean café name & location from headlines like:
    # "New café 'Corner Bean' opened on Gould St, 200m from Daily Grind"
    quoted = re.search(r"['\"]([^'\"]+)['\"]", headline)
    dist_match = re.search(r"(\d+\s*m\b(?:\s+from\s+[^,.]+)?)", headline, re.IGNORECASE)
    if quoted:
        new_place = quoted.group(1)
        if dist_match:
            loc = dist_match.group(1).strip()
            # Avoid repeating competitor name awkwardly when it says "200m from Daily Grind"
            if comp_name.lower() in loc.lower():
                loc = re.sub(rf"\s+from\s+{re.escape(comp_name)}", " away", loc, flags=re.IGNORECASE)
            return f"{comp_name} cut {prod_phrase} {timing} {new_place} opened {loc}."
        return f"{comp_name} cut {prod_phrase} {timing} {new_place} opened nearby."

    return f"{comp_name} cut {prod_phrase} {timing}: {headline}."


def _template_insight_and_connection(
    competitor: Any,
    change: Any,
    our_item: Any | None,
    recent_changes: list[Any],
    recent_signals: list[Any],
) -> tuple[str, str | None, list[dict[str, Any]]]:
    """Deterministic fallback for insight text, connection sentence, and cited sources."""
    comp_name = getattr(competitor, "name", "A competitor") if competitor else "A competitor"
    dist_m = getattr(competitor, "distance_m", None) if competitor else None
    kind = getattr(change, "kind", "")
    product = getattr(change, "product", None) or "menu item"
    before_f = parse_float(getattr(change, "before", None))
    after_f = parse_float(getattr(change, "after", None))
    our_price = parse_float(getattr(our_item, "price", None)) if our_item else None
    pct = getattr(change, "pct", None)

    sources: list[dict[str, Any]] = [
        {
            "type": "change",
            "id": getattr(change, "id", None),
            "label": f"{comp_name} · {product}" if product else f"{comp_name} · {kind}",
        }
    ]

    # Build plain-English insight
    if kind == "price_down" and before_f is not None and after_f is not None:
        drop_pct = abs(pct) if pct is not None else round(((before_f - after_f) / before_f) * 100.0, 1) if before_f else 0.0
        parts = [f"{comp_name} cut its {product} from ${before_f:.2f} to ${after_f:.2f} (-{drop_pct:.1f}%)."]
        if our_price is not None and our_price > 0:
            diff = our_price - after_f
            gap_pct = (diff / our_price) * 100.0
            if diff > 0:
                dist_note = f" from just {dist_m}m away" if dist_m and dist_m < 400 else ""
                parts.append(
                    f"They are now ${diff:.2f} ({gap_pct:.1f}%) below your ${our_price:.2f} price{dist_note}."
                )
            elif diff < 0:
                parts.append(f"You still undercut them by ${abs(diff):.2f} at ${our_price:.2f}.")
            else:
                parts.append(f"They now match your ${our_price:.2f} price.")
        insight_text = " ".join(parts)
    elif kind == "price_up" and before_f is not None and after_f is not None:
        rise_pct = abs(pct) if pct is not None else round(((after_f - before_f) / before_f) * 100.0, 1) if before_f else 0.0
        insight_text = f"{comp_name} raised its {product} from ${before_f:.2f} to ${after_f:.2f} (+{rise_pct:.1f}%)."
        if our_price is not None and our_price < after_f:
            insight_text += f" Your ${our_price:.2f} price is now ${after_f - our_price:.2f} cheaper."
    elif kind == "shrinkflation":
        before_s = getattr(change, "before", None)
        after_s = getattr(change, "after", None)
        insight_text = (
            f"{comp_name} shrank its {product} from {before_s} to {after_s} while keeping the same price, "
            f"giving you a clear portion-size advantage to highlight."
        )
    elif kind == "fee_added":
        fee_desc = fee_description(change)
        insight_text = (
            f"{comp_name} added a new fee ({fee_desc}), raising the real checkout price for customers "
            f"who customize their drinks."
        )
    elif kind == "fee_removed":
        fee_desc = fee_description(change)
        insight_text = f"{comp_name} removed {fee_desc}, lowering total checkout cost for regulars."
    elif kind == "policy_changed":
        insight_text = getattr(change, "summary", "") or f"{comp_name} updated its store policy."
    else:
        insight_text = getattr(change, "summary", "") or f"{comp_name} made a {kind.replace('_', ' ')} change on {product}."

    # Build grounded connection (at most 1 sentence; None if no real link)
    connection: str | None = None
    opening_signals = [
        s
        for s in recent_signals
        if (getattr(s, "type", "") or "").lower() == "opening"
        or "open" in (getattr(s, "headline", "") or "").lower()
    ]
    if kind == "price_down" and opening_signals:
        sig = opening_signals[0]
        connection = _format_opening_connection(comp_name, getattr(change, "product", None), change, sig)
        sources.append(
            {
                "type": "signal",
                "id": getattr(sig, "id", None),
                "label": getattr(sig, "headline", "Nearby opening"),
            }
        )
    elif kind == "fee_added":
        recent_cuts = [c for c in recent_changes if getattr(c, "kind", None) == "price_down"]
        if recent_cuts:
            cut = recent_cuts[0]
            cut_prod = getattr(cut, "product", None) or "menu"
            cut_after = parse_float(getattr(cut, "after", None))
            price_note = f" to ${cut_after:.2f}" if cut_after is not None else ""
            connection = (
                f"{comp_name} added this fee alongside cutting its {cut_prod}{price_note}, "
                f"likely offsetting margin pressure on add-ons."
            )
            sources.append(
                {
                    "type": "change",
                    "id": getattr(cut, "id", None),
                    "label": getattr(cut, "summary", f"{comp_name} {cut_prod} cut"),
                }
            )
        elif opening_signals:
            sig = opening_signals[0]
            days = _days_between(getattr(sig, "at", None), getattr(change, "detected_at", None))
            days_txt = f"{days} days after" if days is not None else "following"
            connection = f"{comp_name} adjusted fees {days_txt} {getattr(sig, 'headline', 'a nearby opening')}."
            sources.append(
                {
                    "type": "signal",
                    "id": getattr(sig, "id", None),
                    "label": getattr(sig, "headline", "Nearby opening"),
                }
            )
    elif recent_signals and kind in ("price_down", "price_up", "shrinkflation"):
        # Only connect if there is a concrete opening or recent news signal (not weak hiring alone unless relevant)
        strong_sigs = [
            s for s in recent_signals if (getattr(s, "type", "") or "").lower() in ("opening", "news")
        ]
        if strong_sigs:
            sig = strong_sigs[0]
            days = _days_between(getattr(sig, "at", None), getattr(change, "detected_at", None))
            days_txt = f"{days} days after" if days is not None else "after"
            connection = f"This change came {days_txt}: {getattr(sig, 'headline', '')}."
            sources.append(
                {
                    "type": "signal",
                    "id": getattr(sig, "id", None),
                    "label": getattr(sig, "headline", "Local signal"),
                }
            )

    return insight_text, connection, sources


def _generate_insight_with_claude(
    competitor: Any,
    change: Any,
    our_item: Any | None,
    recent_changes: list[Any],
    recent_signals: list[Any],
) -> tuple[str, str | None, list[dict[str, Any]]] | None:
    """Ask Claude to write the insight + optional 1-sentence grounded connection."""
    comp_name = getattr(competitor, "name", "Unknown") if competitor else "Unknown"
    payload = {
        "competitor": {
            "name": comp_name,
            "distance_m": getattr(competitor, "distance_m", None) if competitor else None,
        },
        "change": {
            "id": getattr(change, "id", None),
            "kind": getattr(change, "kind", None),
            "product": getattr(change, "product", None),
            "before": getattr(change, "before", None),
            "after": getattr(change, "after", None),
            "pct": getattr(change, "pct", None),
            "detected_at": iso_utc(getattr(change, "detected_at", None)),
            "summary": getattr(change, "summary", ""),
        },
        "our_menu_item": (
            {
                "product": getattr(our_item, "product", None),
                "price": getattr(our_item, "price", None),
                "size_oz": getattr(our_item, "size_oz", None),
            }
            if our_item
            else None
        ),
        "last_14d_changes": [
            {
                "id": getattr(c, "id", None),
                "kind": getattr(c, "kind", None),
                "product": getattr(c, "product", None),
                "before": getattr(c, "before", None),
                "after": getattr(c, "after", None),
                "detected_at": iso_utc(getattr(c, "detected_at", None)),
                "summary": getattr(c, "summary", ""),
            }
            for c in recent_changes[:8]
        ],
        "last_14d_signals": [
            {
                "id": getattr(s, "id", None),
                "type": getattr(s, "type", None),
                "headline": getattr(s, "headline", ""),
                "at": iso_utc(getattr(s, "at", None)),
            }
            for s in recent_signals[:8]
        ],
    }

    system_prompt = (
        f"You are SignalGrid's competitive intelligence analyst for {our_name()}. "
        "Use ONLY the tracked data provided in JSON. Never invent numbers, dates, or causes. "
        "Describe the exact change kind accurately — NEVER say a competitor 'cut prices' when kind is "
        "fee_added, fee_removed, shrinkflation, or policy_changed. "
        "Return strict JSON with keys:\n"
        f'- "insight": 1-2 plain-English sentences explaining what changed and how it compares to {our_name()}.\n'
        '- "connection": at most ONE sentence linking this change to a real item in last_14d_signals or last_14d_changes '
        '(or null if there is no genuine link).\n'
        '- "cited_signal_ids": list of integer signal IDs you actually used in connection.\n'
        '- "cited_change_ids": list of integer change IDs (from last_14d_changes) you actually used in connection.'
    )

    resp = call_claude_json(
        system_prompt=system_prompt,
        user_prompt=json.dumps(payload, default=str),
        max_tokens=320,
    )
    if not resp or not isinstance(resp.get("insight"), str) or not resp["insight"].strip():
        return None

    insight_text = limit_sentences(resp["insight"], 2)
    raw_conn = resp.get("connection")
    connection = limit_sentences(raw_conn, 1) if isinstance(raw_conn, str) and raw_conn.strip() else None

    valid_signals = {getattr(s, "id", None): s for s in recent_signals}
    valid_changes = {getattr(c, "id", None): c for c in recent_changes}

    sources: list[dict[str, Any]] = [
        {
            "type": "change",
            "id": getattr(change, "id", None),
            "label": f"{comp_name} · {getattr(change, 'product', None) or getattr(change, 'kind', '')}",
        }
    ]
    for sid in resp.get("cited_signal_ids") or []:
        if sid in valid_signals:
            sig = valid_signals[sid]
            sources.append(
                {"type": "signal", "id": sid, "label": getattr(sig, "headline", f"Signal #{sid}")}
            )
    for cid in resp.get("cited_change_ids") or []:
        if cid in valid_changes:
            ch = valid_changes[cid]
            sources.append(
                {
                    "type": "change",
                    "id": cid,
                    "label": getattr(ch, "summary", f"Change #{cid}"),
                }
            )

    # If Claude wrote a connection without citing any real ID, verify or discard fabricated link
    if connection and len(sources) == 1 and (recent_signals or recent_changes):
        # Keep only if we have no grounds to distrust; safer: fall back if ungrounded
        return None

    return insight_text, connection, sources


def _build_three_actions(
    competitor: Any,
    change: Any,
    our_item: Any | None,
) -> list[dict[str, str]]:
    """Create the 3 canonical response actions: match, promo, hold."""
    comp_name = getattr(competitor, "name", "Competitor") if competitor else "Competitor"
    kind = getattr(change, "kind", "")
    product = normalize_product(getattr(change, "product", None)) or getattr(change, "product", None) or "Latte"
    after_f = parse_float(getattr(change, "after", None))
    our_price = parse_float(getattr(our_item, "price", None)) if our_item else None
    our_size = parse_float(getattr(our_item, "size_oz", None)) if our_item else None

    if kind == "price_down" and after_f is not None:
        promo_price = round(max(1.00, after_f - 0.20), 2)
        hold_price_txt = f" at ${our_price:.2f}" if our_price is not None else ""
        return [
            {
                "kind": "match",
                "label": f"Match {comp_name} {product} at ${after_f:.2f}",
            },
            {
                "kind": "promo",
                "label": f"Weekend {product} ${promo_price:.2f} Sat–Sun",
            },
            {
                "kind": "hold",
                "label": f"Hold {product}{hold_price_txt} — protect margin & highlight house roast",
            },
        ]

    if kind == "fee_added":
        return [
            {
                "kind": "match",
                "label": f"Match {comp_name}'s add-on fee policy",
            },
            {
                "kind": "promo",
                "label": "Weekend free oat-milk upgrade Sat–Sun",
            },
            {
                "kind": "hold",
                "label": "Hold $0 alt-milk fee — win over frustrated regulars",
            },
        ]

    if kind == "shrinkflation":
        size_txt = f"full {int(our_size)}oz" if our_size else "full-size"
        promo_price = round(max(1.00, (our_price or 3.25) - 0.25), 2)
        return [
            {
                "kind": "match",
                "label": f"Keep {product} at {size_txt} & match price",
            },
            {
                "kind": "promo",
                "label": f"Weekend {product} ${promo_price:.2f} Sat–Sun — full {size_txt} portion",
            },
            {
                "kind": "hold",
                "label": f"Hold {product} price & call out our {size_txt} size",
            },
        ]

    if kind == "price_up" and after_f is not None:
        promo_price = round(max(1.00, (our_price or after_f) - 0.25), 2)
        return [
            {
                "kind": "match",
                "label": f"Raise {product} toward ${after_f:.2f} to capture margin",
            },
            {
                "kind": "promo",
                "label": f"Weekend {product} ${promo_price:.2f} Sat–Sun to attract switchers",
            },
            {
                "kind": "hold",
                "label": f"Hold {product} price — stay cheaper than {comp_name}",
            },
        ]

    # Generic fallback for item_added / item_removed / policy_changed
    return [
        {
            "kind": "match",
            "label": f"Match {comp_name}'s {product} update",
        },
        {
            "kind": "promo",
            "label": f"Run weekend {product} special Sat–Sun",
        },
        {
            "kind": "hold",
            "label": f"Hold current menu — monitor {comp_name} for 7 days",
        },
    ]


def _find_recent_price_insight(
    session: Any,
    competitor_id: Any,
    ref_dt: Any,
    window_seconds: int = 300,
) -> tuple[Any, Any] | None:
    """Find a recent price-change Insight for the same competitor within `window_seconds`."""
    Insight = get_model("Insight")
    Change = get_model("Change")

    insights = query_all(session, Insight)
    if not insights:
        return None
    insights.sort(
        key=lambda ins: (
            parse_dt(getattr(ins, "created_at", None)) or ref_dt,
            getattr(ins, "id", 0) or 0,
        ),
        reverse=True,
    )
    for ins in insights:
        primary_ch = get_by_id(session, Change, getattr(ins, "change_id", None))
        if primary_ch is None:
            continue
        if getattr(primary_ch, "competitor_id", None) != competitor_id:
            continue
        if getattr(primary_ch, "kind", None) not in ("price_down", "price_up", "shrinkflation"):
            continue
        ins_dt = parse_dt(getattr(ins, "created_at", None))
        ch_dt = parse_dt(getattr(primary_ch, "detected_at", None))
        anchor_dt = ch_dt or ins_dt
        if anchor_dt is None or abs((ref_dt - anchor_dt).total_seconds()) <= window_seconds:
            return ins, primary_ch
    return None


def _emit_threat_updates(session: Any, target_cid: Any) -> None:
    Competitor = get_model("Competitor")
    threats = recompute_threats(session, emit_updates=False)
    comp_by_id = {getattr(c, "id", None): c for c in query_all(session, Competitor)}
    for threat in threats:
        cid = getattr(threat, "competitor_id", None)
        comp = comp_by_id.get(cid)
        if cid == target_cid or getattr(threat, "score", 0) != getattr(threat, "prev_score", 0):
            emit_event("threat_updated", serialize_threat(threat, comp))


def on_change(session: Any, change: Any) -> Any:
    """Process a detected change into an Insight, 3 Actions, and Threat update.

    If a `fee_added` / `fee_removed` change arrives right after a price change
    for the same competitor (e.g., Daily Grind latte cut + oat-milk fee), it is
    folded into the existing price-change Insight instead of creating a separate
    alert card that would overshadow the menu-price actions.

    Emits: `insight`, `action_suggested` (for new insights), and `threat_updated`.
    """
    Competitor = get_model("Competitor")
    Insight = get_model("Insight")
    Action = get_model("Action")

    competitor = get_by_id(session, Competitor, getattr(change, "competitor_id", None))
    comp_name = getattr(competitor, "name", "Competitor") if competitor else "Competitor"
    kind = getattr(change, "kind", "")
    ref_dt = parse_dt(getattr(change, "detected_at", None)) or utc_now()

    # Fold simultaneous fee changes into the competitor's recent price-change alert
    if kind in ("fee_added", "fee_removed"):
        recent_pair = _find_recent_price_insight(
            session, getattr(change, "competitor_id", None), ref_dt, window_seconds=300
        )
        if recent_pair is not None:
            existing_insight, primary_change = recent_pair
            fee_desc = fee_description(change)
            if kind == "fee_added":
                fee_sentence = (
                    f"They also added a new fee ({fee_desc}), likely offsetting margin loss from the lower menu price."
                )
            else:
                fee_sentence = f"They also removed a fee ({fee_desc})."

            existing_text = (getattr(existing_insight, "text", "") or "").strip()
            if fee_desc.lower() not in existing_text.lower():
                existing_insight.text = f"{existing_text} {fee_sentence}".strip()

            existing_sources = list(load_json_field(getattr(existing_insight, "sources", None), []) or [])
            fee_src = {
                "type": "change",
                "id": getattr(change, "id", None),
                "label": f"{comp_name} · {fee_desc}",
            }
            if not any(
                s.get("type") == "change" and s.get("id") == fee_src["id"] for s in existing_sources
            ):
                existing_sources.append(fee_src)
            existing_insight.sources = format_json_for_model(Insight, "sources", existing_sources)
            existing_insight = save_obj(session, existing_insight)

            existing_actions = [
                a
                for a in query_all(session, Action)
                if getattr(a, "insight_id", None) == getattr(existing_insight, "id", None)
            ]
            emit_event(
                "insight",
                serialize_insight(session, existing_insight, primary_change, existing_actions),
            )
            _emit_threat_updates(session, getattr(change, "competitor_id", None))
            return existing_insight

    our_item = _find_our_menu_item(session, getattr(change, "product", None))
    recent_changes, recent_signals = _gather_recent_context(session, competitor, change)

    llm_result = _generate_insight_with_claude(
        competitor, change, our_item, recent_changes, recent_signals
    )
    if llm_result is not None:
        insight_text, connection, sources = llm_result
    else:
        insight_text, connection, sources = _template_insight_and_connection(
            competitor, change, our_item, recent_changes, recent_signals
        )

    # Guardrail: never allow a fee alert's text to wrongly say "cut prices"
    if kind in ("fee_added", "fee_removed") and re.search(r"\bcut\s+(?:its\s+)?prices?\b", insight_text, re.IGNORECASE):
        insight_text, connection, sources = _template_insight_and_connection(
            competitor, change, our_item, recent_changes, recent_signals
        )

    now = utc_now()
    insight = Insight(
        change_id=getattr(change, "id", 0),
        text=insight_text,
        connection=connection,
        sources=format_json_for_model(Insight, "sources", sources),
        created_at=format_dt_for_model(Insight, "created_at", now),
    )
    insight = save_obj(session, insight)

    action_specs = _build_three_actions(competitor, change, our_item)
    actions: list[Any] = []
    for spec in action_specs:
        action = Action(
            insight_id=getattr(insight, "id", 0),
            kind=spec["kind"],
            label=spec["label"],
            status="suggested",
            draft=None,
        )
        actions.append(save_obj(session, action))

    emit_event("insight", serialize_insight(session, insight, change, actions))
    emit_event("action_suggested", [serialize_action(a) for a in actions])
    _emit_threat_updates(session, getattr(change, "competitor_id", None))

    return insight

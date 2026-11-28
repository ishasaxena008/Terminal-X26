"""Point-and-ask analyst grounded strictly in tracked DB data (§B Person 3, Task 3).

Rules:
- Answer from tracked data only. Never invent causes or numbers.
- "this", "here", and "that" refer to `hover` (and `prev_hover` for "compare these").
- Return `{answer, sources: [{type, id, label}], anchor: hover.element_id}`, at most 2 sentences.
- Emit WS event `answer`.
- If there's no data, say "I don't have data on that."
- If asked about stocks or investing, say "I don't give investment advice."
"""

from __future__ import annotations

import json
import re
from datetime import timedelta
from typing import Any

from .compat import (
    CANONICAL_PRODUCTS,
    emit_event,
    get_model,
    iso_utc,
    load_json_field,
    normalize_product,
    parse_dt,
    parse_float,
    query_all,
    slugify,
    utc_now,
)
from .llm import call_claude_json, limit_sentences
from ..business import our_name

_INVESTMENT_RE = re.compile(
    r"\b("
    r"stock|stocks|share|shares|invest|investing|investment|ticker|sbux|"
    r"portfolio|buy\s+shares|sell\s+shares|short\s+sell|options|crypto|"
    r"bitcoin|etf|dividend|financial\s+advice|wall\s+street|nasdaq|nyse|tsx"
    r")\b",
    re.IGNORECASE,
)

_DEICTIC_RE = re.compile(r"\b(this|that|these|those|here|it)\b", re.IGNORECASE)
NO_HOVER_MSG = "Point at something on the dashboard first, then ask."
_COMPARE_RE = re.compile(r"\b(compare|versus|vs\.?|difference\s+between|cheaper\s+between)\b", re.IGNORECASE)
_WORRY_RE = re.compile(r"\b(worry|threat|risk|danger|concerned|scared|watch\s+out)\b", re.IGNORECASE)
_WHY_DROP_RE = re.compile(r"\b(why|drop|dropped|cut|fell|lower|change|changed|happen|happened|fee|shrink)\b", re.IGNORECASE)


def _hover_to_dict(hover: Any) -> dict[str, Any] | None:
    if hover is None:
        return None
    if isinstance(hover, dict):
        return hover
    if hasattr(hover, "model_dump"):
        return hover.model_dump()
    if hasattr(hover, "dict") and callable(hover.dict):
        return hover.dict()
    if hasattr(hover, "__dict__"):
        return {k: v for k, v in vars(hover).items() if not k.startswith("_")}
    return None


def _resolve_competitor(competitors: list[Any], ref: str | None) -> Any | None:
    if not ref:
        return None
    ref_lower = ref.strip().lower()
    ref_slug = slugify(ref)
    for comp in competitors:
        if (getattr(comp, "slug", "") or "").lower() == ref_slug:
            return comp
        if (getattr(comp, "name", "") or "").lower() == ref_lower:
            return comp
    for comp in competitors:
        c_name = (getattr(comp, "name", "") or "").lower()
        c_slug = (getattr(comp, "slug", "") or "").lower()
        if ref_lower in c_name or c_name in ref_lower or (ref_slug and ref_slug in c_slug):
            return comp
    return None


def _find_mentioned_competitor(competitors: list[Any], question: str) -> Any | None:
    q_lower = question.lower()
    for comp in competitors:
        name = (getattr(comp, "name", "") or "").lower()
        slug = (getattr(comp, "slug", "") or "").lower().replace("-", " ")
        if name and name in q_lower:
            return comp
        if slug and slug in q_lower:
            return comp
        # Match partial distinctive name like "Daily Grind" or "Bean There" or "Joe's"
        short = re.sub(r"\b(café|cafe|coffee|bakery)\b", "", name).strip()
        if len(short) >= 4 and short in q_lower:
            return comp
    return None


def _find_mentioned_product(question: str) -> str | None:
    q_lower = question.lower()
    for prod in CANONICAL_PRODUCTS:
        if prod.lower() in q_lower:
            return prod
    for keyword, canonical in (
        ("latte", "Latte"),
        ("cappuccino", "Cappuccino"),
        ("drip", "Drip Coffee"),
        ("cold brew", "Cold Brew"),
        ("matcha", "Matcha Latte"),
        ("croissant", "Croissant"),
        ("muffin", "Blueberry Muffin"),
        ("sandwich", "Breakfast Sandwich"),
    ):
        if keyword in q_lower:
            return canonical
    return None


def _latest_item_for(all_items: list[Any], comp_id: int | None, product: str | None) -> Any | None:
    if not product:
        return None
    norm = normalize_product(product)
    matches = [
        it
        for it in all_items
        if getattr(it, "competitor_id", None) == comp_id
        and normalize_product(getattr(it, "product", "")) == norm
    ]
    if not matches:
        return None
    matches.sort(key=lambda i: parse_dt(getattr(i, "observed_at", None)) or utc_now(), reverse=True)
    return matches[0]


def _our_price_for(our_items: list[Any], product: str | None) -> float | None:
    if not product:
        return None
    norm = normalize_product(product)
    for item in our_items:
        if normalize_product(getattr(item, "product", "")) == norm:
            return parse_float(getattr(item, "price", None))
    return None


def _dedupe_sources(sources: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: set[tuple[str, Any]] = set()
    out: list[dict[str, Any]] = []
    for src in sources:
        key = (str(src.get("type", "")), src.get("id"))
        if key not in seen:
            seen.add(key)
            out.append(src)
    return out


def _build_compare_response(
    hover: dict[str, Any],
    prev_hover: dict[str, Any],
    competitors: list[Any],
    our_items: list[Any],
    all_items: list[Any],
    threats: list[Any],
) -> tuple[str, list[dict[str, Any]]]:
    """Compare two hovered items/competitors directly from tracked data."""
    sources: list[dict[str, Any]] = []
    threat_by_cid = {getattr(t, "competitor_id", None): t for t in threats}

    def describe_side(h: dict[str, Any]) -> tuple[str, float | None]:
        comp_ref = h.get("competitor")
        prod = normalize_product(h.get("product"))
        val = parse_float(h.get("value"))

        if comp_ref in ("us", "priya", "priyas-cafe", "priya's café"):
            price = _our_price_for(our_items, prod) or val
            name = our_name()
            if prod and price is not None:
                return f"{name}'s {prod} (${price:.2f})", price
            return h.get("label") or name, price

        comp = _resolve_competitor(competitors, comp_ref)
        if comp is not None:
            cid = getattr(comp, "id", None)
            if prod:
                obs = _latest_item_for(all_items, cid, prod)
                price = parse_float(getattr(obs, "price", None)) if obs else val
                if obs:
                    sources.append(
                        {"type": "item", "id": getattr(obs, "id", cid), "label": f"{comp.name} · {prod}"}
                    )
                if price is not None:
                    return f"{comp.name}'s {prod} (${price:.2f})", price
            thr = threat_by_cid.get(cid)
            if thr is not None:
                sources.append(
                    {"type": "threat", "id": cid, "label": f"{comp.name} threat {thr.score}"}
                )
                return f"{comp.name} (threat {thr.score}/100)", float(thr.score)
            return comp.name, val

        return h.get("label") or "the hovered item", val

    left_label, left_val = describe_side(prev_hover)
    right_label, right_val = describe_side(hover)

    if left_val is not None and right_val is not None:
        diff = abs(left_val - right_val)
        if hover.get("kind") == "competitor_card" and prev_hover.get("kind") == "competitor_card":
            higher = right_label if right_val >= left_val else left_label
            answer = f"{left_label} vs {right_label}: {higher} poses the higher competitive threat by {int(diff)} points."
        elif left_val == right_val:
            answer = f"{left_label} and {right_label} are currently priced identically."
        else:
            cheaper = right_label if right_val < left_val else left_label
            pct = (diff / max(left_val, right_val)) * 100.0 if max(left_val, right_val) > 0 else 0.0
            answer = f"{cheaper} is cheaper by ${diff:.2f} ({pct:.1f}%) compared to the other ({left_label} vs {right_label})."
        return limit_sentences(answer, 2), _dedupe_sources(sources)

    return f"Comparing {left_label} and {right_label}, I don't have enough matching price data to compute a gap.", _dedupe_sources(sources)


def _gather_ask_context(
    session: Any,
    question: str,
    hover: dict[str, Any] | None,
    prev_hover: dict[str, Any] | None,
) -> dict[str, Any]:
    Competitor = get_model("Competitor")
    OurMenuItem = get_model("OurMenuItem")
    Item = get_model("Item")
    Change = get_model("Change")
    Signal = get_model("Signal")
    Insight = get_model("Insight")
    Threat = get_model("Threat")
    ResearchCard = get_model("ResearchCard")

    competitors = query_all(session, Competitor)
    our_items = query_all(session, OurMenuItem)
    all_items = query_all(session, Item)
    all_changes = query_all(session, Change)
    all_signals = query_all(session, Signal)
    all_insights = query_all(session, Insight)
    all_threats = query_all(session, Threat)
    all_research = query_all(session, ResearchCard)

    hover_comp = _resolve_competitor(competitors, hover.get("competitor")) if hover else None
    q_comp = _find_mentioned_competitor(competitors, question)
    target_comp = hover_comp or q_comp

    hover_prod = normalize_product(hover.get("product")) if hover else None
    q_prod = _find_mentioned_product(question)
    target_prod = hover_prod or q_prod

    # Filter relevant changes, insights, signals, threats
    now = utc_now()
    cutoff_30d = now - timedelta(days=30)

    relevant_changes: list[Any] = []
    for ch in all_changes:
        if target_comp is not None and getattr(ch, "competitor_id", None) != getattr(target_comp, "id", None):
            continue
        if target_prod is not None:
            ch_prod = normalize_product(getattr(ch, "product", None))
            if ch_prod != target_prod:
                continue
        relevant_changes.append(ch)
    # If product filter yielded nothing, broaden to all changes for that competitor
    if not relevant_changes and target_comp is not None:
        relevant_changes = [
            ch for ch in all_changes if getattr(ch, "competitor_id", None) == getattr(target_comp, "id", None)
        ]
    relevant_changes.sort(
        key=lambda c: parse_dt(getattr(c, "detected_at", None)) or now,
        reverse=True,
    )

    change_ids = {getattr(c, "id", None) for c in relevant_changes}
    relevant_insights = [
        ins for ins in all_insights if getattr(ins, "change_id", None) in change_ids
    ]

    relevant_signals: list[Any] = []
    comp_id = getattr(target_comp, "id", None) if target_comp else None
    comp_name_l = (getattr(target_comp, "name", "") or "").lower() if target_comp else ""
    for sig in all_signals:
        sig_dt = parse_dt(getattr(sig, "at", None))
        if sig_dt is not None and sig_dt < cutoff_30d:
            continue
        sig_cid = getattr(sig, "competitor_id", None)
        hl = (getattr(sig, "headline", "") or "").lower()
        if target_comp is None:
            relevant_signals.append(sig)
        elif sig_cid == comp_id or (comp_name_l and comp_name_l in hl) or (sig_cid is None and getattr(sig, "type", "") == "opening"):
            relevant_signals.append(sig)
    relevant_signals.sort(key=lambda s: parse_dt(getattr(s, "at", None)) or now, reverse=True)

    target_threat = None
    if target_comp is not None:
        for thr in all_threats:
            if getattr(thr, "competitor_id", None) == comp_id:
                target_threat = thr
                break

    # Check if hovering or asking about a research card
    matching_research = None
    if hover and hover.get("kind") == "research_card":
        label_l = (hover.get("label") or hover.get("competitor") or "").lower()
        for rc in all_research:
            if (getattr(rc, "name", "") or "").lower() in label_l or label_l in (getattr(rc, "name", "") or "").lower():
                matching_research = rc
                break
    if matching_research is None:
        q_lower = question.lower()
        for rc in all_research:
            rc_name = (getattr(rc, "name", "") or "").lower()
            if rc_name and rc_name in q_lower:
                matching_research = rc
                break

    return {
        "competitors": competitors,
        "our_items": our_items,
        "all_items": all_items,
        "all_threats": all_threats,
        "target_comp": target_comp,
        "target_prod": target_prod,
        "relevant_changes": relevant_changes,
        "relevant_insights": relevant_insights,
        "relevant_signals": relevant_signals,
        "target_threat": target_threat,
        "matching_research": matching_research,
    }


def _template_ask_answer(
    question: str,
    hover: dict[str, Any] | None,
    prev_hover: dict[str, Any] | None,
    ctx: dict[str, Any],
) -> tuple[str, list[dict[str, Any]]]:
    """Deterministic grounded answer (<= 2 sentences) with verified sources."""
    # 1. Compare mode when both hover & prev_hover are present
    if _COMPARE_RE.search(question) and hover and prev_hover:
        return _build_compare_response(
            hover,
            prev_hover,
            ctx["competitors"],
            ctx["our_items"],
            ctx["all_items"],
            ctx["all_threats"],
        )

    # 2. Research card hover / question
    rc = ctx["matching_research"]
    if rc is not None:
        dist = getattr(rc, "distance_m", None)
        dist_txt = f" ({dist}m away)" if dist is not None else ""
        threat_est = getattr(rc, "threat_estimate", None)
        threat_txt = f" Estimated threat score: {threat_est}/100." if threat_est is not None else ""
        summary = getattr(rc, "summary", "") or f"{rc.name} was researched from a recent mention."
        answer = f"{rc.name}{dist_txt}: {summary}{threat_txt}"
        return limit_sentences(answer, 2), [
            {"type": "research", "id": getattr(rc, "id", None), "label": getattr(rc, "name", "Research")}
        ]

    target_comp = ctx["target_comp"]
    target_prod = ctx["target_prod"]
    changes = ctx["relevant_changes"]
    insights = ctx["relevant_insights"]
    signals = ctx["relevant_signals"]
    threat = ctx["target_threat"]
    our_items = ctx["our_items"]
    all_items = ctx["all_items"]

    # 3. Hovering a news/opening marker directly
    if hover and hover.get("kind") == "news_marker" and signals:
        sig = signals[0]
        sources = [{"type": "signal", "id": getattr(sig, "id", None), "label": getattr(sig, "headline", "Signal")}]
        answer = f"{getattr(sig, 'headline', '')}."
        if changes:
            ch = changes[0]
            answer += f" Shortly after, {getattr(ch, 'summary', '')}"
            sources.append({"type": "change", "id": getattr(ch, "id", None), "label": getattr(ch, "summary", "Change")})
        return limit_sentences(answer, 2), _dedupe_sources(sources)

    # 4. No matching competitor, product, or tracked data
    if target_comp is None and target_prod is None and not hover:
        return "I don't have data on that.", []

    if target_comp is None and target_prod is not None:
        our_p = _our_price_for(our_items, target_prod)
        if our_p is None and not changes:
            return "I don't have data on that.", []
        if changes:
            ch = changes[0]
            sources = [{"type": "change", "id": getattr(ch, "id", None), "label": getattr(ch, "summary", target_prod)}]
            return limit_sentences(getattr(ch, "summary", ""), 2), sources
        return f"{our_name()} currently prices {target_prod} at ${our_p:.2f}.", [
            {"type": "menu", "id": target_prod, "label": f"{our_name()} · {target_prod}"}
        ]

    if target_comp is None:
        return "I don't have data on that.", []

    comp_name = getattr(target_comp, "name", "This competitor")
    comp_id = getattr(target_comp, "id", None)
    sources: list[dict[str, Any]] = []

    # 5. "Should I worry about them?" / threat questions
    if _WORRY_RE.search(question) and threat is not None:
        score = getattr(threat, "score", 0)
        prev = getattr(threat, "prev_score", score)
        reason = getattr(threat, "reason", "")
        delta_txt = f" (up from {prev})" if score > prev else (f" (down from {prev})" if score < prev else "")
        sources.append({"type": "threat", "id": comp_id, "label": f"{comp_name} threat {score}/100"})
        s1 = f"{comp_name} has a threat score of {score}/100{delta_txt} — {reason}."
        if changes:
            ch = changes[0]
            sources.append(
                {"type": "change", "id": getattr(ch, "id", None), "label": f"{comp_name} · {getattr(ch, 'product', None) or getattr(ch, 'kind', '')}"}
            )
            s2 = getattr(ch, "summary", "")
            return limit_sentences(f"{s1} {s2}", 2), _dedupe_sources(sources)
        return limit_sentences(s1, 2), _dedupe_sources(sources)

    # 6. "Why did this drop?" / change explanation (core demo path!)
    if changes and (_WHY_DROP_RE.search(question) or (hover and hover.get("kind") in ("price_cell", "chart_point", "alert"))):
        ch = changes[0]
        ch_id = getattr(ch, "id", None)
        ch_prod = getattr(ch, "product", None) or target_prod or "menu"
        before_f = parse_float(getattr(ch, "before", None))
        after_f = parse_float(getattr(ch, "after", None))

        sources.append(
            {
                "type": "change",
                "id": ch_id,
                "label": f"{comp_name} · {ch_prod}",
            }
        )

        # Sentence 1: exact price/change fact
        if getattr(ch, "summary", ""):
            s1 = getattr(ch, "summary", "").strip()
            if not s1.endswith("."):
                s1 += "."
        elif before_f is not None and after_f is not None:
            s1 = f"{comp_name} changed its {ch_prod} from ${before_f:.2f} to ${after_f:.2f}."
        else:
            s1 = f"{comp_name} made a {getattr(ch, 'kind', 'menu')} change on {ch_prod}."

        # Sentence 2: connection from saved insight or recent opening/signal
        s2 = ""
        matching_insight = next(
            (ins for ins in insights if getattr(ins, "change_id", None) == ch_id), None
        )
        if matching_insight is not None and getattr(matching_insight, "connection", None):
            s2 = str(getattr(matching_insight, "connection")).strip()
            for src in load_json_field(getattr(matching_insight, "sources", None), []) or []:
                if isinstance(src, dict) and src.get("type") and src.get("id") is not None:
                    sources.append(src)
        elif signals:
            sig = signals[0]
            s2 = f"Tracked context: {getattr(sig, 'headline', '')}."
            sources.append(
                {
                    "type": "signal",
                    "id": getattr(sig, "id", None),
                    "label": getattr(sig, "headline", "Local signal"),
                }
            )
        elif target_prod:
            our_p = _our_price_for(our_items, target_prod)
            if our_p is not None and after_f is not None:
                diff = our_p - after_f
                if diff > 0:
                    s2 = f"That puts them ${diff:.2f} below your ${our_p:.2f} {target_prod}."

        answer = f"{s1} {s2}".strip() if s2 else s1
        return limit_sentences(answer, 2), _dedupe_sources(sources)

    # 7. Static price lookup for hovered competitor + product
    if target_prod:
        obs = _latest_item_for(all_items, comp_id, target_prod)
        our_p = _our_price_for(our_items, target_prod)
        if obs is not None:
            their_p = parse_float(getattr(obs, "price", None))
            sources.append({"type": "item", "id": getattr(obs, "id", comp_id), "label": f"{comp_name} · {target_prod}"})
            if their_p is not None and our_p is not None:
                diff = their_p - our_p
                rel = f"${abs(diff):.2f} cheaper than" if diff < 0 else (f"${diff:.2f} more than" if diff > 0 else "the same as")
                return (
                    f"{comp_name} charges ${their_p:.2f} for {target_prod}, which is {rel} your ${our_p:.2f} price.",
                    sources,
                )
            if their_p is not None:
                return f"{comp_name} currently charges ${their_p:.2f} for {target_prod}.", sources

    if threat is not None:
        sources.append({"type": "threat", "id": comp_id, "label": f"{comp_name} threat {threat.score}/100"})
        return f"{comp_name} is at threat score {threat.score}/100 ({threat.reason}).", sources

    return "I don't have data on that.", []


def _ask_with_claude(
    question: str,
    hover: dict[str, Any] | None,
    prev_hover: dict[str, Any] | None,
    ctx: dict[str, Any],
) -> tuple[str, list[dict[str, Any]]] | None:
    """Use Claude to answer strictly from the tracked DB context (<= 2 sentences)."""
    # Build verified source registry so Claude can only cite real DB items
    registry: dict[str, dict[str, Any]] = {}
    comp = ctx["target_comp"]
    comp_name = getattr(comp, "name", "Competitor") if comp else None

    changes_json = []
    for ch in ctx["relevant_changes"][:6]:
        cid = getattr(ch, "id", None)
        key = f"change:{cid}"
        registry[key] = {
            "type": "change",
            "id": cid,
            "label": f"{comp_name or 'Competitor'} · {getattr(ch, 'product', None) or getattr(ch, 'kind', '')}",
        }
        changes_json.append(
            {
                "source_key": key,
                "kind": getattr(ch, "kind", None),
                "product": getattr(ch, "product", None),
                "before": getattr(ch, "before", None),
                "after": getattr(ch, "after", None),
                "pct": getattr(ch, "pct", None),
                "detected_at": iso_utc(getattr(ch, "detected_at", None)),
                "summary": getattr(ch, "summary", ""),
            }
        )

    signals_json = []
    for sig in ctx["relevant_signals"][:6]:
        sid = getattr(sig, "id", None)
        key = f"signal:{sid}"
        registry[key] = {
            "type": "signal",
            "id": sid,
            "label": getattr(sig, "headline", f"Signal #{sid}"),
        }
        signals_json.append(
            {
                "source_key": key,
                "type": getattr(sig, "type", None),
                "headline": getattr(sig, "headline", ""),
                "at": iso_utc(getattr(sig, "at", None)),
            }
        )

    threat = ctx["target_threat"]
    threat_json = None
    if threat is not None and comp is not None:
        key = f"threat:{getattr(comp, 'id', None)}"
        registry[key] = {
            "type": "threat",
            "id": getattr(comp, "id", None),
            "label": f"{comp_name} threat {threat.score}/100",
        }
        threat_json = {
            "source_key": key,
            "score": getattr(threat, "score", 0),
            "prev_score": getattr(threat, "prev_score", 0),
            "reason": getattr(threat, "reason", ""),
        }

    # If there is genuinely no relevant context to ground an answer, skip LLM
    if not changes_json and not signals_json and threat_json is None and ctx["matching_research"] is None:
        return None

    insights_json = [
        {
            "change_id": getattr(ins, "change_id", None),
            "text": getattr(ins, "text", ""),
            "connection": getattr(ins, "connection", None),
        }
        for ins in ctx["relevant_insights"][:4]
    ]

    our_menu_json = [
        {"product": getattr(i, "product", ""), "price": getattr(i, "price", None), "size_oz": getattr(i, "size_oz", None)}
        for i in ctx["our_items"]
    ]

    payload = {
        "question": question,
        "hover": hover,
        "prev_hover": prev_hover,
        "target_competitor": comp_name,
        "target_product": ctx["target_prod"],
        "our_menu": our_menu_json,
        "changes": changes_json,
        "insights": insights_json,
        "signals": signals_json,
        "threat": threat_json,
    }

    system_prompt = (
        f"You are SignalGrid's point-and-ask analyst for {our_name()}. "
        'In the user\'s question, "this", "here", and "that" refer to `hover` '
        '(and "compare these" refers to `hover` and `prev_hover`). '
        "Answer ONLY from the provided tracked JSON data. Never invent causes, prices, or facts. "
        'If the tracked data cannot answer the question, respond with "I don\'t have data on that." '
        "Keep your answer to AT MOST 2 concise sentences. "
        'Return strict JSON: {"answer": "...", "source_keys": ["change:1", "signal:2"]}.'
    )

    resp = call_claude_json(
        system_prompt=system_prompt,
        user_prompt=json.dumps(payload, default=str),
        max_tokens=220,
    )
    if not resp or not isinstance(resp.get("answer"), str) or not resp["answer"].strip():
        return None

    answer = limit_sentences(resp["answer"], 2)
    sources = [registry[k] for k in (resp.get("source_keys") or []) if k in registry]
    if not sources and "don't have data" not in answer.lower() and changes_json:
        # Ensure at least the primary change is cited if Claude forgot source_keys
        sources.append(registry[changes_json[0]["source_key"]])

    return answer, _dedupe_sources(sources)


def ask(
    session: Any,
    question: str,
    hover: dict[str, Any] | None = None,
    prev_hover: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Answer a spoken/typed question anchored to the user's current hover context.

    Returns `AnswerOut {answer, sources, anchor}` and emits WS `answer`.
    """
    hover_d = _hover_to_dict(hover)
    prev_hover_d = _hover_to_dict(prev_hover)
    anchor = hover_d.get("element_id") if hover_d else None

    # Non-negotiable guardrail: never give stock or investment advice
    if _INVESTMENT_RE.search(question or ""):
        result = {
            "answer": "I don't give investment advice.",
            "sources": [],
            "anchor": anchor,
        }
        emit_event("answer", result)
        return result

    ctx = _gather_ask_context(session, question or "", hover_d, prev_hover_d)

    # For explicit two-hover comparisons, deterministic math is fast and exact
    if _COMPARE_RE.search(question or "") and hover_d and prev_hover_d:
        answer, sources = _template_ask_answer(question, hover_d, prev_hover_d, ctx)
    else:
        llm_out = _ask_with_claude(question or "", hover_d, prev_hover_d, ctx)
        if llm_out is not None:
            answer, sources = llm_out
        else:
            answer, sources = _template_ask_answer(question or "", hover_d, prev_hover_d, ctx)

    if not hover_d and not sources and _DEICTIC_RE.search(question or ""):
        answer = NO_HOVER_MSG          # "why did THIS drop?" with nothing hovered: tell them how to use it
    result = {
        "answer": limit_sentences(answer, 2),
        "sources": sources,
        "anchor": anchor,
    }
    emit_event("answer", result)
    return result

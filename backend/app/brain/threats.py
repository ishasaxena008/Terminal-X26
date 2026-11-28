"""Explainable threat scoring (0–100) per competitor (§B Person 3, Task 5).

Formula (documented for README):
- Price gap (0–40 pts): average over shared products of
  `(our_price - their_price) / our_price`, clamped to [0.0, 0.20], times 200.
- Price drops in the last 14 days (0–20 pts): +10 per `price_down` change, max 20.
- Distance (0–20 pts): <300m -> 20, <1000m -> 10, otherwise 0.
- New opening or expansion signal within 1km in the last 14 days (0–10 pts): +10.
- Review trend (-10 to +10 pts): sentiment from recent `review` signals.

Total is clamped to [0, 100]. `reason` names the top 2 contributors.
"""

from __future__ import annotations

import re
from datetime import timedelta
from typing import Any

from .compat import (
    emit_event,
    format_dt_for_model,
    get_model,
    normalize_product,
    parse_dt,
    parse_float,
    query_all,
    save_obj,
    utc_now,
)
from .serializers import serialize_threat

_POSITIVE_REVIEW_WORDS = (
    "up",
    "rising",
    "rave",
    "surge",
    "positive",
    "higher",
    "best",
    "4.8",
    "4.9",
    "5.0",
    "viral",
    "trending",
    "praise",
)
_NEGATIVE_REVIEW_WORDS = (
    "down",
    "drop",
    "declin",
    "fell",
    "complaint",
    "slow",
    "negative",
    "bad",
    "worse",
    "1-star",
    "2-star",
    "poor",
)


def _latest_competitor_prices(all_items: list[Any], competitor_id: int) -> dict[str, float]:
    """Return latest observed price per canonical product for a competitor."""
    latest: dict[str, tuple[Any, float]] = {}
    for item in all_items:
        if getattr(item, "competitor_id", None) != competitor_id:
            continue
        prod = normalize_product(getattr(item, "product", ""))
        price = parse_float(getattr(item, "price", None))
        if not prod or price is None:
            continue
        obs_dt = parse_dt(getattr(item, "observed_at", None))
        prev = latest.get(prod)
        if prev is None:
            latest[prod] = (obs_dt, price)
        else:
            prev_dt, _ = prev
            if obs_dt is not None and (prev_dt is None or obs_dt >= prev_dt):
                latest[prod] = (obs_dt, price)
    return {prod: price for prod, (_, price) in latest.items()}


def _extract_distance_m(headline: str) -> int | None:
    """Extract a distance in meters from text like '200m' or '0.6km'."""
    m_match = re.search(r"(\d+(?:\.\d+)?)\s*m\b", headline.lower())
    if m_match:
        return int(float(m_match.group(1)))
    km_match = re.search(r"(\d+(?:\.\d+)?)\s*km\b", headline.lower())
    if km_match:
        return int(float(km_match.group(1)) * 1000)
    return None


def _has_nearby_opening_signal(
    signals: list[Any],
    competitor: Any,
    cutoff_dt: Any,
) -> bool:
    """True if an opening/expansion signal within 1km occurred in last 14 days."""
    comp_id = getattr(competitor, "id", None)
    comp_name = (getattr(competitor, "name", "") or "").lower()
    comp_dist = getattr(competitor, "distance_m", None)

    for sig in signals:
        sig_dt = parse_dt(getattr(sig, "at", None))
        if sig_dt is not None and sig_dt < cutoff_dt:
            continue
        sig_type = (getattr(sig, "type", "") or "").lower()
        headline = getattr(sig, "headline", "") or ""
        headline_lower = headline.lower()
        is_opening = sig_type == "opening" or any(
            kw in headline_lower for kw in ("opened", "opening", "expansion", "expanding", "new café", "new cafe")
        )
        if not is_opening:
            continue

        sig_cid = getattr(sig, "competitor_id", None)
        if sig_cid is not None and sig_cid != comp_id:
            # Another competitor's private signal, unless it explicitly mentions this competitor
            if not (comp_name and comp_name in headline_lower):
                continue

        # Check within 1km (by signal text, or competitor distance, or direct link)
        mentioned_dist = _extract_distance_m(headline)
        if mentioned_dist is not None:
            if mentioned_dist <= 1000:
                return True
            continue
        if comp_dist is not None and comp_dist <= 1000:
            return True
        if sig_cid == comp_id or (comp_name and comp_name in headline_lower):
            return True
    return False


def _compute_review_trend(signals: list[Any], competitor_id: int, cutoff_dt: Any) -> int:
    """Compute review trend adjustment in [-10, +10] from recent review signals."""
    score = 0
    for sig in signals:
        if getattr(sig, "competitor_id", None) != competitor_id:
            continue
        if (getattr(sig, "type", "") or "").lower() != "review":
            continue
        sig_dt = parse_dt(getattr(sig, "at", None))
        if sig_dt is not None and sig_dt < cutoff_dt:
            continue
        headline = (getattr(sig, "headline", "") or "").lower()
        # Explicit signed numeric delta like "+5" or "-8"
        explicit = re.search(r"([+-]\s*\d+)\s*(?:pts?|points?|trend)?", headline)
        if explicit:
            score += int(explicit.group(1).replace(" ", ""))
            continue
        pos = sum(1 for kw in _POSITIVE_REVIEW_WORDS if kw in headline)
        neg = sum(1 for kw in _NEGATIVE_REVIEW_WORDS if kw in headline)
        if pos > neg:
            score += 5
        elif neg > pos:
            score -= 5
    return max(-10, min(10, score))


def compute_threat_breakdown(
    competitor: Any,
    our_prices: dict[str, float],
    all_items: list[Any],
    all_changes: list[Any],
    all_signals: list[Any],
    *,
    now: Any = None,
) -> dict[str, Any]:
    """Compute exact score and contributor breakdown for one competitor."""
    now = now or utc_now()
    cutoff_14d = now - timedelta(days=14)
    cutoff_30d = now - timedelta(days=30)
    comp_id = getattr(competitor, "id", None)

    # 1. Price gap (0–40 points)
    their_prices = _latest_competitor_prices(all_items, comp_id)
    shared_gaps: list[float] = []
    for prod, our_p in our_prices.items():
        if our_p <= 0:
            continue
        their_p = their_prices.get(prod)
        if their_p is not None:
            shared_gaps.append((our_p - their_p) / our_p)

    avg_gap_ratio = sum(shared_gaps) / len(shared_gaps) if shared_gaps else 0.0
    clamped_gap = max(0.0, min(0.20, avg_gap_ratio))
    price_gap_pts = round(clamped_gap * 200.0)
    avg_gap_pct = round(avg_gap_ratio * 100.0, 1)

    # 2. Price drops in last 14 days (+10 each, max 20)
    recent_drops: list[Any] = []
    for ch in all_changes:
        if getattr(ch, "competitor_id", None) != comp_id:
            continue
        if getattr(ch, "kind", None) != "price_down":
            continue
        ch_dt = parse_dt(getattr(ch, "detected_at", None))
        if ch_dt is None or ch_dt >= cutoff_14d:
            recent_drops.append(ch)
    recent_drops.sort(
        key=lambda c: parse_dt(getattr(c, "detected_at", None)) or now,
        reverse=True,
    )
    drops_pts = min(len(recent_drops) * 10, 20)

    # 3. Distance (<300m = 20, <1000m = 10, else 0)
    dist_m = getattr(competitor, "distance_m", None)
    if dist_m is not None and dist_m < 300:
        distance_pts = 20
    elif dist_m is not None and dist_m < 1000:
        distance_pts = 10
    else:
        distance_pts = 0

    # 4. Opening / expansion signal within 1km in last 14 days (+10)
    opening_pts = 10 if _has_nearby_opening_signal(all_signals, competitor, cutoff_14d) else 0

    # 5. Review trend (-10 to +10)
    review_pts = _compute_review_trend(all_signals, comp_id, cutoff_30d)

    total = max(0, min(100, int(round(price_gap_pts + drops_pts + distance_pts + opening_pts + review_pts))))

    # Build contributor list for top-2 explanation
    contributors: list[tuple[int, str]] = []
    if price_gap_pts > 0:
        contributors.append((price_gap_pts, f"prices {round(avg_gap_pct)}% below you"))
    if drops_pts > 0:
        latest_prod = (getattr(recent_drops[0], "product", None) or "menu").lower()
        if len(recent_drops) == 1:
            contributors.append((drops_pts, f"cut {latest_prod} this week"))
        else:
            contributors.append((drops_pts, f"{len(recent_drops)} price cuts in 14d"))
    if distance_pts > 0 and dist_m is not None:
        contributors.append((distance_pts, f"only {dist_m}m away"))
    if opening_pts > 0:
        contributors.append((opening_pts, "new opening nearby"))
    if review_pts > 0:
        contributors.append((review_pts, "reviews trending up"))
    elif review_pts < 0:
        contributors.append((abs(review_pts), "reviews trending down"))

    contributors.sort(key=lambda pair: pair[0], reverse=True)
    top_reasons = [label for _, label in contributors[:2]]

    return {
        "score": total,
        "price_gap_pts": price_gap_pts,
        "avg_gap_pct": avg_gap_pct,
        "drops_pts": drops_pts,
        "distance_pts": distance_pts,
        "opening_pts": opening_pts,
        "review_pts": review_pts,
        "top_reasons": top_reasons,
    }


def _format_reason(score: int, prev_score: int, top_reasons: list[str]) -> str:
    if score > prev_score:
        prefix = "Threat ↑"
    elif score < prev_score:
        prefix = "Threat ↓"
    else:
        prefix = "Threat"

    if not top_reasons:
        return f"{prefix}: prices steady, low immediate pressure"
    return f"{prefix}: {', '.join(top_reasons)}"


def recompute_threats(session: Any, *, emit_updates: bool = False) -> list[Any]:
    """Recompute and persist threat scores (0–100) for all tracked competitors."""
    Competitor = get_model("Competitor")
    OurMenuItem = get_model("OurMenuItem")
    Item = get_model("Item")
    Change = get_model("Change")
    Signal = get_model("Signal")
    Threat = get_model("Threat")

    competitors = query_all(session, Competitor)
    our_items = query_all(session, OurMenuItem)
    all_items = query_all(session, Item)
    all_changes = query_all(session, Change)
    all_signals = query_all(session, Signal)
    existing_threats = query_all(session, Threat)

    our_prices: dict[str, float] = {}
    for item in our_items:
        prod = normalize_product(getattr(item, "product", ""))
        price = parse_float(getattr(item, "price", None))
        if prod and price is not None:
            our_prices[prod] = price

    existing_by_cid: dict[int, Any] = {
        getattr(t, "competitor_id", None): t for t in existing_threats
    }

    now = utc_now()
    updated_threats: list[Any] = []

    for comp in competitors:
        comp_id = getattr(comp, "id", None)
        breakdown = compute_threat_breakdown(
            comp,
            our_prices,
            all_items,
            all_changes,
            all_signals,
            now=now,
        )
        new_score = breakdown["score"]
        existing = existing_by_cid.get(comp_id)

        if existing is not None:
            old_score = int(getattr(existing, "score", new_score))
            if new_score != old_score:
                prev_score = old_score
            else:
                prev_score = int(getattr(existing, "prev_score", old_score))
            reason = _format_reason(new_score, prev_score, breakdown["top_reasons"])
            existing.prev_score = prev_score
            existing.score = new_score
            existing.reason = reason
            existing.updated_at = format_dt_for_model(Threat, "updated_at", now)
            threat_row = save_obj(session, existing)
        else:
            prev_score = new_score
            reason = _format_reason(new_score, prev_score, breakdown["top_reasons"])
            threat_row = Threat(
                competitor_id=comp_id,
                score=new_score,
                prev_score=prev_score,
                reason=reason,
                updated_at=format_dt_for_model(Threat, "updated_at", now),
            )
            threat_row = save_obj(session, threat_row)

        updated_threats.append(threat_row)
        if emit_updates:
            emit_event("threat_updated", serialize_threat(threat_row, comp))

    return updated_threats

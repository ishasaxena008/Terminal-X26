"""Threat score 0-100 per competitor, explainable. Person 3 owns this.

FORMULA (documented for the README):
  price gap   avg over shared products of (our price - their price) / our price, clamped to 0-20%, x 200  -> 0-40
  price drops +10 per price_down in the last 14 days, max 20                                              -> 0-20
  distance    < 300 m = 20, < 1 km = 10, otherwise 0                                                      -> 0-20
  opening     a new opening / expansion signal for them in the last 14 days (within 1 km)                 -> +10
  reviews     review signals in the last 14 days: +5 each if they are rising, -5 each if falling, +-10 cap -> -10..+10
  total       clamped to 0-100. The reason names the top 2 contributors, e.g.
              "Threat ↑: prices 21% below you, cut latte this week".
"""
from __future__ import annotations

import re
from datetime import timedelta
from typing import Optional

from sqlmodel import select

from .. import schemas
from ..models import Change, Competitor, OurMenuItem, Signal, Threat, push_threat_score, utcnow

_UP = re.compile(r"\b(rated|praise|praised|rave|raves|5-star|five-star|improv|surge|popular|viral|love|loved)\w*", re.I)
_DOWN = re.compile(r"\b(complain|decline|declin|worse|1-star|one-star|poor|drop in|slump|closing|closed|bad)\w*", re.I)


def review_points(headlines: list[str]) -> int:
    pts = 0
    for h in headlines:
        pts += 5 if _UP.search(h) and not _DOWN.search(h) else -5 if _DOWN.search(h) and not _UP.search(h) else 0
    return max(-10, min(10, pts))


def score_parts(gap_frac: float, drop_products: list[str], distance_m: Optional[int], opening: bool,
                review_pts: int) -> list[tuple[float, str]]:
    """Pure function (easy to test): returns [(points, reason_label)]."""
    parts: list[tuple[float, str]] = [
        (max(0.0, min(gap_frac, 0.20)) * 200, f"prices {round(gap_frac * 100)}% below you" if gap_frac > 0 else ""),
    ]
    names = sorted(set(drop_products))
    drop_label = (f"cut {names[0].lower()} this week" if len(names) == 1 else "cut prices this week") if names else ""
    parts.append((min(20, 10 * len(drop_products)), drop_label))
    parts.append((20 if distance_m is not None and distance_m < 300 else 10 if distance_m is not None and distance_m < 1000 else 0,
                  f"{distance_m}m away" if distance_m else ""))
    parts.append((10 if opening else 0, "new café opened nearby" if opening else ""))
    parts.append((review_pts, "reviews trending up" if review_pts > 0 else "reviews trending down" if review_pts < 0 else ""))
    return parts


def total(parts: list[tuple[float, str]]) -> int:
    return max(0, min(100, int(round(sum(p for p, _ in parts)))))


def reason(parts: list[tuple[float, str]], arrow: str) -> str:
    """Top 2 contributors. Distance is background, not news, so it only fills a free slot."""
    live = [(pts, label) for pts, label in parts if pts > 0 and label and not label.endswith("m away")]
    dist = [(pts, label) for pts, label in parts if pts > 0 and label and label.endswith("m away")]
    top = [label for _, label in sorted(live, key=lambda x: -x[0])][:2]
    if len(top) < 2:
        top += [label for _, label in dist][: 2 - len(top)]
    if not top:
        return "Low threat"
    return f"Threat {arrow}: {', '.join(top)}".replace("Threat : ", "Threat: ")


def recompute_threats(session) -> list[Threat]:
    now = utcnow()
    since = now - timedelta(days=14)
    ours = {m.product: m.price for m in session.exec(select(OurMenuItem)).all()}
    prices = schemas.current_prices(session)
    out = []
    for c in session.exec(select(Competitor)).all():
        gaps = [(ours[p] - d["price"]) / ours[p] for p, d in prices.get(c.id, {}).items() if p in ours and ours[p]]
        gap = sum(gaps) / len(gaps) if gaps else 0.0
        drops = session.exec(select(Change).where(Change.competitor_id == c.id).where(Change.kind == "price_down")
                             .where(Change.detected_at >= since)).all()
        sigs = session.exec(select(Signal).where(Signal.competitor_id == c.id).where(Signal.at >= since)).all()
        opening = any(s.type == "opening" for s in sigs)
        rev = review_points([s.headline for s in sigs if s.type == "review"])
        parts = score_parts(gap, [d.product for d in drops if d.product], c.distance_m, opening, rev)
        score = total(parts)
        t = session.get(Threat, c.id) or Threat(competitor_id=c.id)
        arrow = "↑" if t.history and score > t.score else "↓" if t.history and score < t.score else ""
        push_threat_score(t, score, reason(parts, arrow))
        session.add(t)
        out.append(t)
    session.commit()
    return out

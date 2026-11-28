"""on_change: insight + connection sentence + 3 actions. Person 3 owns this."""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlmodel import select

from .. import schemas
from ..events import emit
from ..models import Action, Change, Competitor, Insight, Signal
from .common import llm_json, money, numbers_ok, our_price, sentence_count
from .threat import recompute_threats


def _utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _days(later: datetime, earlier: datetime) -> int:
    return max(0, round((_utc(later) - _utc(earlier)).total_seconds() / 86400))


# ---------------------------------------------------------------- connection sentence
def _template_connection(name: str, change: Change, sigs: list[Signal]) -> tuple[Optional[str], list[Signal]]:
    """Only claims a link we can SEE in the data: an opening signal before a price cut / new fee."""
    if change.kind not in ("price_down", "fee_added"):
        return None, []
    openings = [s for s in sigs if s.type == "opening" and _utc(s.at) <= _utc(change.detected_at) + timedelta(hours=1)]
    if not openings:
        return None, []
    sig = max(openings, key=lambda s: s.at)
    d = _days(change.detected_at, sig.at)
    opener = (re.search(r"'([^']+)'", sig.headline) or re.search(r"“([^”]+)”", sig.headline))
    opener_name = opener.group(1) if opener else "a new café"
    dist = re.search(r"(\d+\s?m)\b", sig.headline)
    where = f"{dist.group(1).replace(' ', '')} away" if dist else "nearby"
    what = f"its {change.product.lower()}" if (change.kind == "price_down" and change.product) else (
        "prices" if change.kind == "price_down" else "a new fee")
    verb = "cut" if change.kind == "price_down" else "added"
    when = "the same day" if d == 0 else f"{d} day{'s' if d != 1 else ''} after"
    return f"{name} {verb} {what} {when} {opener_name} opened {where}.", [sig]


def _compose(session, change: Change, comp: Optional[Competitor]):
    """One Gemini call -> (insight text, connection, used signals). Every field is validated, else template."""
    name = comp.name if comp else "A competitor"
    since = _utc(change.detected_at) - timedelta(days=14)
    sigs = [s for s in session.exec(select(Signal).where(Signal.competitor_id == change.competitor_id)).all()
            if _utc(s.at) >= since]
    prior = [c for c in session.exec(select(Change).where(Change.competitor_id == change.competitor_id)).all()
             if c.id != change.id and _utc(c.detected_at) >= since]
    ours = our_price(session, change.product)

    text = change.summary or f"{name}: {change.kind.replace('_', ' ')}."
    conn, used = _template_connection(name, change, sigs)

    lines = {f"change:{change.id}": f"THIS CHANGE: {change.summary}"}
    if ours is not None:
        lines["ours"] = f"Our price for {change.product}: {money(ours)}"
    for s in sigs:
        lines[f"signal:{s.id}"] = f"{s.type} signal, {_days(change.detected_at, s.at)} days before this change: {s.headline}"
    for c in prior:
        lines[f"change:{c.id}"] = f"earlier change {_days(change.detected_at, c.detected_at)} days before: {c.summary}"
    facts = "\n".join(f"[{k}] {v}" for k, v in lines.items())

    out = llm_json(
        f"Facts:\n{facts}\n\nWrite (1) a plain-English insight for a small café owner (max 2 short sentences) and "
        "(2) at most ONE sentence linking this change to an earlier signal or change, ONLY if the facts show a real "
        "link; otherwise null. Cite the ids you used. Never invent causes or numbers.",
        system="You are a careful competitive-intelligence analyst. Use only the facts given.",
        schema_hint='{"text": str, "connection": str|null, "used": [str]}')
    if isinstance(out, dict):
        t = out.get("text")
        if isinstance(t, str) and t.strip() and sentence_count(t) <= 2 and numbers_ok(t, facts):
            text = t.strip()
        c, u = out.get("connection"), out.get("used")
        if (isinstance(c, str) and c.strip() and isinstance(u, list) and u and all(x in lines for x in u)
                and sentence_count(c) == 1 and numbers_ok(c, facts)):
            conn = c.strip()
            by_id = {f"signal:{s.id}": s for s in sigs}
            used = [by_id[x] for x in u if x in by_id]
    return text, conn, used


# ---------------------------------------------------------------- 3 actions
def _action_labels(change: Change, ours: Optional[float]) -> list[tuple[str, str]]:
    p = (change.product or "").lower()
    hold = f"Hold at {money(ours)}" if ours else "Hold: keep current prices"
    if change.product and change.after is not None and change.kind in ("price_down", "price_up"):
        promo = round(min(change.after, ours or change.after) - 0.20, 2)
        return [("match", f"Match: {p} {money(change.after)}"),
                ("promo", f"Weekend {p} {money(promo)} Sat–Sun"), ("hold", hold)]
    table = {
        "fee_added": ("Match: add a similar fee", "Promote: no extra fees at Priya's"),
        "fee_removed": ("Match: drop extras too", "Promote: simple honest pricing"),
        "shrinkflation": (f"Match: shrink our {p} too", f"Promote: full-size {p}, same price"),
        "item_added": (f"Match: add {p} to our menu", "Promote: our menu this weekend"),
        "item_removed": ("Match: follow their move", "Promote: our full menu"),
        "policy_changed": ("Match: follow their policy", "Promote: our perks this weekend"),
    }
    m, pr = table.get(change.kind, ("Match: follow their move", "Promote: a weekend special"))
    return [("match", m), ("promo", pr), ("hold", "Hold: keep current prices")]


def on_change(session, change: Change) -> Insight:
    comp = session.get(Competitor, change.competitor_id)
    name = comp.name if comp else "A competitor"
    text, connection, used = _compose(session, change, comp)
    sources = [{"type": "change", "id": change.id, "label": f"{name} {change.kind.replace('_', ' ')}"}]
    sources += [{"type": "signal", "id": s.id, "label": s.headline[:60]} for s in used]

    ins = Insight(change_id=change.id, text=text, connection=connection, sources=sources)
    session.add(ins)
    session.commit()
    session.refresh(ins)

    actions = [Action(insight_id=ins.id, kind=k, label=l) for k, l in _action_labels(change, our_price(session, change.product))]
    for a in actions:
        session.add(a)
    session.commit()
    for a in actions:
        session.refresh(a)

    emit("insight", schemas.insight_out(session, ins))
    emit("action_suggested", [schemas.action_out(a) for a in actions])
    emit_threat_updates(session, always=change.competitor_id)
    return ins


def emit_threat_updates(session, always: Optional[int] = None) -> None:
    """recompute_threats, then emit threat_updated for the competitor involved and anyone whose score moved."""
    for t in recompute_threats(session):
        if t.competitor_id == always or t.score != t.prev_score:
            emit("threat_updated", schemas.threat_out(session, t))

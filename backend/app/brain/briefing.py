"""briefing(): 3-5 spoken-style sentences about the last 24 h, incl. threat changes. Person 3 owns this."""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

from sqlmodel import select

from ..events import emit
from ..models import Action, Change, Competitor, Threat, utcnow
from .common import llm_json, numbers_ok

_SEV = {"high": 0, "medium": 1, "low": 2}


def _utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _spoken(summary: str) -> str:
    s = re.sub(r"\s*\([^)]*\)", "", summary).strip()      # drop "(−17%)": it reads badly aloud
    return s if s.endswith((".", "!", "?")) else s + "."


def _template(session) -> list[str]:
    since = utcnow() - timedelta(hours=24)
    changes = [c for c in session.exec(select(Change)).all() if _utc(c.detected_at) >= since and c.summary]
    changes.sort(key=lambda c: (_SEV.get(c.severity, 3), -_utc(c.detected_at).timestamp()))
    names = {c.id: c.name for c in session.exec(select(Competitor)).all()}
    moved = sorted((t for t in session.exec(select(Threat)).all() if t.score != t.prev_score),
                   key=lambda t: -abs(t.score - t.prev_score))
    threats = sorted(session.exec(select(Threat)).all(), key=lambda t: -t.score)

    out: list[str] = []
    if changes:
        out.append(f"In the last 24 hours, {len(changes)} thing{'s' if len(changes) != 1 else ''} changed.")
        out += [_spoken(c.summary) for c in changes[:2]]
    else:
        out.append("Quiet night: no competitor changed prices in the last 24 hours.")
    for t in moved[:1]:
        out.append(f"{names.get(t.competitor_id, 'A competitor')}'s threat score is now {t.score}, "
                   f"{'up' if t.score > t.prev_score else 'down'} from {t.prev_score}.")
    if threats and (not moved or threats[0].competitor_id != moved[0].competitor_id) and threats[0].score > 0:
        out.append(f"Your biggest threat right now is {names.get(threats[0].competitor_id, 'a competitor')} at {threats[0].score} out of 100.")
    if session.exec(select(Action).where(Action.status == "awaiting_approval")).first():
        out.append("You have a change waiting for your approval.")
    elif changes:
        out.append("Say a response, like run the weekend promo, and I'll draft it for your approval.")
    while len(out) < 3:
        out.append("Nothing else needs your attention.")
    return out[:5]


def briefing(session) -> dict:
    sentences = _template(session)
    facts = " ".join(sentences)
    out = llm_json(f"Facts (the briefing so far):\n{facts}\n\nRewrite as 3 to 5 short spoken-style sentences for a busy café "
                   "owner. Use only these facts and numbers; do not add causes.",
                   system="You write short spoken briefings. Never invent facts or numbers.",
                   schema_hint='{"sentences": [str]}', timeout=3)
    if isinstance(out, dict) and isinstance(out.get("sentences"), list):
        s = [x.strip() for x in out["sentences"] if isinstance(x, str) and x.strip()]
        if 3 <= len(s) <= 5 and numbers_ok(" ".join(s), facts):
            sentences = s
    text = " ".join(sentences)
    emit("speak", {"text": text})
    return {"text": text, "sentences": sentences}

"""Listening -> mentions -> research cards.

>>> PERSON 6 OWNS THIS PACKAGE. <<<  Person 1's stub with CONTRACT §C.8 signatures + minimal behaviour.

Integration notes from Person 1:
- The request session closes when /api/mentions returns. For background research use
  `asyncio.create_task(...)` + `with app.db.session_scope() as s:` inside the task.
- LLM: use app.llm (Gemini) with a regex fallback. Never store transcripts.
- Emit research cards with schemas.research_out(card).
"""
import re

from sqlmodel import select

from .. import schemas, state
from ..events import emit
from ..models import Competitor, Mention, ResearchCard

_NAME = re.compile(r"((?:[A-Z][\w'’&]+\s?){1,3}(?:Caf[eé]|Coffee|Bakery|Roasters|Espresso|Tea))"
                   r"|(?:caf[eé]|coffee shop|bakery)\s+(?:called|named)\s+((?:[A-Z][\w'’&]+\s?){1,3})")


def _extract(text: str) -> list[str]:
    out = []
    for m in _NAME.finditer(text or ""):
        name = (m.group(1) or m.group(2) or "").strip(" .,")
        if name and name not in out:
            out.append(name)
    return out


async def handle_mention(session, text: str, source: str) -> list[str]:
    """Returns NEW entity names. Stub: regex extraction + an honest 'not researched yet' card."""
    tracked = {c.name.lower() for c in session.exec(select(Competitor)).all()}
    seen = {m.entity.lower() for m in session.exec(select(Mention)).all()}
    new = [e for e in _extract(text) if e.lower() not in tracked and e.lower() not in seen]
    for entity in new:
        m = Mention(entity=entity, source=source)
        session.add(m)
        session.commit()
        session.refresh(m)
        emit("mention_detected", {"entity": entity, "source": source})
        card = ResearchCard(mention_id=m.id, name=entity, status="not_found",
                            summary="Research isn't wired up yet (stub). No facts found.")
        session.add(card)
        session.commit()
        session.refresh(card)
        emit("research_ready", schemas.research_out(card))
    return new


def set_listening(on: bool) -> bool:
    state.listening = bool(on)
    emit("listening", {"on": bool(on)})
    return bool(on)

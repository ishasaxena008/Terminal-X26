"""Opt-in listening -> mention extraction -> persisted research cards.

Person 1 owns the shared Gemini wrapper, database session lifecycle, event hub,
models, and serializers. This module owns the listening workflow and deliberately
keeps a truthful ``not_found`` fallback when no verified research is available.
"""

from __future__ import annotations

import asyncio
import re
from datetime import timedelta
from typing import Any

from sqlmodel import select

from .. import llm, schemas, state
from ..db import session_scope
from ..events import emit
from ..models import Competitor, Mention, ResearchCard, utcnow


_BUSINESS_WORDS = r"café|cafe|coffee|bakery|roastery|roasters|espresso|tea"
_CALLED = re.compile(
    rf"(?i:called|named)\s+(?P<name>[A-Z][\w'’&.-]*(?:\s+[A-Z][\w'’&.-]*){{0,4}})\s+(?P<kind>(?i:{_BUSINESS_WORDS}))\b",
)
# "a new bakery called Maple Crumb" (category word BEFORE the name)
_KIND_CALLED = re.compile(
    rf"(?i:{_BUSINESS_WORDS}|coffee\s+shop|shop|spot|place)\s+(?i:called|named)\s+"
    rf"(?P<name>[A-Z][\w'’&.-]*(?:\s+[A-Z][\w'’&.-]*){{0,4}})",
)
_DIRECT = re.compile(
    rf"\b([A-Z][\w'’&.-]*(?:\s+[A-Z][\w'’&.-]*){{0,3}}\s+(?i:{_BUSINESS_WORDS}))\b",
)


def _regex_entities(text: str) -> list[str]:
    candidates: list[str] = []
    for match in _CALLED.finditer(text or ""):
        name = match.group("name").strip()
        kind = match.group("kind").strip()
        # “Pilot Coffee” is commonly the full brand; “Maple Crumb bakery” is
        # normally spoken with bakery as a category, not as part of the name.
        candidates.append(name if kind.casefold() in {"café", "cafe", "bakery"} else f"{name} {kind}")
    if not candidates:
        for match in _KIND_CALLED.finditer(text or ""):
            candidates.append(match.group("name").strip(" .,!?"))
    for match in _DIRECT.finditer(text or ""):
        candidates.append(match.group(1).strip(" .,!?"))

    result: list[str] = []
    seen: set[str] = set()
    for candidate in candidates:
        key = re.sub(r"\s+", " ", candidate).strip().casefold()
        if key and key not in seen:
            seen.add(key)
            result.append(re.sub(r"\s+", " ", candidate).strip())
    return result


# Explicit requests ("look into Pilot Coffee", from the VoiceOS research tool or said aloud) name the business
# directly, so use that name as-is instead of guessing (the guess can miss names like "Balzacs" or keep
# the command word, e.g. "Research Pilot Coffee").
_EXPLICIT = re.compile(
    r"^\s*(?:please\s+)?(?:look\s+into|look\s+up|research|check\s+out|tell\s+me\s+about|find\s+out\s+about)"
    r"\s+(?:the\s+)?(?P<name>.+?)[\s.!?]*$",
    re.IGNORECASE,
)


def _explicit_name(text: str) -> str | None:
    match = _EXPLICIT.match(text or "")
    if not match:
        return None
    name = re.sub(r"\s+", " ", match.group("name")).strip(" .,!?\"'")
    if not name or len(name.split()) > 6 or name.casefold() in {"it", "this", "that", "them", "these", "those", "him", "her"}:
        return None
    return name


async def _extract_entities(text: str) -> list[str]:
    """Use Gemini for strict extraction, then fall back to the demo-safe regex."""
    result = await llm.agenerate_json(
        f"Transcript: {text}",
        system=(
            "Extract only names of cafés, bakeries, coffee shops, roasteries, tea shops, "
            "or food/drink businesses. Ignore people and unrelated words."
        ),
        schema_hint='{"entities":["business name"]}',
        timeout=4,
        max_tokens=300,
    )
    if isinstance(result, dict) and isinstance(result.get("entities"), list):
        entities = [str(value).strip() for value in result["entities"] if str(value).strip()]
        if entities:
            return list(dict.fromkeys(entities))
    return _regex_entities(text)


def _not_found_card(name: str, mention_id: int | None) -> dict[str, Any]:
    return {
        "mention_id": mention_id,
        "name": name,
        "status": "not_found",
        "summary": f"I found a mention of {name}, but no verified public details yet.",
        "distance_m": None,
        "prices": [],
        "news": [],
        "threat_estimate": None,
    }


_RESEARCH_SYSTEM = (
    "You research local competitors for an independent café owner. Use Google Search. "
    "Report only facts you found in search results; never guess prices or addresses. "
    "Reply with ONLY a JSON object, no prose, no code fences."
)


def _area() -> str:
    from ..config import env
    lat, lng = env("OUR_LAT"), env("OUR_LNG")
    return env("OUR_AREA") or (f"near latitude {lat}, longitude {lng}" if lat and lng else "")


async def _research_entity(name: str, mention_id: int | None) -> dict[str, Any]:
    """Google-Search-grounded research via Gemini. Never invents facts: anything not found stays empty,
    and with no key / no results it returns the honest not_found card."""
    area = _area()
    prompt = (
        f'Research the business "{name}"' + (f" {area}" if area else "") + ". "
        'Return JSON: {"found": bool, "summary": "2 short sentences: what it is, where, anything notable", '
        '"address": "street address or empty", '
        '"prices": [{"product": "Latte", "price": 4.5}] (only prices you actually saw, else []), '
        '"news": [{"headline": "...", "source": "site name"}] (recent news or reviews, max 3, else [])}'
    )
    out = await llm.agenerate_grounded(prompt, system=_RESEARCH_SYSTEM, max_tokens=700)
    data = llm._parse_json(out["text"]) if out else None
    if not isinstance(data, dict) or not data.get("found"):
        return _not_found_card(name, mention_id)
    sources = out.get("sources") or []
    news = []
    for i, n in enumerate((data.get("news") or [])[:3]):
        if isinstance(n, dict) and n.get("headline"):
            src = sources[i] if i < len(sources) else {}
            news.append({"headline": str(n["headline"]), "source": str(n.get("source") or src.get("title") or ""),
                         "url": src.get("url")})
    if not news:   # still show where the facts came from
        news = [{"headline": s["title"], "source": s["title"], "url": s["url"]} for s in sources[:3]]
    prices = []
    for pr in data.get("prices") or []:
        try:
            prices.append({"product": str(pr["product"]), "price": round(float(pr["price"]), 2)})
        except (KeyError, TypeError, ValueError):
            continue
    summary = str(data.get("summary") or "").strip()
    if data.get("address"):
        summary = f"{summary} Address: {data['address']}.".strip()
    return {"mention_id": mention_id, "name": name, "status": "ready",
            "summary": summary or f"Found {name} online.", "distance_m": None,
            "prices": prices[:8], "news": news, "threat_estimate": None}


async def _research_and_save(name: str, mention_id: int) -> None:
    """Background task with its own DB session, per Person 1's contract."""
    card_data = await _research_entity(name, mention_id)
    with session_scope() as session:
        card = session.exec(select(ResearchCard).where(ResearchCard.mention_id == mention_id)).first()
        if card is None:
            card = ResearchCard(mention_id=mention_id, name=name)
        card.name = name
        card.status = card_data.get("status", "not_found")
        card.summary = card_data.get("summary", "No verified public details found.")
        card.distance_m = card_data.get("distance_m")
        card.prices = list(card_data.get("prices") or [])
        card.news = list(card_data.get("news") or [])
        card.threat_estimate = card_data.get("threat_estimate")
        session.add(card)
        session.commit()
        session.refresh(card)
        payload = schemas.research_out(card)
    emit("research_ready", payload)


async def handle_mention(session, text: str, source: str) -> list[str]:
    """Persist new entities, emit immediate events, and research in the background."""
    explicit = _explicit_name(text)
    extracted = [explicit] if explicit else await _extract_entities(text)
    cutoff = utcnow() - timedelta(hours=1)
    tracked = {c.name.casefold() for c in session.exec(select(Competitor)).all()}
    recent = {m.entity.casefold() for m in session.exec(select(Mention).where(Mention.first_seen >= cutoff)).all()}
    entities = [entity for entity in extracted if entity.casefold() not in tracked and entity.casefold() not in recent]

    for entity in entities:
        mention = Mention(entity=entity, source=source)
        session.add(mention)
        session.commit()
        session.refresh(mention)
        emit("mention_detected", {"entity": entity, "source": source})
        asyncio.create_task(_research_and_save(entity, mention.id))
    return entities


def set_listening(on: bool) -> bool:
    """Set opt-in listening state; transcript text is never persisted."""
    state.listening = bool(on)
    emit("listening", {"on": state.listening})
    return state.listening


__all__ = ["handle_mention", "set_listening"]

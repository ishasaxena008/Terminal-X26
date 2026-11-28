"""POST /api/query: the dashboard's type-anything box.

What the person types decides what happens:
  - a website           -> track it as a competitor, scan the page now, compare its prices with ours
  - "our latte is $4.50" -> save our own prices (the grid compares everyone against these)
  - "research X" / "look into X" -> background research card (Google-Search-grounded, see listen/)
  - anything else       -> an answer from Gemini, grounded in what we track plus a Google Search

Returns QueryOut: {kind, text, bullets, sources: [{label, url?}], competitor?}.
"""
from __future__ import annotations

import asyncio
import json
import re
from typing import Any, Optional
from urllib.parse import urlparse

from sqlmodel import Session, select

from . import brain, engine, listen, llm, schemas, state
from .business import our_area, our_name
from .events import emit
from .models import Change, Competitor, Item, OurMenuItem, ResearchCard, Threat, utcnow
from .engine.extract import normalize_product

SCAN_TIMEOUT = 45

_URL = re.compile(r"(https?://[^\s,]+|(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:/[^\s,]*)?)", re.I)
_TRACK_WORDS = re.compile(r"\b(track|watch|follow|add|monitor|competitor|their|website|site|menu|is|at|:)\b", re.I)
_OURS = re.compile(r"\b(our|my|we)\b", re.I)
_PRICE = re.compile(r"\$\s?\d|\b\d{1,2}\.\d{2}\b")
_PAIR = re.compile(
    r"([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' \-]{1,40}?)\s*(?:\((\d{1,2})\s*oz\)|(\d{1,2})\s*oz)?\s*"
    r"(?:is|are|at|for|costs?|=|:|-|–)?\s*\$\s?(\d{1,3}(?:\.\d{1,2})?)", re.I)
_FILLER = re.compile(r"^(?:and|our|my|the|a|we|charge|sell|price|prices|of|is|are|for|now|,)\s+", re.I)
_RESEARCH = re.compile(r"^\s*(?:please\s+)?(?:research|look\s+into|look\s+up|find\s+out\s+about|check\s+out)\b", re.I)


def _src(label: str, url: Optional[str] = None) -> dict:
    return {"label": label, "url": url}


# ---------------- intent ----------------
def _find_url(text: str) -> Optional[str]:
    for m in _URL.finditer(text):
        raw = m.group(1).rstrip(".)")
        full = raw if "://" in raw else f"https://{raw}"
        host = urlparse(full).hostname or ""
        if host in ("localhost", "127.0.0.1") or ("." in host and not host.replace(".", "").isdigit()):
            return full
    return None


def _is_our_prices(text: str) -> bool:
    return bool(_OURS.search(text) and _PRICE.search(text))


# ---------------- our prices ----------------
def _parse_our_prices(text: str) -> list[dict]:
    data = llm.generate_json(
        f"Text from a café owner: {text!r}",
        system="Extract the owner's OWN menu prices. Ignore competitors' prices.",
        schema_hint='{"items":[{"product":"Latte","price":4.5,"size_oz":12 or null}]}',
        max_tokens=400,
    )
    items: list[dict] = []
    if isinstance(data, dict) and isinstance(data.get("items"), list):
        for it in data["items"]:
            try:
                items.append({"product": str(it["product"]).strip(), "price": float(it["price"]),
                              "size_oz": float(it["size_oz"]) if it.get("size_oz") else None})
            except (KeyError, TypeError, ValueError):
                continue
    if not items:   # no key / LLM failed: "our latte is $4.50, cappuccino 12oz $4.25"
        for m in _PAIR.finditer(text):
            name = m.group(1).strip()
            while True:
                new = _FILLER.sub("", name).strip()
                if new == name:
                    break
                name = new
            if not name or len(name) > 40:
                continue
            size = m.group(2) or m.group(3)
            items.append({"product": name, "price": float(m.group(4)), "size_oz": float(size) if size else None})
    out = []
    for it in items:
        if 0 < it["price"] < 100 and it["product"]:
            tidy = " ".join(it["product"].split())
            canon = normalize_product(tidy)          # "caffè latte" -> "Latte"; unknown names come back as-is
            out.append({**it, "product": tidy.title() if canon == tidy else canon})
    return out


def _save_our_prices(session: Session, items: list[dict]) -> None:
    now = utcnow()
    for it in items:
        row = session.exec(select(OurMenuItem).where(OurMenuItem.product == it["product"])).first()
        if row is None:
            row = OurMenuItem(product=it["product"], price=it["price"], size_oz=it.get("size_oz"))
        else:
            row.price = it["price"]
            if it.get("size_oz"):
                row.size_oz = it["size_oz"]
        session.add(row)
        session.add(Item(competitor_id=None, product=it["product"], price=it["price"],
                         size_oz=it.get("size_oz"), source="us", observed_at=now))
    session.commit()
    brain.recompute_threats(session, emit_updates=True)


# ---------------- tracking a website ----------------
def _name_for(text: str, url: str) -> str:
    rest = text.replace(url, " ")
    rest = re.sub(r"https?://\S+|\S+\.[a-z]{2,}\S*", " ", rest, flags=re.I)
    rest = " ".join(w for w in _TRACK_WORDS.sub(" ", rest).split() if w.strip(" ,.-:"))
    if rest and len(rest) <= 40:
        return rest.strip(" ,.-:")
    host = (urlparse(url).hostname or url).removeprefix("www.")
    base = host.split(".")[0] if host not in ("localhost", "127.0.0.1") else (urlparse(url).path.strip("/") or host)
    return re.sub(r"[-_]+", " ", base).title()


def _compare_lines(session: Session, comp: Competitor) -> tuple[list[str], list[dict]]:
    ours = {m.product: m for m in session.exec(select(OurMenuItem)).all()}
    theirs = schemas.current_prices(session).get(comp.id, {})
    lines, matched = [], []
    for product, d in theirs.items():
        o = ours.get(product)
        if not o:
            continue
        diff = (d["price"] - o.price) / o.price * 100
        word = "cheaper than" if diff < -0.5 else "pricier than" if diff > 0.5 else "the same as"
        pct = f" ({abs(diff):.0f}%)" if word != "the same as" else ""
        matched.append({"product": product, "theirs": d["price"], "ours": o.price, "diff": diff})
        lines.append(f"{product}: ${d['price']:.2f}, {word} your ${o.price:.2f}{pct}")
    return lines, matched


async def _track(session: Session, text: str, url: str) -> dict:
    existing = session.exec(select(Competitor).where(Competitor.url == url)).first()
    comp = existing
    if comp is None:
        name = _name_for(text, url)
        slug = base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "competitor"
        n = 2
        while schemas.competitor_by_slug(session, slug):
            slug, n = f"{base}-{n}", n + 1
        comp = Competitor(name=name, slug=slug, kind="web", url=url, status="checking")
        session.add(comp)
        session.commit()
        session.refresh(comp)
        emit("state_reset", {})

    try:
        await asyncio.wait_for(engine.check_competitor(session, comp), timeout=SCAN_TIMEOUT)
    except asyncio.TimeoutError:
        return {"kind": "error", "text": f"{url} took too long to load. Try a direct link to their menu page.",
                "bullets": [], "sources": [_src(url, url)]}

    session.refresh(comp)
    prices = schemas.current_prices(session).get(comp.id, {})
    if not prices:
        if existing is None:   # don't leave an empty column behind
            session.delete(comp)
            session.commit()
            emit("state_reset", {})
        return {"kind": "error",
                "text": f"I couldn't find any prices on {url}. Paste the link to their menu page instead.",
                "bullets": [], "sources": [_src(url, url)]}

    brain.recompute_threats(session, emit_updates=True)
    emit("state_reset", {})
    lines, matched = _compare_lines(session, comp)
    found = ", ".join(f"{p} ${d['price']:.2f}" for p, d in list(prices.items())[:6])
    head = (f"Now tracking {comp.name}. I found {len(prices)} price{'s' if len(prices) != 1 else ''} on their page"
            f"{': ' + found if found else ''}.")
    if not matched:
        tail = ("None of their items match yours yet. Tell me your prices, e.g. “our latte is $4.75”."
                if session.exec(select(OurMenuItem)).first() else
                "Tell me your own prices, e.g. “our latte is $4.75”, and I'll compare them.")
        return {"kind": "tracked", "text": f"{head} {tail}", "bullets": [], "competitor": comp.slug,
                "sources": [_src(comp.name, url)]}
    cheaper = [m for m in matched if m["diff"] < -0.5]
    summary = (f"They undercut you on {len(cheaper)} of {len(matched)} matching items."
               if cheaper else f"You're at or below their price on all {len(matched)} matching items.")
    return {"kind": "tracked", "text": f"{head} {summary}", "bullets": lines[:6], "competitor": comp.slug,
            "sources": [_src(comp.name, url)]}


# ---------------- answering ----------------
def _context(session: Session) -> str:
    comps = session.exec(select(Competitor)).all()
    prices = schemas.current_prices(session)
    threats = {t.competitor_id: t for t in session.exec(select(Threat)).all()}
    ours = session.exec(select(OurMenuItem)).all()
    changes = session.exec(select(Change).order_by(Change.detected_at.desc()).limit(12)).all()
    research = session.exec(select(ResearchCard).order_by(ResearchCard.created_at.desc()).limit(5)).all()
    name = {c.id: c.name for c in comps}
    data: dict[str, Any] = {
        "our_business": our_name(),
        "our_location": our_area(),
        "our_prices": [{"product": m.product, "price": m.price, "size_oz": m.size_oz} for m in ours],
        "competitors": [{
            "name": c.name, "website": c.url,
            "distance_m": c.distance_m,
            "threat_score": threats[c.id].score if c.id in threats else None,
            "threat_reason": threats[c.id].reason if c.id in threats else None,
            "prices": {p: d["price"] for p, d in prices.get(c.id, {}).items()},
        } for c in comps],
        "recent_changes": [{"competitor": name.get(ch.competitor_id), "summary": ch.summary,
                            "when": schemas.iso(ch.detected_at)} for ch in changes],
        "research_notes": [{"name": r.name, "summary": r.summary} for r in research if r.status == "ready"],
    }
    if state.hover:
        data["user_is_pointing_at"] = state.hover.get("label") or state.hover.get("element_id")
    return json.dumps(data, default=str)


_SYSTEM = (
    "You are SignalGrid, a sharp competitive analyst for {name}, an independent local business. "
    "The owner typed a question or note. Answer like a trusted advisor: specific, plain words, no hype, "
    "no filler, no emojis, no markdown headings. Use the TRACKED DATA first and say when a number comes from it. "
    "Use Google Search for anything outside it (competitors, news, local events, typical prices). "
    "Never invent prices or facts; if you don't know, say what would answer it (e.g. 'paste their menu link'). "
    "Never give stock or investment advice. "
    "Format: 1-3 short sentences. Then, only if useful, up to 3 concrete next steps, each on its own line "
    "starting with '- '."
)
_INVEST = re.compile(r"\b(buy|sell|short|hold)\b.*\b(stock|shares?)\b|\binvest(ing|ment)?\b", re.I)


def _split(text: str) -> tuple[str, list[str]]:
    body, bullets = [], []
    for line in text.splitlines():
        s = line.strip()
        if not s:
            continue
        if re.match(r"^[-*•]\s+|^\d+[.)]\s+", s):
            bullets.append(re.sub(r"^[-*•]\s+|^\d+[.)]\s+", "", s).replace("**", ""))
        else:
            body.append(s.replace("**", ""))
    return " ".join(body), bullets[:4]


async def _answer(session: Session, text: str) -> dict:
    if _INVEST.search(text):
        return {"kind": "answer", "text": "I don't give investment advice. I can tell you what a competitor's "
                "moves might mean for your prices.", "bullets": [], "sources": []}
    prompt = f"TRACKED DATA (JSON):\n{_context(session)}\n\nOWNER: {text}"
    out = await llm.agenerate_grounded(prompt, system=_SYSTEM.format(name=our_name()), max_tokens=700)
    if out:
        body, bullets = _split(out["text"])
        return {"kind": "answer", "text": body or out["text"], "bullets": bullets,
                "sources": [_src(s["title"], s["url"]) for s in out["sources"]]}
    # no key / Gemini down: price comparisons answer most questions; otherwise the brain's data-only answer
    if re.search(r"undercut|cheap|expensive|pric|compare|cost|charg|compet|who", text, re.I):
        summary, lines = _data_summary(session)
        if lines:
            return {"kind": "answer", "text": summary, "bullets": lines, "sources": [], "offline": True}
    res = await asyncio.to_thread(brain.ask, session, text, state.hover, state.prev_hover)
    srcs = [_src(s.get("label") or s.get("type", "source")) for s in (res or {}).get("sources", [])]
    answer = (res or {}).get("answer") or ""
    bullets: list[str] = []
    if not answer or answer.startswith("I don't have data"):
        answer, bullets = _data_summary(session)
        srcs = []
    return {"kind": "answer", "text": answer, "bullets": bullets, "sources": srcs, "offline": True}


def _data_summary(session: Session) -> tuple[str, list[str]]:
    """No-AI fallback: where each tracked competitor is cheaper or pricier than us."""
    comps = session.exec(select(Competitor)).all()
    if not comps or not session.exec(select(OurMenuItem)).first():
        return ("Gemini isn't available, so I can only answer from your tracked data, and there isn't enough yet. "
                "Tell me your prices and paste a competitor's website to start."), []
    gaps = []
    for c in comps:
        _, matched = _compare_lines(session, c)
        gaps += [(m["diff"], c.name, m) for m in matched]
    if not gaps:
        return "None of your competitors' items match yours yet, so there's nothing to compare.", []
    gaps.sort(key=lambda g: g[0])
    under = [g for g in gaps if g[0] < -0.5]
    lines = [f"{name} sells {m['product'].lower()} at ${m['theirs']:.2f} vs your ${m['ours']:.2f} "
             f"({'%+.0f' % diff}%)" for diff, name, m in gaps[:4]]
    head = (f"{len(under)} of {len(gaps)} matching prices undercut you; the biggest gap is {under[0][1]}'s "
            f"{under[0][2]['product'].lower()}." if under else
            f"You're at or below every competitor on all {len(gaps)} matching items.")
    return f"{head} (Gemini is unavailable, so this is from tracked prices only.)", lines


async def run(session: Session, text: str) -> dict:
    text = (text or "").strip()
    if not text:
        return {"kind": "error", "text": "Type a question, a competitor's website, or your prices.", "bullets": [], "sources": []}
    url = _find_url(text)
    if url and not _is_our_prices(text):
        out = await _track(session, text, url)
    elif _is_our_prices(text) and not url:
        items = await asyncio.to_thread(_parse_our_prices, text)
        if not items:
            out = {"kind": "error", "text": "I couldn't read prices from that. Try “our latte is $4.75, cappuccino $4.50”.",
                   "bullets": [], "sources": []}
        else:
            await asyncio.to_thread(_save_our_prices, session, items)
            emit("state_reset", {})
            names = ", ".join(f"{i['product']} ${i['price']:.2f}" for i in items)
            n_comp = len(session.exec(select(Competitor)).all())
            nxt = ("The grid now compares them with every competitor." if n_comp else
                   "Next, paste a competitor's website and I'll compare.")
            out = {"kind": "menu", "text": f"Saved your prices: {names}. {nxt}", "bullets": [], "sources": []}
    elif _RESEARCH.match(text):
        entities = await listen.handle_mention(session, text, "typed")
        who = ", ".join(entities) if entities else None
        out = await _answer(session, text)
        if who:
            out["kind"], out["research"] = "research", entities
    else:
        out = await _answer(session, text)
    out.setdefault("bullets", [])
    out.setdefault("sources", [])
    out["question"] = text
    out["at"] = schemas.iso(utcnow())
    return out

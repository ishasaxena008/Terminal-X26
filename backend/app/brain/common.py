"""Shared helpers for the brain. Person 3 owns this package.

LLM rules (Gemini via app.llm, never Anthropic): every LLM answer is checked against the facts we gave it
(`numbers_ok`, valid source ids, sentence limits). Anything that fails the check is dropped and the template
text is used instead, so the brain NEVER shows an invented number or cause, and works with no API key at all.
"""
from __future__ import annotations

import logging
import re
from typing import Any, Optional

from sqlmodel import select

from ..models import Competitor, OurMenuItem

log = logging.getLogger("signalgrid.brain")

# canonical product -> words that identify it in speech/text (singular; plurals handled)
PRODUCT_WORDS = [
    ("Matcha Latte", ["matcha"]),
    ("Cappuccino", ["cappuccino", "capp"]),
    ("Cold Brew", ["cold brew", "coldbrew"]),
    ("Drip Coffee", ["drip", "filter coffee", "brewed coffee", "house coffee"]),
    ("Blueberry Muffin", ["muffin"]),
    ("Croissant", ["croissant"]),
    ("Breakfast Sandwich", ["sandwich"]),
    ("Latte", ["latte"]),
]


def money(x) -> str:
    return f"${float(x):.2f}"


def our_price(session, product: Optional[str]) -> Optional[float]:
    if not product:
        return None
    m = session.exec(select(OurMenuItem).where(OurMenuItem.product == product)).first()
    return m.price if m else None


def find_product(text: str) -> Optional[str]:
    t = (text or "").lower()
    for canon, words in PRODUCT_WORDS:
        if any(w in t for w in words):
            return canon
    return None


def _aliases(c: Competitor) -> set[str]:
    name = re.sub(r"[’']s\b", "", c.name.lower())
    short = re.sub(r"\b(caf[eé]|bakery|coffee|roasters?)\b", "", name).strip()
    al = {name, c.slug.replace("-", " "), short}
    first = name.split()[0] if name.split() else ""
    if len(first) >= 3 and first not in {"the", "new", "old", "big", "our"}:
        al.add(first)
    return {a.strip() for a in al if len(a.strip()) >= 3}


def find_competitor(session, text: str) -> Optional[Competitor]:
    """Longest alias wins, so 'bean there' beats a stray 'bean'."""
    t = (text or "").lower().replace("’", "'")
    best, best_len = None, 0
    for c in session.exec(select(Competitor)).all():
        for a in _aliases(c):
            if re.search(rf"\b{re.escape(a)}\b", t) and len(a) > best_len:
                best, best_len = c, len(a)
    return best


# ---------------------------------------------------------------- LLM guard rails
def _nums(s: str) -> set[float]:
    return {round(float(n), 2) for n in re.findall(r"\d+(?:\.\d+)?", (s or "").replace(",", ""))}


def numbers_ok(text: str, facts: str) -> bool:
    """Every number in `text` must also appear in `facts` (blocks invented figures)."""
    return _nums(text) <= _nums(facts)


def sentence_count(text: str) -> int:
    return len([s for s in re.split(r"(?<=[.!?])\s+", (text or "").strip()) if s])


def llm_json(prompt: str, system: str, schema_hint: str, timeout: float | None = None) -> Optional[Any]:
    """Gemini JSON call; None on no key / timeout / bad JSON. Never raises."""
    try:
        from .. import llm
        if not llm.available():
            return None
        return llm.generate_json(prompt, system=system, schema_hint=schema_hint, timeout=timeout)
    except Exception as e:  # noqa: BLE001
        log.warning("llm_json failed: %s", e)
        return None

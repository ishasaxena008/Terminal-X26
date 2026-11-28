"""select_action / approve / deny. Person 3 owns this. NOTHING changes without approve()."""
from __future__ import annotations

import difflib
import re
from typing import Optional

from sqlmodel import select

from .. import schemas
from ..events import emit
from ..models import Action, Change, Insight, Item, OurMenuItem
from .common import find_product, llm_json, money, numbers_ok
from .insights import emit_threat_updates

_KIND_RE = [
    ("promo", re.compile(r"promo|weekend|deal|discount|special|sale|promote|advertis|campaign", re.I)),
    ("match", re.compile(r"\bmatch|same price|beat|follow|undercut|copy", re.I)),
    ("hold", re.compile(r"\bhold|nothing|keep|wait|ignore|stay|leave it|don'?t|no change", re.I)),
]
_PRICE_RE = re.compile(r"\$(\d+(?:\.\d+)?)")


def _intent_kind(text: str) -> Optional[str]:
    for kind, rx in _KIND_RE:
        if rx.search(text):
            return kind
    return None


def _pick(session, option_text: str) -> Optional[Action]:
    """Best open action for what the user said, across the last few insights (not just the newest one)."""
    cands = session.exec(select(Action).where(Action.status.in_(["suggested", "awaiting_approval"]))
                         .order_by(Action.id.desc()).limit(40)).all()
    if not cands:
        return None
    t = option_text.lower()
    kind, prod = _intent_kind(t), find_product(t)
    toks = {w for w in re.findall(r"[a-z]+", t) if len(w) > 3}
    best, best_score = None, -1.0
    for a in cands:
        label = a.label.lower()
        priced = a.kind in ("match", "promo") and bool(_PRICE_RE.search(a.label))
        score = (5.0 if kind and a.kind == kind else 0.0) + (3.0 if priced else 0.0)
        score += 4.0 if prod and prod.lower() in label else 0.0
        score += sum(1 for w in toks if w in label)
        score += difflib.SequenceMatcher(None, t, label).ratio()
        score += a.id / 1_000_000          # newest wins ties
        if score > best_score:
            best, best_score = a, score
    return best


# ---------------------------------------------------------------- drafts
def _polish(product: str, price: float, kind: str):
    """Gemini wording for the post/email; rejected unless it contains the right price and no other numbers."""
    facts = f"Business: Priya's Café. Product: {product}. Price: {money(price)}. Kind: {kind}."
    out = llm_json(f"{facts}\nWrite a short social post (max 200 chars) and a short customer email (max 350 chars).",
                   system="You write friendly local-business marketing. Use only the facts given; add no other numbers or claims.",
                   schema_hint='{"promo_post": str, "email": str}')
    if not isinstance(out, dict):
        return None
    post, email = out.get("promo_post"), out.get("email")
    ok = all(isinstance(x, str) and money(price) in x and numbers_ok(x, facts) for x in (post, email))
    return (post.strip(), email.strip()) if ok and len(post) <= 280 and len(email) <= 500 else None


def _draft(session, a: Action, ch: Optional[Change]) -> dict:
    product = ch.product if ch else None
    draft: dict = {"product": product}
    if a.kind in ("match", "promo") and product:
        m = _PRICE_RE.search(a.label)
        price = float(m.group(1)) if m else (ch.after if ch else None)
        if price is not None:
            draft["new_price"] = price
            p = product.lower()
            if a.kind == "promo":
                post = f"This weekend only: {p}s {money(price)} at Priya's Café ☕"
                email = f"Hi neighbours, {p}s are {money(price)} this Saturday and Sunday. See you soon! - Priya"
            else:
                post = f"New lower price: {p} now {money(price)} at Priya's Café"
                email = f"Good news: our {p} is now {money(price)}. - Priya"
            polished = _polish(product, price, a.kind)
            draft["promo_post"], draft["email"] = polished or (post, email)
            return draft
    if a.kind == "promo":
        draft["promo_post"] = "No hidden extras at Priya's Café: what you see is what you pay ☕"
        draft["email"] = "Hi neighbours, a reminder that our prices are simple and honest. See you soon! - Priya"
        draft["note"] = "Promotion only: no menu price changes."
    else:
        draft["note"] = "No price change. Keep monitoring."
    return draft


def select_action(session, action_id: int | None = None, option_text: str | None = None) -> Optional[Action]:
    a = session.get(Action, action_id) if action_id else None
    if a is None and option_text:
        a = _pick(session, option_text)
    if a is None:
        return None
    ins = session.get(Insight, a.insight_id)
    ch = session.get(Change, ins.change_id) if ins else None
    for other in session.exec(select(Action).where(Action.status == "awaiting_approval")).all():
        if other.id != a.id:
            other.status = "suggested"
            session.add(other)
    a.status = "awaiting_approval"
    a.draft = _draft(session, a, ch)
    session.add(a)
    session.commit()
    session.refresh(a)
    emit("awaiting_approval", schemas.action_out(a))
    return a


# ---------------------------------------------------------------- approve / deny
def _pending(session, action_id: int | None) -> Optional[Action]:
    if action_id:
        return session.get(Action, action_id)
    return session.exec(select(Action).where(Action.status == "awaiting_approval").order_by(Action.id.desc())).first()


def approve(session, action_id: int | None = None) -> Optional[Action]:
    a = _pending(session, action_id)
    if a is None or a.status != "awaiting_approval":
        return None
    d = a.draft or {}
    if d.get("product") and d.get("new_price") is not None:
        m = session.exec(select(OurMenuItem).where(OurMenuItem.product == d["product"])).first()
        if m:
            m.price = float(d["new_price"])
            session.add(m)
            session.add(Item(competitor_id=None, product=m.product, price=m.price, size_oz=m.size_oz, source="us"))
    a.status = "approved"
    session.add(a)
    session.commit()
    session.refresh(a)
    emit("approved", schemas.action_out(a))
    emit("prices_updated", schemas.build_grid(session))
    emit_threat_updates(session)            # our price moved, so the price gaps moved
    return a


def deny(session, action_id: int | None = None) -> Optional[Action]:
    a = _pending(session, action_id)
    if a is None or a.status == "approved":
        return None
    a.status = "dismissed"
    session.add(a)
    session.commit()
    session.refresh(a)
    return a

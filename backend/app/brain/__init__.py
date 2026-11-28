"""Insights, actions + approval, ask-the-analyst, UI commands, threat score, briefing.

>>> PERSON 3 OWNS THIS PACKAGE. <<<  Person 1's stub: CONTRACT §C.8 signatures with TEMPLATE-ONLY behaviour
(no LLM). It's a usable fallback tier, so feel free to keep these as your `_template_*` functions and add the
Gemini path on top via `app.llm` (we use Gemini, not Anthropic).

Integration notes from Person 1:
- Build event payloads with app.schemas (insight_out, action_out, threat_out, build_grid).
- Use models.push_threat_score() when updating a Threat so the sparkline history is kept.
- Routes call these with the request session; they do NOT emit for you.
"""
import difflib
import re
from datetime import timedelta
from typing import Optional

from sqlmodel import select

from .. import schemas
from ..events import emit
from ..models import (Action, Change, Competitor, Insight, Item, OurMenuItem, Signal, Threat, push_threat_score,
                      utcnow)


def _money(x) -> str:
    return f"${x:.2f}"


def _our_price(session, product) -> Optional[float]:
    m = session.exec(select(OurMenuItem).where(OurMenuItem.product == product)).first()
    return m.price if m else None


# ---------------------------------------------------------------- insights + actions
def on_change(session, change: Change) -> Insight:
    comp = session.get(Competitor, change.competitor_id)
    name = comp.name if comp else "A competitor"
    ours = _our_price(session, change.product) if change.product else None

    text = change.summary or f"{name}: {change.kind.replace('_', ' ')}."
    sources = [{"type": "change", "id": change.id, "label": f"{name} {change.kind.replace('_', ' ')}"}]

    # connection: an opening/news signal for this competitor in the 14 days before the change
    connection = None
    since = change.detected_at - timedelta(days=14)
    sig = session.exec(select(Signal).where(Signal.competitor_id == change.competitor_id)
                       .where(Signal.at >= since).where(Signal.type == "opening")
                       .order_by(Signal.at.desc())).first()
    if sig and change.kind in ("price_down", "fee_added"):
        days = max(1, round((change.detected_at - sig.at).total_seconds() / 86400))
        what = f"its {change.product.lower()}" if change.product else "prices"
        m = re.search(r"'([^']+)'", sig.headline)
        connection = f"{name} cut {what} {days} days after {m.group(1) if m else 'a new café'} opened nearby."
        sources.append({"type": "signal", "id": sig.id, "label": sig.headline[:60]})

    ins = Insight(change_id=change.id, text=text, connection=connection, sources=sources)
    session.add(ins)
    session.commit()
    session.refresh(ins)

    actions = []
    if change.product and change.after is not None:
        promo_price = round(min(change.after, ours or change.after) - 0.20, 2)
        actions = [
            Action(insight_id=ins.id, kind="match", label=f"Match: {change.product.lower()} {_money(change.after)}"),
            Action(insight_id=ins.id, kind="promo",
                   label=f"Weekend {change.product.lower()} {_money(promo_price)} Sat–Sun"),
            Action(insight_id=ins.id, kind="hold",
                   label=f"Hold at {_money(ours)}" if ours else "Hold: keep current prices"),
        ]
    else:
        actions = [Action(insight_id=ins.id, kind="hold", label="Hold: keep current prices")]
    for a in actions:
        session.add(a)
    session.commit()
    for a in actions:
        session.refresh(a)

    emit("insight", schemas.insight_out(session, ins))
    emit("action_suggested", [schemas.action_out(a) for a in actions])
    for t in recompute_threats(session):
        if t.competitor_id == change.competitor_id:
            emit("threat_updated", schemas.threat_out(session, t))
    return ins


def _latest_actions(session) -> list[Action]:
    ins = session.exec(select(Insight).join(Action, Action.insight_id == Insight.id)
                       .order_by(Insight.created_at.desc(), Insight.id.desc())).first()
    if not ins:
        return []
    return session.exec(select(Action).where(Action.insight_id == ins.id)).all()


def select_action(session, action_id: int | None = None, option_text: str | None = None) -> Optional[Action]:
    a = session.get(Action, action_id) if action_id else None
    if a is None and option_text:
        acts = _latest_actions(session)
        t = option_text.lower()
        kind = ("promo" if re.search(r"promo|weekend|deal|discount", t) else
                "match" if re.search(r"match|same price|beat", t) else
                "hold" if re.search(r"hold|nothing|keep|wait|ignore", t) else None)
        a = next((x for x in acts if x.kind == kind), None)
        if a is None and acts:
            labels = [x.label.lower() for x in acts]
            best = difflib.get_close_matches(t, labels, n=1, cutoff=0.0)
            a = acts[labels.index(best[0])] if best else None
    if a is None:
        return None
    ins = session.get(Insight, a.insight_id)
    ch = session.get(Change, ins.change_id) if ins else None
    product = ch.product if ch else None
    draft: dict = {"product": product}
    if a.kind in ("match", "promo") and product:
        m = re.search(r"\$(\d+(?:\.\d+)?)", a.label)
        new_price = float(m.group(1)) if m else (ch.after if ch else None)
        draft["new_price"] = new_price
        if a.kind == "promo":
            draft["promo_post"] = f"This weekend only: {product.lower()}s {_money(new_price)} at Priya's Café ☕"
            draft["email"] = (f"Hi neighbours, {product.lower()}s are {_money(new_price)} this Saturday and Sunday. "
                              "See you soon! - Priya")
        else:
            draft["promo_post"] = f"New lower price: {product.lower()} now {_money(new_price)} at Priya's Café"
            draft["email"] = f"Good news: our {product.lower()} is now {_money(new_price)}. - Priya"
    else:
        draft["note"] = "No price change. Keep monitoring."
    for other in session.exec(select(Action).where(Action.status == "awaiting_approval")).all():
        if other.id != a.id:
            other.status = "suggested"
            session.add(other)
    a.status = "awaiting_approval"
    a.draft = draft
    session.add(a)
    session.commit()
    session.refresh(a)
    emit("awaiting_approval", schemas.action_out(a))
    return a


def _pending(session, action_id) -> Optional[Action]:
    if action_id:
        return session.get(Action, action_id)
    return session.exec(select(Action).where(Action.status == "awaiting_approval")
                        .order_by(Action.id.desc())).first()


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
    return a


def deny(session, action_id: int | None = None) -> Optional[Action]:
    a = _pending(session, action_id)
    if a is None:
        return None
    a.status = "dismissed"
    session.add(a)
    session.commit()
    session.refresh(a)
    return a


# ---------------------------------------------------------------- ask
def ask(session, question: str, hover: dict | None = None, prev_hover: dict | None = None) -> dict:
    q = (question or "").lower()
    anchor = (hover or {}).get("element_id")
    if re.search(r"\b(stock|share price|invest|buy shares|sell shares|portfolio)\b", q):
        out = {"answer": "I don't give investment advice.", "sources": [], "anchor": anchor}
        emit("answer", out)
        return out
    answer, sources = "I don't have data on that.", []
    slug = (hover or {}).get("competitor")
    product = (hover or {}).get("product")
    comp = schemas.competitor_by_slug(session, slug) if slug else None
    if comp:
        qy = select(Change).where(Change.competitor_id == comp.id).order_by(Change.detected_at.desc())
        if product:
            qy = qy.where(Change.product == product)
        ch = session.exec(qy).first()
        if ch:
            answer = ch.summary
            sources.append({"type": "change", "id": ch.id, "label": ch.summary[:60]})
            ins = session.exec(select(Insight).where(Insight.change_id == ch.id)).first()
            if ins and ins.connection:
                answer += " " + ins.connection
                sources += [s for s in ins.sources if s.get("type") == "signal"]
        else:
            answer = f"I haven't seen {comp.name} change {product.lower() if product else 'prices'} recently."
    out = {"answer": answer, "sources": sources, "anchor": anchor}
    emit("answer", out)
    return out


# ---------------------------------------------------------------- voice UI
_SLUGS = {"daily grind": "daily-grind", "bean there": "bean-there", "joe": "joes-bakery", "starbucks": "starbucks"}


def parse_ui_command(text: str) -> dict:
    t = (text or "").lower().strip()
    slug = next((s for k, s in _SLUGS.items() if k in t), None)
    name = next((k.title() for k in _SLUGS if k in t), None)
    days = 30 if re.search(r"month|30 days", t) else 7 if "week" in t else 90 if "quarter" in t else None
    if re.search(r"\b(go )?back\b|undo", t):
        out = {"action": "back", "params": {}, "toast": "Back"}
    elif re.search(r"full ?screen", t):
        out = {"action": "fullscreen", "params": {"target": "timeline"}, "toast": "Full screen"}
    elif re.search(r"compare", t):
        out = {"action": "compare", "params": {}, "toast": "Comparing"}
    elif slug and (days or re.search(r"show|zoom|over", t)):
        out = {"action": "zoom", "params": {"competitor": slug, "days": days or 30},
               "toast": f"Showing {name} · last {days or 30} days"}
    elif slug:
        out = {"action": "filter", "params": {"competitor": slug}, "toast": f"Showing {name}"}
    else:
        out = {"action": "highlight", "params": {}, "toast": f"Didn't catch that: {text}"}
    emit("ui_action", out)
    return out


# ---------------------------------------------------------------- threat
def recompute_threats(session) -> list[Threat]:
    now = utcnow()
    ours = {m.product: m.price for m in session.exec(select(OurMenuItem)).all()}
    prices = schemas.current_prices(session)
    out = []
    for c in session.exec(select(Competitor)).all():
        parts: list[tuple[float, str]] = []
        gaps = [(ours[p] - d["price"]) / ours[p] for p, d in prices.get(c.id, {}).items() if p in ours and ours[p]]
        gap = sum(gaps) / len(gaps) if gaps else 0.0
        parts.append((max(0.0, min(gap, 0.20)) * 200, f"prices {round(gap * 100)}% below you"))
        drops = session.exec(select(Change).where(Change.competitor_id == c.id).where(Change.kind == "price_down")
                             .where(Change.detected_at >= now - timedelta(days=14))).all()
        parts.append((min(20, 10 * len(drops)), "cut prices this week" if drops else ""))
        dist = c.distance_m
        parts.append((20 if dist is not None and dist < 300 else 10 if dist is not None and dist < 1000 else 0,
                      f"{dist}m away" if dist else ""))
        opening = session.exec(select(Signal).where(Signal.competitor_id == c.id).where(Signal.type == "opening")
                               .where(Signal.at >= now - timedelta(days=14))).first()
        parts.append((10 if opening else 0, "new café opened nearby" if opening else ""))
        score = int(round(sum(p for p, _ in parts)))
        top = [label for pts, label in sorted(parts, key=lambda x: -x[0]) if pts > 0 and label][:2]
        t = session.get(Threat, c.id) or Threat(competitor_id=c.id)
        arrow = "↑" if t.history and score > t.score else "↓" if t.history and score < t.score else ""
        push_threat_score(t, score, f"Threat {arrow}: {', '.join(top)}".replace("Threat : ", "Threat: ")
                          if top else "Low threat")
        session.add(t)
        out.append(t)
    session.commit()
    return out


# ---------------------------------------------------------------- briefing
def briefing(session) -> dict:
    since = utcnow() - timedelta(hours=24)
    changes = session.exec(select(Change).where(Change.detected_at >= since).order_by(Change.detected_at)).all()
    sentences = [c.summary for c in changes[:3] if c.summary]
    for t in session.exec(select(Threat)).all():
        if t.score != t.prev_score:
            c = session.get(Competitor, t.competitor_id)
            sentences.append(f"{c.name}'s threat score went from {t.prev_score} to {t.score}.")
    if not sentences:
        sentences = ["Quiet day: no competitor changed prices in the last 24 hours."]
    sentences = sentences[:5]
    text = " ".join(sentences)
    emit("speak", {"text": text})
    return {"text": text, "sentences": sentences}

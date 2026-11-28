"""ask(): answer ONLY from tracked data, anchored to what the user is pointing at. Person 3 owns this.

Flow: resolve target(s) (hover / previous hover / names in the question) -> collect FACTS (each one sentence + a source)
-> Gemini phrases an answer from those facts (validated) or the template joins the first two facts.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlmodel import select

from .. import schemas
from ..events import emit
from ..models import Change, Competitor, Insight, Item, ResearchCard, Signal, Threat
from .common import find_competitor, find_product, llm_json, money, numbers_ok, our_price, sentence_count

INVEST = re.compile(r"\b(stocks?|share price|shares of|buy shares|sell shares|invest\w*|portfolio|sbux|ticker|dividends?|earnings)\b", re.I)
PRONOUN = re.compile(r"\b(this|that|these|those|here|it|them|they|he|she)\b", re.I)
COMPARE = re.compile(r"\bcompare|\bvs\.?\b|versus|difference between", re.I)
Fact = tuple[str, dict]          # (one sentence, {"type","id","label"})


def _src(type_: str, id_, label: str) -> dict:
    return {"type": type_, "id": id_, "label": label[:60]}


def _utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# ---------------------------------------------------------------- facts
def _price_fact(session, comp: Competitor, product: str) -> Optional[Fact]:
    cur = schemas.current_prices(session).get(comp.id, {}).get(product)
    if not cur:
        return None
    o = our_price(session, product)
    s = f"{comp.name}'s {product.lower()} is {money(cur['price'])}"
    if o:
        gap = (cur["price"] - o) / o * 100
        s += f" vs your {money(o)} ({abs(round(gap))}% {'below' if gap < 0 else 'above'} yours)" if round(gap) else f" vs your {money(o)} (level with yours)"
    return s + ".", _src("competitor", comp.id, f"{comp.name} {product}")


def _change_facts(session, comp: Competitor, product: Optional[str]) -> list[Fact]:
    q = select(Change).where(Change.competitor_id == comp.id).order_by(Change.detected_at.desc())
    if product:
        q = q.where(Change.product == product)
    ch = session.exec(q).first()
    if not ch:
        return []
    facts: list[Fact] = [(ch.summary, _src("change", ch.id, ch.summary))]
    ins = session.exec(select(Insight).where(Insight.change_id == ch.id)).first()
    if ins and ins.connection:
        sig = next((s for s in (ins.sources or []) if s.get("type") == "signal"), None)
        facts.append((ins.connection, sig or _src("insight", ins.id, ins.connection)))
    return facts


def _threat_fact(session, comp: Competitor) -> Optional[Fact]:
    t = session.get(Threat, comp.id)
    if not t:
        return None
    return (f"{comp.name}'s threat score is {t.score} out of 100 (it was {t.prev_score}). {t.reason}.".replace("..", "."),
            _src("competitor", comp.id, f"{comp.name} threat {t.score}"))


def _signal_facts(session, comp: Competitor, limit: int = 2) -> list[Fact]:
    sigs = session.exec(select(Signal).where(Signal.competitor_id == comp.id).order_by(Signal.at.desc())).all()[:limit]
    return [(f"{s.headline}{' (demo data)' if s.demo else ''}.".replace("..", "."), _src("signal", s.id, s.headline)) for s in sigs]


def _price_on(session, comp: Competitor, product: str, date: str) -> Optional[Fact]:
    try:
        end = datetime.fromisoformat(date[:10]).replace(tzinfo=timezone.utc) + timedelta(days=1)
    except ValueError:
        return None
    it = next((i for i in session.exec(select(Item).where(Item.competitor_id == comp.id).where(Item.product == product)
                                       .order_by(Item.observed_at.desc())).all() if _utc(i.observed_at) <= end), None)
    return (f"On {date[:10]}, {comp.name}'s {product.lower()} was {money(it.price)}.", _src("competitor", comp.id, f"{comp.name} {product}")) if it else None


def _resolve_hover(session, h: dict) -> dict:
    """element ids follow CONTRACT §: cell:<slug>:<product> point:<slug>:<product>:<date> marker:signal:<id>
    threat:<slug> alert:<insight_id> research:<id>. Explicit hover fields win over parsing the id."""
    eid, parts = h.get("element_id") or "", (h.get("element_id") or "").split(":")
    kind = h.get("kind") or {"cell": "price_cell", "point": "chart_point", "marker": "news_marker", "threat": "competitor_card",
                             "alert": "alert", "research": "research_card"}.get(parts[0], "")
    slug = h.get("competitor") or (parts[1] if parts[0] in ("cell", "point", "threat") and len(parts) > 1 else None)
    product = h.get("product") or (parts[2] if parts[0] in ("cell", "point") and len(parts) > 2 else None)
    date = h.get("date") or (parts[3] if parts[0] == "point" and len(parts) > 3 else None)
    comp = schemas.competitor_by_slug(session, slug) if slug and slug != schemas.US_SLUG else None
    if comp is None and slug and slug != schemas.US_SLUG:
        comp = find_competitor(session, slug)
    return dict(kind=kind, comp=comp, us=(slug == schemas.US_SLUG), product=find_product(product or "") or product,
                date=date, id=parts[-1] if parts and parts[-1].isdigit() else None, label=h.get("label") or "")


def _hover_facts(session, h: dict, q: str) -> list[Fact]:
    r = _resolve_hover(session, h)
    comp, product, kind = r["comp"], r["product"], r["kind"]
    if kind == "news_marker":
        sig = session.get(Signal, int(r["id"])) if r["id"] else None
        if sig is None and comp:
            return _signal_facts(session, comp, 1)
        return [(f"{sig.headline}{' (demo data)' if sig.demo else ''}.".replace("..", "."), _src("signal", sig.id, sig.headline))] if sig else []
    if kind == "alert":
        ins = session.get(Insight, int(r["id"])) if r["id"] else None
        if not ins:
            return []
        out: list[Fact] = [(ins.text, _src("insight", ins.id, ins.text))]
        if ins.connection:
            out.append((ins.connection, _src("insight", ins.id, ins.connection)))
        return out
    if kind == "research_card":
        rc = session.get(ResearchCard, int(r["id"])) if r["id"] else None
        if not rc:
            return []
        news = (rc.news or [{}])[0].get("headline")
        return [(rc.summary, _src("research", rc.id, rc.name))] + ([(f"Recent news: {news}.", _src("research", rc.id, rc.name))] if news else [])
    if r["us"] and product:
        o = our_price(session, product)
        return [(f"Your {product.lower()} is {money(o)}.", _src("competitor", 0, f"Your {product}"))] if o else []
    if comp is None:
        return []
    price = _price_fact(session, comp, product) if product else None
    changes = _change_facts(session, comp, product)
    threat = _threat_fact(session, comp)
    if kind == "competitor_card" or not product:
        return [f for f in [threat] + changes + _signal_facts(session, comp, 1) if f]
    if kind == "chart_point" and r["date"]:
        return [f for f in [_price_on(session, comp, product, r["date"])] + changes + [price] if f]
    return [f for f in changes + [price, threat] if f]


def _named_facts(session, comp: Optional[Competitor], product: Optional[str]) -> list[Fact]:
    if comp:
        price = _price_fact(session, comp, product) if product else None
        return [f for f in _change_facts(session, comp, product) + [price, _threat_fact(session, comp)] if f]
    if product:                                   # "who is cheapest on lattes?"
        rows = []
        for c in session.exec(select(Competitor)).all():
            cur = schemas.current_prices(session).get(c.id, {}).get(product)
            if cur:
                rows.append((cur["price"], c))
        if not rows:
            return []
        low, c = min(rows, key=lambda x: x[0])
        o = our_price(session, product)
        out = [(f"{c.name} has the cheapest {product.lower()} at {money(low)}.", _src("competitor", c.id, f"{c.name} {product}"))]
        if o:
            out.append((f"Yours is {money(o)}.", _src("competitor", 0, f"Your {product}")))
        return out
    return []


def _order(facts: list[Fact], q: str) -> list[Fact]:
    def rank(f: Fact) -> int:
        t, typ = f[0].lower(), f[1]["type"]
        if re.search(r"worry|threat|danger|risk|should i", q):
            return 0 if "threat score" in t else 1
        if re.search(r"why|cause|reason|because|happen|drop|cut|rais", q):
            return 0 if typ == "change" else 1 if typ == "signal" or " after " in t else 2
        if re.search(r"cheap|price|cost|compare|expensive|vs", q):
            return 0 if " is $" in t or "was $" in t else 1
        return 0
    return sorted(facts, key=rank)


def _dedupe(facts: list[Fact]) -> list[Fact]:
    seen, out = set(), []
    for f in facts:
        if f[0] not in seen:
            seen.add(f[0])
            out.append(f)
    return out


def _compose(question: str, facts: list[Fact]) -> tuple[str, list[dict]]:
    top = facts[:2]
    answer, used = " ".join(f[0] for f in top), [f[1] for f in top]
    ids = {f"f{i + 1}": f for i, f in enumerate(facts[:6])}
    block = "\n".join(f"[{k}] {v[0]}" for k, v in ids.items())
    out = llm_json(f"Facts:\n{block}\n\nQuestion: {question}\nAnswer in at most 2 short sentences using ONLY these facts.",
                   system="You are a competitive-intelligence analyst for a small café. If the facts do not answer the "
                          "question, say \"I don't have data on that.\" Never invent causes or numbers.",
                   schema_hint='{"answer": str, "used": [str]}', timeout=2.5)
    if isinstance(out, dict):
        a, u = out.get("answer"), out.get("used")
        if (isinstance(a, str) and a.strip() and sentence_count(a) <= 2 and isinstance(u, list) and u
                and all(x in ids for x in u) and numbers_ok(a, block + " " + question)):
            return a.strip(), [ids[x][1] for x in u]
    return answer, used


def ask(session, question: str, hover: dict | None = None, prev_hover: dict | None = None) -> dict:
    q = (question or "").lower()
    anchor = (hover or {}).get("element_id")
    out = {"answer": "I don't have data on that.", "sources": [], "anchor": anchor}
    if INVEST.search(q):
        out["answer"] = "I don't give investment advice."
        emit("answer", out)
        return out

    named_comp, named_prod = find_competitor(session, q), find_product(q)
    facts: list[Fact] = []
    both: list[dict] = []
    if COMPARE.search(q) and hover and prev_hover:                      # "compare these"
        a, b = _resolve_hover(session, hover), _resolve_hover(session, prev_hover)
        pa = _price_fact(session, a["comp"], a["product"]) if a["comp"] and a["product"] else None
        pb = _price_fact(session, b["comp"], b["product"]) if b["comp"] and b["product"] else None
        if pa and pb and a["product"] == b["product"] and a["comp"].id != b["comp"].id:
            ca = schemas.current_prices(session)[a["comp"].id][a["product"]]["price"]
            cb = schemas.current_prices(session)[b["comp"].id][b["product"]]["price"]
            lo, hi = (a["comp"], b["comp"]) if ca <= cb else (b["comp"], a["comp"])
            facts.append((f"{lo.name} is {money(abs(ca - cb))} cheaper than {hi.name} on {a['product'].lower()}.", pa[1]))
            both = [pa[1], pb[1]]
        else:
            facts += [f for f in (pa, pb) if f] or _hover_facts(session, hover, q) + _hover_facts(session, prev_hover, q)
    elif hover and (PRONOUN.search(q) or not named_comp):
        facts = _hover_facts(session, hover, q)
    if not facts:
        facts = _named_facts(session, named_comp, named_prod)

    facts = _dedupe(_order(facts, q))
    if facts:
        out["answer"], sources = _compose(question, facts)
        sources = sources + both                     # a comparison cites both things being compared
        seen, out["sources"] = set(), []
        for s in sources:
            k = (s["type"], s["id"])
            if k not in seen:
                seen.add(k)
                out["sources"].append(s)
    emit("answer", out)
    return out

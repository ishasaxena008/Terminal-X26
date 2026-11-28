"""Request bodies + serializers that produce the exact CONTRACT §C.6 shapes. Owner: Person 1.

Persons 2/3/6: when you emit an event, build the payload with these so the frontend gets contract shapes:
    emit("change_detected", schemas.change_out(session, change))
    emit("insight", schemas.insight_out(session, insight))
    emit("action_suggested", [schemas.action_out(a) for a in actions])
    emit("awaiting_approval", schemas.action_out(action))
    emit("threat_updated", schemas.threat_out(session, threat))
    emit("prices_updated", schemas.build_grid(session))
    emit("research_ready", schemas.research_out(card))
    emit("signal", schemas.signal_out(session, signal))
"""
from datetime import datetime, timedelta, timezone
from typing import Any, Literal, Optional

from pydantic import BaseModel
from sqlmodel import Session, select

from . import state
from .business import our_name
from .models import (Action, ContactRequest, Change, Competitor, Insight, Item, OurMenuItem, ResearchCard, Signal, Snapshot,
                     Threat, utcnow)

US_SLUG = "us"



# ---------------- request bodies ----------------
class CompetitorIn(BaseModel):
    name: str
    url: Optional[str] = None
    phone: Optional[str] = None


class SelectIn(BaseModel):
    action_id: Optional[int] = None
    option_text: Optional[str] = None


class ActionIdIn(BaseModel):
    action_id: Optional[int] = None


class HoverContext(BaseModel):
    element_id: str
    kind: Literal["price_cell", "chart_point", "competitor_card", "news_marker", "alert", "research_card"] | str
    competitor: Optional[str] = None
    product: Optional[str] = None
    date: Optional[str] = None
    value: Optional[Any] = None
    label: str = ""


class AskIn(BaseModel):
    question: str


class SetupIn(BaseModel):
    website: Optional[str] = None
    name: Optional[str] = None
    address: Optional[str] = None


class EmailAccountIn(BaseModel):
    email: str
    password: str                       # app password (SMTP) or API key (Brevo); never returned
    provider: Literal["smtp", "brevo"] = "smtp"
    display_name: Optional[str] = None
    smtp_host: Optional[str] = None
    smtp_port: Optional[int] = None
    smtp_user: Optional[str] = None


class ContactSendIn(BaseModel):
    to: str
    subject: str
    body: str


class QueryIn(BaseModel):
    text: str


class UiIn(BaseModel):
    command: str


class MentionIn(BaseModel):
    text: str
    source: str = "debug"


class ListenIn(BaseModel):
    on: bool


class EmitIn(BaseModel):
    type: str
    payload: Any = None


# ---------------- helpers ----------------
def iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt.isoformat() + "Z"


def _comps(session: Session) -> dict[int, Competitor]:
    return {c.id: c for c in session.exec(select(Competitor)).all()}


def competitor_by_slug(session: Session, slug: str) -> Optional[Competitor]:
    return session.exec(select(Competitor).where(Competitor.slug == slug)).first()


def competitor_out(c: Competitor) -> dict:
    return dict(id=c.id, name=c.name, slug=c.slug, kind=c.kind, url=c.url, phone=c.phone,
                distance_m=c.distance_m, last_checked_at=iso(c.last_checked_at), status=c.status)


def change_out(session: Session, ch: Change, comps: Optional[dict] = None) -> dict:
    c = (comps or {}).get(ch.competitor_id) or session.get(Competitor, ch.competitor_id)
    return dict(id=ch.id, competitor_slug=c.slug if c else None, competitor_name=c.name if c else None,
                detected_at=iso(ch.detected_at), kind=ch.kind, product=ch.product, before=ch.before,
                after=ch.after, pct=ch.pct, severity=ch.severity, summary=ch.summary)


def signal_out(session: Session, s: Signal, comps: Optional[dict] = None) -> dict:
    c = None
    if s.competitor_id:
        c = (comps or {}).get(s.competitor_id) or session.get(Competitor, s.competitor_id)
    return dict(id=s.id, competitor_slug=c.slug if c else None, competitor_name=c.name if c else None,
                type=s.type, headline=s.headline, url=s.url, source=s.source, at=iso(s.at), demo=s.demo)


def action_out(a: Action) -> dict:
    return dict(id=a.id, insight_id=a.insight_id, kind=a.kind, label=a.label, status=a.status, draft=a.draft)


def insight_out(session: Session, ins: Insight, comps: Optional[dict] = None) -> dict:
    ch = session.get(Change, ins.change_id)
    actions = session.exec(select(Action).where(Action.insight_id == ins.id).order_by(Action.id)).all()
    return dict(id=ins.id, change=change_out(session, ch, comps) if ch else None, text=ins.text,
                connection=ins.connection, sources=ins.sources or [], actions=[action_out(a) for a in actions],
                created_at=iso(ins.created_at))


def threat_out(session: Session, t: Threat, comps: Optional[dict] = None) -> dict:
    c = (comps or {}).get(t.competitor_id) or session.get(Competitor, t.competitor_id)
    spark = list(t.history or []) or [t.prev_score, t.score]
    return dict(slug=c.slug if c else None, name=c.name if c else None, score=t.score, prev_score=t.prev_score,
                reason=t.reason, sparkline=spark, updated_at=iso(t.updated_at))


def research_out(r: ResearchCard) -> dict:
    return dict(id=r.id, mention_id=r.mention_id, name=r.name, status=r.status, summary=r.summary,
                distance_m=r.distance_m, prices=r.prices or [], news=r.news or [],
                threat_estimate=r.threat_estimate, created_at=iso(r.created_at))


# ---------------- prices ----------------
def _source_for(c: Competitor) -> str:
    return {"phone": "phone", "seeded": "seed"}.get(c.kind, "web")


def current_prices(session: Session) -> dict[int, dict[str, dict]]:
    """{competitor_id: {product: {price, size_oz, source, at}}}.
    Latest Snapshot.items win if newer than the latest Item rows, so the grid is right even if the engine
    only writes snapshots."""
    comps = _comps(session)
    out: dict[int, dict[str, dict]] = {cid: {} for cid in comps}
    for it in session.exec(select(Item).where(Item.competitor_id != None).order_by(Item.observed_at)).all():  # noqa: E711
        out.setdefault(it.competitor_id, {})[it.product] = dict(
            price=it.price, size_oz=it.size_oz, source=it.source, at=it.observed_at)
    for cid, c in comps.items():
        snap = session.exec(select(Snapshot).where(Snapshot.competitor_id == cid)
                            .order_by(Snapshot.fetched_at.desc())).first()
        if not snap or not snap.items:
            continue
        for raw in snap.items:
            p = raw.get("product")
            if not p or raw.get("price") is None:
                continue
            cur = out[cid].get(p)
            if cur is None or snap.fetched_at >= cur["at"]:
                out[cid][p] = dict(price=float(raw["price"]), size_oz=raw.get("size_oz"),
                                   source=_source_for(c), at=snap.fetched_at)
    return out


_STAPLES = ("latte", "cappuccino", "americano", "espresso", "flat white", "drip", "coffee", "cold brew", "mocha",
            "macchiato", "cortado", "tea", "chai", "matcha", "croissant", "muffin", "cookie", "scone", "bagel")


def build_grid(session: Session, product: Optional[str] = None) -> dict:
    comps = sorted(_comps(session).values(), key=lambda c: (c.distance_m or 99999, c.id))
    ours = {m.product: m for m in session.exec(select(OurMenuItem).order_by(OurMenuItem.id)).all()}
    prices = current_prices(session)
    # rows: our items first, then what most competitors sell, then café staples, then the rest
    carried: dict[str, int] = {}
    for d in prices.values():
        for p in d:
            carried[p] = carried.get(p, 0) + 1
    def _rank(p: str) -> tuple:
        low = p.lower()
        staple = next((i for i, w in enumerate(_STAPLES) if w in low), len(_STAPLES))
        return (-carried[p], staple, low)
    products = [p for p in ours] + sorted(set(carried) - set(ours), key=_rank)
    if product:
        products = [p for p in products if p.lower() == product.lower()]

    since = utcnow() - timedelta(days=7)
    recent_changes = session.exec(select(Change).where(Change.detected_at >= since)
                                  .where(Change.kind.in_(["price_down", "price_up", "shrinkflation"]))
                                  .order_by(Change.detected_at)).all()
    changed = {(ch.competitor_id, ch.product): ch for ch in recent_changes}

    cells = []
    for p in products:
        row = []
        o = ours.get(p)
        if o:
            row.append(dict(product=p, slug=US_SLUG, price=o.price, size_oz=o.size_oz, source="us",
                            changed_at=None, prev_price=None))
        for c in comps:
            d = prices.get(c.id, {}).get(p)
            if not d:
                continue
            ch = changed.get((c.id, p))
            row.append(dict(product=p, slug=c.slug, price=d["price"], size_oz=d["size_oz"], source=d["source"],
                            changed_at=iso(ch.detected_at) if ch else None, prev_price=ch.before if ch else None))
        if not row:
            continue
        lo = min(r["price"] for r in row)
        for r in row:
            r["price_per_oz"] = round(r["price"] / r["size_oz"], 3) if r["size_oz"] else None
            r["delta_pct"] = (0.0 if r["slug"] == US_SLUG or not o
                              else round((r["price"] - o.price) / o.price * 100, 2))
            r["cheapest"] = r["price"] == lo
            cells.append(r)
    columns = [dict(slug=US_SLUG, name=our_name(), is_us=True)] + [dict(slug=c.slug, name=c.name, is_us=False) for c in comps]
    return dict(products=products, columns=columns, cells=cells)


def history(session: Session, competitor: Optional[str], product: Optional[str], days: int = 30) -> list[dict]:
    since = utcnow() - timedelta(days=days)
    comps = _comps(session)
    slug_of = {cid: c.slug for cid, c in comps.items()}
    q = select(Item).where(Item.observed_at >= since).order_by(Item.observed_at)
    if product:
        q = q.where(Item.product == product)
    if competitor and competitor != US_SLUG:
        c = competitor_by_slug(session, competitor)
        if not c:
            return []
        q = q.where(Item.competitor_id == c.id)
    elif competitor == US_SLUG:
        q = q.where(Item.competitor_id == None)  # noqa: E711
    series: dict[tuple, list] = {}
    for it in session.exec(q).all():
        slug = US_SLUG if it.competitor_id is None else slug_of.get(it.competitor_id)
        if slug:
            series.setdefault((slug, it.product), []).append(dict(at=iso(it.observed_at), price=it.price))
    # make sure every line ends at the CURRENT price (snapshots / our menu may be newer than Item rows)
    now = iso(utcnow())
    for cid, d in current_prices(session).items():
        slug = slug_of.get(cid)
        if competitor and slug != competitor:
            continue
        for p, info in d.items():
            if product and p != product:
                continue
            pts = series.setdefault((slug, p), [])
            if not pts or pts[-1]["price"] != info["price"]:
                pts.append(dict(at=iso(info["at"]) if info["at"] >= since else now, price=info["price"]))
    if competitor in (None, US_SLUG):
        for m in session.exec(select(OurMenuItem)).all():
            if product and m.product != product:
                continue
            pts = series.setdefault((US_SLUG, m.product), [])
            if not pts or pts[-1]["price"] != m.price:
                pts.append(dict(at=now, price=m.price))
    return [dict(competitor=s, product=p, points=pts) for (s, p), pts in series.items()]


# ---------------- whole dashboard ----------------
def _email_from() -> Optional[str]:
    from . import mailer
    return mailer.sender()


def _email_provider() -> Optional[str]:
    from . import mailer
    return mailer.provider()


def contact_out(session: Session, r: "ContactRequest") -> dict:
    c = session.get(Competitor, r.competitor_id)
    return dict(id=r.id, competitor_slug=c.slug if c else None, competitor_name=c.name if c else None,
                to=r.to_email, subject=r.subject, body=r.body, status=r.status, error=r.error,
                sent_at=iso(r.sent_at))


def _business_out(session: Session) -> Optional[dict]:
    from .models import Business
    b = session.exec(select(Business)).first()
    return None if b is None else dict(name=b.name, website=b.website, address=b.address, lat=b.lat, lng=b.lng,
                                       category=b.category, radius_m=b.radius_m)


def state_out(session: Session) -> dict:
    comps = _comps(session)
    threats = sorted(session.exec(select(Threat)).all(), key=lambda t: -t.score)
    insights = session.exec(select(Insight).order_by(Insight.created_at.desc()).limit(20)).all()
    signals = session.exec(select(Signal).order_by(Signal.at.desc()).limit(50)).all()
    research = session.exec(select(ResearchCard).order_by(ResearchCard.created_at.desc()).limit(20)).all()
    checked = [c.last_checked_at for c in comps.values() if c.last_checked_at]
    return dict(
        our_menu=[dict(id=m.id, product=m.product, price=m.price, size_oz=m.size_oz)
                  for m in session.exec(select(OurMenuItem).order_by(OurMenuItem.id)).all()],
        competitors=[competitor_out(c) for c in comps.values()],
        grid=build_grid(session),
        threats=[threat_out(session, t, comps) for t in threats],
        insights=[insight_out(session, i, comps) for i in insights],
        signals=[signal_out(session, s, comps) for s in signals],
        research=[research_out(r) for r in research],
        listening=state.listening,
        business=_business_out(session),
        contacts=[contact_out(session, r) for r in session.exec(select(ContactRequest).order_by(ContactRequest.id)).all()],
        email_provider=_email_provider(),
        email_from=_email_from(),
        setup=state.setup,
        last_scan_at=iso(max(checked)) if checked else None,
    )

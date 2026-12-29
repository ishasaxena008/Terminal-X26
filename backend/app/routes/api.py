"""REST API (CONTRACT §C.6). Thin wrappers over engine / brain / listen. Owner: Person 1.

Rule: modules emit their own events (brain emits insight/answer/ui_action..., listen emits mention_detected...).
Routes only emit `voice_command` (for X-Source: voiceos) and `state_reset`.
"""
import asyncio
import json
import re

from typing import Optional

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlmodel import Session, select

from .. import brain, engine, events, listen, schemas, seed, state
from ..config import SEED_DEMO, API_TOKEN, DEMO_SITE_URL
from ..db import get_session, wipe_db
from ..events import emit
from ..models import Change, Competitor, Insight, ResearchCard, Signal, Threat, utcnow

# --------------- dependencies ---------------
TOOL_BY_PATH = {
    "/api/ask": "ask", "/api/ui": "show", "/api/mentions": "research", "/api/listen": "listen",
    "/api/briefing": "briefing", "/api/actions/select": "respond", "/api/approve": "approve",
    "/api/deny": "deny", "/api/competitors": "watch",
}


async def voice_source(request: Request) -> None:
    """Every request with `X-Source: voiceos` emits voice_command {tool, text, at} for the dashboard toast."""
    if request.headers.get("x-source", "").lower() != "voiceos":
        return
    tool = request.headers.get("x-tool") or TOOL_BY_PATH.get(request.url.path) or request.url.path.removeprefix("/api/")
    text = ""
    if request.method in ("POST", "PUT", "PATCH"):
        try:
            data = json.loads((await request.body()) or b"{}")
            if isinstance(data, dict):
                if "on" in data:
                    text = "on" if data["on"] else "off"
                for k in ("question", "command", "option_text", "text", "name", "url"):
                    if data.get(k):
                        text = str(data[k])
                        break
        except Exception:
            pass
    emit("voice_command", {"tool": tool, "text": text, "at": schemas.iso(utcnow())})


def require_token(authorization: Optional[str] = Header(None)) -> None:
    if API_TOKEN and authorization != f"Bearer {API_TOKEN}":
        raise HTTPException(401, "missing or bad Authorization: Bearer <API_TOKEN>")


router = APIRouter(dependencies=[Depends(voice_source)])
auth = [Depends(require_token)]


def _slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "competitor"


# --------------- read ---------------
@router.get("/health")
def health():
    return {"ok": True}


@router.get("/state")
def get_state(session: Session = Depends(get_session)):
    return schemas.state_out(session)


@router.get("/competitors")
def list_competitors(session: Session = Depends(get_session)):
    return [schemas.competitor_out(c) for c in session.exec(select(Competitor).order_by(Competitor.id)).all()]


@router.get("/prices")
def prices(product: Optional[str] = None, session: Session = Depends(get_session)):
    return schemas.build_grid(session, product)


@router.get("/history")
def get_history(competitor: Optional[str] = None, product: Optional[str] = None, days: int = 30,
                session: Session = Depends(get_session)):
    return schemas.history(session, competitor, product, days)


@router.get("/changes")
def changes(limit: int = 100, session: Session = Depends(get_session)):
    rows = session.exec(select(Change).order_by(Change.detected_at.desc()).limit(limit)).all()
    return [schemas.change_out(session, c) for c in rows]


@router.get("/signals")
def signals(limit: int = 100, session: Session = Depends(get_session)):
    rows = session.exec(select(Signal).order_by(Signal.at.desc()).limit(limit)).all()
    return [schemas.signal_out(session, s) for s in rows]


@router.get("/threats")
def threats(session: Session = Depends(get_session)):
    rows = sorted(session.exec(select(Threat)).all(), key=lambda t: -t.score)
    return [schemas.threat_out(session, t) for t in rows]


@router.get("/threats/{slug}/breakdown")
def threat_breakdown(slug: str, session: Session = Depends(get_session)):
    """Why a competitor has its threat score: the same numbers brain.recompute_threats uses, plus evidence."""
    from ..brain.compat import normalize_product, parse_float
    from ..brain.threats import compute_threat_breakdown
    from ..models import Item, OurMenuItem

    comp = schemas.competitor_by_slug(session, slug)
    if not comp:
        raise HTTPException(404, f"unknown competitor {slug}")
    our_prices = {}
    for m in session.exec(select(OurMenuItem)).all():
        p, v = normalize_product(m.product), parse_float(m.price)
        if p and v is not None:
            our_prices[p] = v
    items = session.exec(select(Item)).all()
    changes = session.exec(select(Change)).all()
    signals = session.exec(select(Signal)).all()
    b = compute_threat_breakdown(comp, our_prices, items, changes, signals)

    mine = sorted((c for c in changes if c.competitor_id == comp.id), key=lambda c: c.detected_at, reverse=True)
    drops = [c for c in mine if c.kind == "price_down"][:2]
    opening = next((s for s in sorted(signals, key=lambda s: s.at, reverse=True)
                    if s.competitor_id == comp.id and s.type == "opening"), None)
    shared = len({normalize_product(i.product) for i in items if i.competitor_id == comp.id} & set(our_prices))
    threat = session.get(Threat, comp.id)
    return {
        "slug": comp.slug, "name": comp.name, "distance_m": comp.distance_m,
        "score": threat.score if threat else b["score"], "prev_score": threat.prev_score if threat else b["score"],
        "factors": [
            {"key": "distance", "label": "Distance", "points": b["distance_pts"], "max": 20,
             "evidence": f"{comp.distance_m} m from you" if comp.distance_m is not None else "Distance unknown"},
            {"key": "drops", "label": "Price cuts, last 14 days", "points": b["drops_pts"], "max": 20,
             "evidence": "; ".join(c.summary for c in drops) or "No price cuts in the last 14 days"},
            {"key": "opening", "label": "New café nearby", "points": b["opening_pts"], "max": 10,
             "evidence": opening.headline if (opening and b["opening_pts"]) else "No new openings nearby",
             "demo": bool(opening and opening.demo and b["opening_pts"])},
            {"key": "gap", "label": "Price gap vs you", "points": b["price_gap_pts"], "max": 40,
             "evidence": (f"Across {shared} shared items they average {abs(b['avg_gap_pct']):g}% "
                          f"{'below' if b['avg_gap_pct'] >= 0 else 'above'} you") if shared else "No shared items to compare yet"},
            {"key": "reviews", "label": "Review trend", "points": b["review_pts"], "max": 10,
             "evidence": "Reviews trending up" if b["review_pts"] > 0 else "Reviews trending down" if b["review_pts"] < 0 else "No review data tracked yet"},
        ],
    }


@router.get("/insights")
def insights(limit: int = 50, session: Session = Depends(get_session)):
    rows = session.exec(select(Insight).order_by(Insight.created_at.desc()).limit(limit)).all()
    return [schemas.insight_out(session, i) for i in rows]


@router.get("/research")
def research(session: Session = Depends(get_session)):
    rows = session.exec(select(ResearchCard).order_by(ResearchCard.created_at.desc())).all()
    return [schemas.research_out(r) for r in rows]


@router.get("/briefing")
def get_briefing(session: Session = Depends(get_session)):
    out = brain.briefing(session) or {}
    sentences = out.get("sentences") or [s for s in re.split(r"(?<=[.!?])\s+", out.get("text", "")) if s]
    return {"text": out.get("text") or " ".join(sentences), "sentences": sentences}


# --------------- write ---------------
@router.post("/competitors", dependencies=auth)
def add_competitor(body: schemas.CompetitorIn, session: Session = Depends(get_session)):
    slug = base = _slugify(body.name)
    n = 2
    while schemas.competitor_by_slug(session, slug):
        slug, n = f"{base}-{n}", n + 1
    c = Competitor(name=body.name, slug=slug, url=body.url, phone=body.phone,
                   kind="web" if body.url else ("phone" if body.phone else "seeded"))
    session.add(c)
    session.commit()
    session.refresh(c)
    return schemas.competitor_out(c)


@router.post("/scan/{slug}", dependencies=auth)
async def scan(slug: str, session: Session = Depends(get_session)):
    c = schemas.competitor_by_slug(session, slug)
    if not c:
        raise HTTPException(404, f"unknown competitor {slug}")
    try:
        found = await asyncio.wait_for(engine.check_competitor(session, c), timeout=20)
    except asyncio.TimeoutError:
        emit("error", {"where": f"scan:{slug}", "message": "scan timed out after 20s"})
        raise HTTPException(504, "scan timed out")
    return {"changes": [schemas.change_out(session, ch) for ch in (found or [])]}


@router.post("/actions/select", dependencies=auth)
def select_action(body: schemas.SelectIn, session: Session = Depends(get_session)):
    a = brain.select_action(session, body.action_id, body.option_text)
    if a is None:
        raise HTTPException(404, "no matching action")
    return schemas.action_out(a)


@router.post("/approve", dependencies=auth)
def approve(body: Optional[schemas.ActionIdIn] = None, session: Session = Depends(get_session)):
    a = brain.approve(session, body.action_id if body else None)
    if a is None:
        raise HTTPException(404, "nothing awaiting approval")
    return schemas.action_out(a)


@router.post("/deny", dependencies=auth)
def deny(body: Optional[schemas.ActionIdIn] = None, session: Session = Depends(get_session)):
    a = brain.deny(session, body.action_id if body else None)
    if a is None:
        raise HTTPException(404, "nothing awaiting approval")
    return schemas.action_out(a)


@router.post("/context", dependencies=auth)
def context(body: schemas.HoverContext):
    state.push_hover(body.model_dump())
    return {"ok": True}


@router.post("/ask", dependencies=auth)
def ask(body: schemas.AskIn, session: Session = Depends(get_session)):
    out = brain.ask(session, body.question, state.hover, state.prev_hover) or {}
    out.setdefault("answer", "I don't have data on that.")
    out.setdefault("sources", [])
    out.setdefault("anchor", (state.hover or {}).get("element_id"))
    return out


@router.post("/setup", dependencies=auth)
async def setup(body: schemas.SetupIn):
    """Set up from the owner's website (and/or name + address): find nearby competitors. Runs in the
    background; progress arrives as `setup_progress` events, then `state_reset`. See app/discover.py."""
    from .. import discover
    if state.setup.get("running"):
        raise HTTPException(409, "setup is already running")
    if not (body.website or body.address or body.name):
        raise HTTPException(422, "give a website, or a business name and address")
    state.setup = {"running": True, "steps": [], "error": None}
    discover.start(body.website, body.name, body.address)
    return {"ok": True}


@router.post("/setup/cancel", dependencies=auth)
def setup_cancel():
    from .. import discover
    return {"stopped": discover.cancel()}


@router.post("/contacts/{cid}/send", dependencies=auth)
async def contact_send(cid: int, body: schemas.ContactSendIn, session: Session = Depends(get_session)):
    """Send the price-request email the owner reviewed. Never called automatically."""
    from .. import contact
    from ..models import ContactRequest
    req = session.get(ContactRequest, cid)
    if not req:
        raise HTTPException(404, "no such email")
    if not body.to or "@" not in body.to:
        raise HTTPException(422, "add their email address first")
    req = await contact.send(session, req, body.to, body.subject, body.body)
    emit_contacts(session)
    if req.status == "failed":
        raise HTTPException(502, req.error or "sending failed")
    return schemas.contact_out(session, req)


@router.post("/contacts/{cid}/reply", dependencies=auth)
def contact_reply(cid: int, body: schemas.QueryIn, session: Session = Depends(get_session)):
    """The owner pastes the competitor's reply; prices in it go into the grid."""
    from .. import contact
    from ..models import ContactRequest
    req = session.get(ContactRequest, cid)
    if not req:
        raise HTTPException(404, "no such email")
    items = contact.record_reply(session, req, body.text)
    if not items:
        raise HTTPException(422, "I couldn't find prices in that. Try lines like “latte $4.50”.")
    events.emit("state_reset", {})
    return {"items": items}


@router.get("/email-account")
def email_account_get():
    """Which account price-request emails are sent from. Never includes the password."""
    from .. import mailer
    return mailer_out(mailer.account())


@router.post("/email-account", dependencies=auth)
async def email_account_save(body: schemas.EmailAccountIn, session: Session = Depends(get_session)):
    """Save the owner's email login after checking it works (no email is sent)."""
    from .. import mailer
    from ..models import EmailAccount
    email = body.email.strip()
    if "@" not in email:
        raise HTTPException(422, "That doesn't look like an email address.")
    if body.provider == "brevo":
        acct = mailer.Account("brevo", email, body.display_name, secret=body.password.strip())
    else:
        host, port = body.smtp_host, body.smtp_port
        if not host:
            guess = mailer.guess_smtp(email)
            if not guess:
                raise HTTPException(422, "I don't know the mail server for that address. Add the SMTP server and port.")
            host, port = guess
        acct = mailer.Account("smtp", email, body.display_name, host.strip(), int(port or 587),
                              (body.smtp_user or email).strip(), body.password.replace(" ", "") if "gmail" in host else body.password)
    try:
        await mailer.verify(acct)
    except Exception as e:
        raise HTTPException(400, str(e))
    from ..models import utcnow
    session.execute(EmailAccount.__table__.delete())  # one account
    session.add(EmailAccount(provider=acct.provider, email=acct.email, display_name=acct.name,
                             smtp_host=acct.host, smtp_port=acct.port, smtp_user=acct.user, secret=acct.secret,
                             verified_at=utcnow()))
    session.commit()
    events.emit("state_reset", {})
    return mailer_out(mailer.account())


@router.post("/email-account/test", dependencies=auth)
async def email_account_test():
    """Send a test email to the owner's own address."""
    from .. import business, mailer
    a = mailer.account()
    if not a:
        raise HTTPException(400, "No email account set up yet.")
    try:
        await mailer.send(a.email, "Watchdog test email",
                          "This is a test from Watchdog. Price requests to competitors will be sent from this "
                          "address, and their replies will come back here.", from_name=business.our_name())
    except Exception as e:
        raise HTTPException(502, str(e))
    return {"ok": True, "to": a.email}


@router.delete("/email-account", dependencies=auth)
def email_account_delete(session: Session = Depends(get_session)):
    from ..models import EmailAccount
    session.execute(EmailAccount.__table__.delete())
    session.commit()
    events.emit("state_reset", {})
    return {"ok": True}


def mailer_out(a) -> dict:
    from .. import mailer
    if a is None:
        return {"configured": False, "provider": None, "email": None, "display_name": None, "smtp_host": None,
                "smtp_port": None}
    return {"configured": True, "provider": a.provider, "email": a.email, "display_name": a.name,
            "smtp_host": a.host, "smtp_port": a.port, "help_url": mailer.APP_PASSWORD_HELP.get(a.host or "")}


@router.get("/email-account/guess")
def email_account_guess(email: str):
    """Mail server + app-password help page for an address (so the form can fill itself in)."""
    from .. import mailer
    g = mailer.guess_smtp(email)
    return {"smtp_host": g[0] if g else None, "smtp_port": g[1] if g else None,
            "help_url": mailer.APP_PASSWORD_HELP.get(g[0]) if g else None}


def emit_contacts(session: Session) -> None:
    events.emit("state_reset", {})


@router.post("/query", dependencies=auth)
async def query(body: schemas.QueryIn, session: Session = Depends(get_session)):
    """The type-anything box: a website, our prices, "research X", or a question. See app/query.py."""
    from .. import query as q
    return await q.run(session, body.text)


@router.post("/ui", dependencies=auth)
def ui(body: schemas.UiIn):
    out = brain.parse_ui_command(body.command) or {}
    out.setdefault("action", "highlight")
    out.setdefault("params", {})
    out.setdefault("toast", body.command)
    return out


@router.post("/mentions", dependencies=auth)
async def mentions(body: schemas.MentionIn, session: Session = Depends(get_session)):
    entities = await listen.handle_mention(session, body.text, body.source)
    return {"entities": entities or []}


@router.post("/listen", dependencies=auth)
def set_listen(body: schemas.ListenIn):
    on = bool(listen.set_listening(body.on))
    state.listening = on
    return {"on": on}


@router.post("/reset", dependencies=auth)
def reset(session: Session = Depends(get_session)):
    # Reset the demo sites FIRST and wait (short timeout), so the watcher never compares a stale
    # "$3.95" page against the fresh "$4.75" seed and logs a fake change. Best effort if they're down.
    try:
        httpx.post(f"{DEMO_SITE_URL.replace('://localhost', '://127.0.0.1')}/api/reset", timeout=1.5)
    except Exception:
        pass
    wipe_db(session)
    if SEED_DEMO:
        seed.seed(session)
    from .. import business
    business.load(session)
    state.setup = {"running": False, "steps": [], "error": None}
    state.reset()
    emit("listening", {"on": False})
    emit("state_reset", {})
    return {"ok": True}


@router.delete("/business", dependencies=auth)
def delete_business(session: Session = Depends(get_session)):
    """Remove the current business and return the app to a fresh, empty state (never re-seeds demo data)."""
    wipe_db(session)
    from .. import business
    business.load(session)
    state.setup = {"running": False, "steps": [], "error": None}
    state.reset()
    emit("listening", {"on": False})
    emit("state_reset", {})
    return {"ok": True}


@router.post("/demo", dependencies=auth)
def load_demo(session: Session = Depends(get_session)):
    """Switch back to the interactive sample demo (Priya's Café) anytime, even when SEED_DEMO=false."""
    try:
        httpx.post(f"{DEMO_SITE_URL.replace('://localhost', '://127.0.0.1')}/api/reset", timeout=1.5)
    except Exception:
        pass
    wipe_db(session)
    seed.seed(session)
    from .. import business
    business.load(session)
    state.setup = {"running": False, "steps": [], "error": None}
    state.reset()
    emit("listening", {"on": False})
    emit("state_reset", {})
    return {"ok": True}


# --------------- debug helpers (not in contract, safe to use) ---------------
@router.get("/events/recent")
def recent_events(limit: int = 50, type: Optional[str] = None):
    rows = [e for e in events.recent if not type or e["type"] == type]
    return rows[-limit:][::-1]


@router.post("/debug/emit", dependencies=auth)
def debug_emit(body: schemas.EmitIn):
    """Push any event to every dashboard. Handy for UI work: {type:"answer", payload:{...}}."""
    emit(body.type, body.payload)
    return {"ok": True}


@router.get("/debug/hover")
def debug_hover():
    return {"hover": state.hover, "prev_hover": state.prev_hover}

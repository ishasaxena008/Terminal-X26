"""Ask competitors for prices they don't publish, by email.

Setup (app/discover.py) calls `prepare_requests` for every competitor without prices: it looks for a
public email address (OpenStreetMap tags, mailto: links, then the page text of the homepage and contact
page) and saves a DRAFT. Nothing is sent until the owner presses Send in the dashboard (`send`).
When they reply, the owner pastes the reply and `record_reply` reads the prices out of it.

The email is honest: it says who is asking and that SignalGrid (an AI assistant) helped write it.
"""
from __future__ import annotations

import re
from typing import Optional
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup
from sqlmodel import Session, select

from . import brain, business, llm, mailer
from .engine.extract import normalize_product
from .engine.fetch import fetch_page
from .models import Competitor, ContactRequest, Item, OurMenuItem, utcnow

_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_BAD = re.compile(r"\.(png|jpe?g|gif|svg|webp)$|sentry|wixpress|example\.|domain\.com|noreply|no-reply|"
                  r"donotreply|@2x|u00|godaddy|squarespace|shopify|wordpress", re.I)
_LAST_RESORT = ("webmaster@", "privacy@", "abuse@", "admin@", "legal@")
_CONTACT_PATHS = ("/contact", "/contact-us", "/pages/contact", "/pages/contact-us", "/about", "/visit")
_PREFERRED = ("info@", "hello@", "contact@", "hi@", "orders@", "catering@", "events@")
_PAIR = re.compile(
    r"([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' \-]{1,40}?)\s*(?:\((\d{1,2})\s*oz\)|(\d{1,2})\s*oz)?\s*"
    r"(?:is|are|at|for|costs?|=|:|-|–)?\s*\$\s?(\d{1,3}(?:\.\d{1,2})?)", re.I)
_FILLER = re.compile(r"^(?:and|our|my|the|a|we|charge|sell|price|prices|of|is|are|for|now|your|,)\s+", re.I)


def _pick_email(found: list[str], site: Optional[str]) -> Optional[str]:
    emails = [e.strip(".").lower() for e in found if not _BAD.search(e)]
    if not emails:
        return None
    host = (urlparse(site).hostname or "").removeprefix("www.") if site else ""
    emails = list(dict.fromkeys(emails))
    emails.sort(key=lambda e: (e.startswith(_LAST_RESORT), not (host and e.endswith("@" + host)),
                               not e.startswith(_PREFERRED)))
    return emails[0]


def _cf_decode(hexstr: str) -> str:
    """Cloudflare 'email protection' hides addresses as XOR-ed hex in data-cfemail."""
    try:
        key = int(hexstr[:2], 16)
        return "".join(chr(int(hexstr[i:i + 2], 16) ^ key) for i in range(2, len(hexstr), 2))
    except ValueError:
        return ""


def _emails_in(html: str, text: str) -> list[str]:
    soup = BeautifulSoup(html or "", "html.parser")
    mailtos = [a["href"][7:].split("?")[0] for a in soup.find_all("a", href=True) if a["href"].lower().startswith("mailto:")]
    cf = [_cf_decode(el["data-cfemail"]) for el in soup.select("[data-cfemail]")]
    cf += [_cf_decode(m) for m in re.findall(r"/cdn-cgi/l/email-protection#([0-9a-f]+)", html or "")]
    plain = (text or "") + " " + re.sub(r"\s*(\[at\]|\(at\))\s*", "@", re.sub(r"\s*(\[dot\]|\(dot\))\s*", ".", text or ""))
    return mailtos + [e for e in cf if "@" in e] + _EMAIL.findall(plain) + _EMAIL.findall(html or "")


async def find_email(url: Optional[str], osm_email: Optional[str] = None) -> Optional[str]:
    if osm_email:
        return osm_email.strip()
    if not url:
        return None
    try:
        page = await fetch_page(url)
    except Exception:
        return None
    best = _pick_email(_emails_in(page["html"], page["text"]), url)
    if best:
        return best
    soup = BeautifulSoup(page["html"] or "", "html.parser")
    host = urlparse(url).hostname
    links = [urljoin(url, a["href"]).split("#")[0] for a in soup.find_all("a", href=True)
             if re.search(r"contact|about|visit|location|find|reach", f"{a.get_text(' ', strip=True)} {a['href']}", re.I)]
    root = f"{urlparse(url).scheme}://{host}"
    guesses = [root + p for p in _CONTACT_PATHS]       # menus built by JavaScript have no links to follow
    for link in [l for l in dict.fromkeys(links + guesses) if urlparse(l).hostname == host][:6]:
        try:
            sub = await fetch_page(link)
        except Exception:
            continue
        best = _pick_email(_emails_in(sub["html"], sub["text"]), url)
        if best:
            return best
    return None


def draft(session: Session, comp: Competitor) -> tuple[str, str]:
    ours = [m.product for m in session.exec(select(OurMenuItem)).all()][:6]
    items = ours or ["latte", "cappuccino", "drip coffee", "americano"]
    me = business.our_name()
    where = (business.current() or {}).get("address")
    lines = "\n".join(f"  - {p}" for p in items)
    subject = f"Quick question about your prices ({me})"
    body = (
        f"Hi {comp.name} team,\n\n"
        f"I run {me}{f' at {where}' if where else ''}, nearby. I'm putting together a local price comparison "
        f"and couldn't find your menu prices online. Would you mind sharing your current prices for:\n\n"
        f"{lines}\n\n"
        f"A one-line reply is plenty. Thanks, and no worries if you'd rather not.\n\n"
        f"{me}\n\n"
        f"(This email was written with help from SignalGrid, an AI assistant, and sent by {me}.)"
    )
    return subject, body


async def prepare_requests(session: Session, osm_emails: dict[str, str]) -> int:
    """Draft an email for each competitor that has no prices. Returns how many have an address."""
    priced = {i.competitor_id for i in session.exec(select(Item).where(Item.competitor_id != None)).all()}  # noqa: E711
    found = 0
    for c in session.exec(select(Competitor)).all():
        if c.id in priced or session.exec(select(ContactRequest).where(ContactRequest.competitor_id == c.id)).first():
            continue
        email = await find_email(c.url, osm_emails.get(c.name))
        subject, body = draft(session, c)
        session.add(ContactRequest(competitor_id=c.id, to_email=email, subject=subject, body=body,
                                   status="draft" if email else "no_email"))
        session.commit()
        found += bool(email)
    return found


async def send(session: Session, req: ContactRequest, to: str, subject: str, body: str) -> ContactRequest:
    req.to_email, req.subject, req.body = to.strip(), subject, body
    try:
        await mailer.send(req.to_email, subject, body, from_name=business.our_name())
        req.status, req.error, req.sent_at = "sent", None, utcnow()
    except Exception as e:
        req.status, req.error = "failed", str(e)[:300]
    session.add(req)
    session.commit()
    session.refresh(req)
    return req


def _parse_prices(text: str) -> list[dict]:
    data = llm.generate_json(
        f"An email reply from a café with their prices:\n{text[:3000]}",
        system="Extract the menu items and prices they state. Only what is written; never guess.",
        schema_hint='{"items":[{"product":"Latte","price":4.5,"size_oz":12 or null}]}', max_tokens=400)
    items: list[dict] = []
    if isinstance(data, dict):
        for it in data.get("items") or []:
            try:
                items.append({"product": str(it["product"]), "price": float(it["price"]),
                              "size_oz": float(it["size_oz"]) if it.get("size_oz") else None})
            except (KeyError, TypeError, ValueError):
                continue
    if not items:
        for m in _PAIR.finditer(text):
            name = m.group(1).strip()
            while (new := _FILLER.sub("", name).strip()) != name:
                name = new
            size = m.group(2) or m.group(3)
            if name:
                items.append({"product": name, "price": float(m.group(4)), "size_oz": float(size) if size else None})
    out = []
    for it in items:
        if 0 < it["price"] < 100 and it["product"]:
            tidy = " ".join(it["product"].split())
            canon = normalize_product(tidy)
            out.append({**it, "product": tidy.title() if canon == tidy else canon})
    return out


def record_reply(session: Session, req: ContactRequest, text: str) -> list[dict]:
    items = _parse_prices(text)
    now = utcnow()
    for it in items:
        session.add(Item(competitor_id=req.competitor_id, product=it["product"], price=it["price"],
                         size_oz=it.get("size_oz"), source="email", observed_at=now))
    if items:
        req.status = "replied"
        session.add(req)
    session.commit()
    if items:
        brain.recompute_threats(session, emit_updates=True)
    return items

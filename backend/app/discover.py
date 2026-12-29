"""Set up from the owner's website: who are we, where are we, who is around us.

    POST /api/setup {website?, name?, address?}  -> runs `run_setup` in the background, emitting
    `setup_progress` {steps: [...], running, error?} after each step and `state_reset` at the end.

1. Read our website: name, address, business type and menu prices (schema.org JSON-LD first, then page text).
2. Geocode the address with OpenStreetMap Nominatim.
3. Find similar businesses nearby with the OpenStreetMap Overpass API (free, no key), widening the radius
   until we have a handful. Each becomes a competitor with its real distance.
4. Read each competitor's website for prices (following a "Menu" link if the homepage has none).
No demo data anywhere: everything comes from the owner's site and OpenStreetMap.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import re
from typing import Any, Optional
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup
from sqlmodel import Session, select

from . import brain, business, engine, llm, state
from .db import session_scope, wipe_db
from .engine.extract import extract_items, normalize_product
from .engine.fetch import fetch_page, html_to_text
from .events import emit
from .models import Business, Competitor, ContactRequest, Item, OurMenuItem, utcnow

log = logging.getLogger("signalgrid.discover")
UA = "Watchdog/0.1 (local business price monitor)"
NOMINATIM = "https://nominatim.openstreetmap.org/search"
PHOTON = "https://photon.komoot.io/api/"   # fuzzier OpenStreetMap search: finds "Dineen Coffee Company"
OVERPASS = [   # all asked at once; the first good answer wins (their speed varies from 1 s to timing out)
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]
MAX_COMPETITORS = 8
RADII = (800, 1500, 3000)   # search areas, smallest first (the first step is 500 m)

# OpenStreetMap tags for each kind of business (what counts as "the same kind as us")
CATEGORY_TAGS: dict[str, list[tuple[str, str]]] = {
    "cafe": [("amenity", "cafe"), ("shop", "coffee")],
    "bakery": [("shop", "bakery"), ("shop", "pastry"), ("shop", "confectionery")],
    "restaurant": [("amenity", "restaurant")],
    "fast_food": [("amenity", "fast_food")],
    "bar": [("amenity", "bar"), ("amenity", "pub")],
    "ice_cream": [("amenity", "ice_cream")],
    "bicycle": [("shop", "bicycle")],
    "hairdresser": [("shop", "hairdresser"), ("shop", "beauty")],
}
CATEGORY_LABEL = {
    "cafe": "café", "bakery": "bakery", "restaurant": "restaurant", "fast_food": "fast-food place",
    "bar": "bar", "ice_cream": "ice-cream shop", "bicycle": "bike shop", "hairdresser": "salon",
}
LD_TYPES = {
    "cafeorcoffeeshop": "cafe", "bakery": "bakery", "restaurant": "restaurant", "foodestablishment": "restaurant",
    "fastfoodrestaurant": "fast_food", "barorpub": "bar", "icecreamshop": "ice_cream", "bikestore": "bicycle",
    "hairsalon": "hairdresser", "beautysalon": "hairdresser",
}
KEYWORDS = {
    "cafe": r"\b(coffee|espresso|latte|cappuccino|café|cafe|roast(er|ery)?)\b",
    "bakery": r"\b(bakery|bread|pastr(y|ies)|sourdough|croissants?|cakes?)\b",
    "restaurant": r"\b(restaurant|dinner|lunch|entr[eé]es?|reservations?|brunch)\b",
    "fast_food": r"\b(burgers?|fries|shawarma|drive-?thru|combo meals?)\b",
    "bar": r"\b(cocktails?|craft beer|happy hour|taproom|wine bar)\b",
    "bicycle": r"\b(bikes?|bicycles?|cycling|tune-?up)\b",
    "hairdresser": r"\b(haircuts?|salon|barber|stylists?|blowout)\b",
}
_ADDR = re.compile(
    r"\b\d{1,5}[A-Za-z]?\s+(?:[A-Z][\w'.-]*\s+){1,4}"
    r"(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Lane|Ln|Way|Pl|Place|Cres|Crescent|Ct|Court|"
    r"Pkwy|Parkway|Sq|Square|Terrace|Ter|Hwy|Highway|Row|Market)\b\.?"
    r"(?:[ ,]+(?:(?:Unit|Suite|#)\s*\w+[ ,]+)?(?:[A-Z][\w.'-]+\s?){1,3})?"
    r"(?:,?\s*(?:[A-Z]{2}|Ontario|Quebec|British Columbia|Alberta))?"
    r"(?:,?\s+(?:[A-Z]\d[A-Z]\s?\d[A-Z]\d|\d{5}(?:-\d{4})?))?"
)


# ---------------- progress ----------------
def _progress(key: str, status: str, text: str) -> None:
    steps = state.setup.setdefault("steps", [])
    for s in steps:
        if s["key"] == key:
            s.update(status=status, text=text)
            break
    else:
        steps.append({"key": key, "status": status, "text": text})
    emit("setup_progress", dict(state.setup))


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> int:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return int(round(2 * r * math.asin(math.sqrt(a))))


# ---------------- reading a website ----------------
def _json_ld(html: str) -> list[dict]:
    out: list[dict] = []
    soup = BeautifulSoup(html or "", "html.parser")
    for tag in soup.find_all("script", type=lambda t: t and "ld+json" in t):
        try:
            data = json.loads(tag.string or tag.get_text() or "")
        except Exception:
            continue
        stack = data if isinstance(data, list) else [data]
        while stack:
            d = stack.pop()
            if isinstance(d, dict):
                out.append(d)
                for k in ("@graph", "itemListElement", "location"):
                    v = d.get(k)
                    if isinstance(v, list):
                        stack.extend(v)
                    elif isinstance(v, dict):
                        stack.append(v)
            elif isinstance(d, list):
                stack.extend(d)
    return out


def _ld_address(a: Any) -> Optional[str]:
    if isinstance(a, str):
        return a.strip() or None
    if isinstance(a, dict):
        parts = [a.get(k) for k in ("streetAddress", "addressLocality", "addressRegion", "postalCode")]
        s = ", ".join(str(p).strip() for p in parts if p)
        return s or None
    if isinstance(a, list) and a:
        return _ld_address(a[0])
    return None


def _site_profile(url: str, html: str, text: str) -> dict:
    """Name, address, lat/lng and business category from a homepage."""
    prof: dict[str, Any] = {}
    for d in _json_ld(html):
        types = d.get("@type")
        types = [types] if isinstance(types, str) else (types or [])
        for t in types:
            cat = LD_TYPES.get(str(t).lower())
            if cat and not prof.get("category"):
                prof["category"] = cat
                prof["category_from_ld"] = True
        if d.get("name") and not prof.get("name") and any(
                str(t).lower() in LD_TYPES or str(t).lower() in ("localbusiness", "organization", "store") for t in types):
            prof["name"] = str(d["name"]).strip()
        if d.get("address") and not prof.get("address"):
            prof["address"] = _ld_address(d["address"])
        geo = d.get("geo")
        if isinstance(geo, dict) and geo.get("latitude") and not prof.get("lat"):
            try:
                prof["lat"], prof["lng"] = float(geo["latitude"]), float(geo["longitude"])
            except (TypeError, ValueError):
                pass
    soup = BeautifulSoup(html or "", "html.parser")
    if not prof.get("name"):
        og = soup.find("meta", property="og:site_name") or soup.find("meta", attrs={"name": "application-name"})
        title = (og.get("content") if og else None) or (soup.title.string if soup.title and soup.title.string else "")
        name = re.split(r"\s+[|\-–—:·]\s+", (title or "").strip())[0].strip()
        if not name:
            host = (urlparse(url).hostname or "").removeprefix("www.")
            name = re.sub(r"[-_]+", " ", host.split(".")[0]).title()
        prof["name"] = name
    if not prof.get("address"):
        m = _ADDR.search(text or "")
        if m:
            prof["address"] = " ".join(m.group(0).split()).strip(" ,")
    if not prof.get("category"):
        low = (text or "").lower()
        counts = {c: len(re.findall(rx, low)) for c, rx in KEYWORDS.items()}
        best = max(counts, key=lambda c: (counts[c], c == "cafe"))
        prof["category"] = best if counts[best] >= 3 else "cafe"
    return prof


# online-ordering / menu hosts that cafés link to for their real, priced menu
MENU_HOSTS = ("square.site", "squareup.com", "toasttab.com", "clover.com", "popmenu.com", "menufy.com",
              "chownow.com", "order.online", "spoton.com", "singleplatform.com", "bentobox", "olo.com",
              "orderthechef", "allmenus.com", "menupages.com")
# links that lead to retail, accounts or noise rather than the café menu
NOT_MENU = re.compile(r"/(cart|account|login|checkout|products?|collections|blog|news|careers|jobs|wholesale|"
                      r"subscriptions?|gift-?cards?|merch|press|privacy|terms|policies)\b|^(mailto|tel):", re.I)


def _site(host: str) -> str:
    """'www.princecoffee.com' -> 'princecoffee.com' (good enough for small-business sites)."""
    parts = (host or "").lower().removeprefix("www.").split(".")
    return ".".join(parts[-3:] if len(parts) > 2 and len(parts[-2]) <= 3 else parts[-2:])


def _menu_links(base: str, html: str) -> list[str]:
    """Links that look like the café's priced menu, best first: on-site menu pages and PDFs,
    then online-ordering pages (Square, Toast, ...). Shop/cart/product pages are skipped."""
    soup = BeautifulSoup(html or "", "html.parser")
    site = _site(urlparse(base).hostname or "")
    scored: dict[str, int] = {}
    for a in soup.find_all("a", href=True):
        href = urljoin(base, a["href"].strip()).split("#")[0]
        u = urlparse(href)
        host = (u.hostname or "").lower()
        if u.scheme not in ("http", "https") or href.rstrip("/") == base.split("#")[0].rstrip("/"):
            continue
        ordering = any(h in host for h in MENU_HOSTS)
        if _site(host) != site and not ordering:
            continue
        label = f"{a.get_text(' ', strip=True)} {u.path}".lower()
        menuish = "menu" in label
        if NOT_MENU.search(u.path) and not menuish:
            continue
        score = 0
        if menuish:
            score += 10
        if re.search(r"\b(drinks?|beverages?|food|coffee bar|cafe|café|eat|price|prices|pricing)\b", label):
            score += 5
        if u.path.lower().endswith(".pdf"):
            score += 4 if menuish else 1
        if ordering or re.search(r"\border\b|order-online|ordering", label):
            score += 3
        if re.search(r"\b(shop|store|beans|retail)\b", label) and not menuish:
            score -= 6
        if score > 0:
            scored[href] = max(score, scored.get(href, 0))
    return [h for h, _ in sorted(scored.items(), key=lambda x: -x[1])][:5]


async def find_menu(page: dict, url: str) -> Optional[tuple[dict, dict, str]]:
    """Follow an already-fetched homepage's menu links. (extracted data, menu page, menu url) or None.
    Homepages mostly show shop products and teasers; the menu page has the real drink prices."""
    best = None
    for link in _menu_links(page.get("url") or url, page["html"])[:3]:
        try:
            sub = await fetch_page(link)
            d2 = await asyncio.to_thread(extract_items, sub["text"], sub["html"])
        except Exception as e:
            log.info("menu link %s failed: %s", link, e)
            continue
        if d2["items"] and (best is None or len(d2["items"]) > len(best[0]["items"])):
            best = (d2, sub, sub.get("url") or link)
        if best and len(best[0]["items"]) >= 4:          # a real menu; no need to try the rest
            break
    return best


async def _read_prices(url: str) -> tuple[list[dict], str, Optional[dict]]:
    """(items, url_that_had_them, homepage_page). Prefers the site's menu page over the homepage."""
    page = await fetch_page(url)
    if "data-price" not in page["html"]:     # demo sites mark up their menu right on the page
        found = await find_menu(page, url)
        if found:
            return found[0]["items"], found[2], page
    data = await asyncio.to_thread(extract_items, page["text"], page["html"])
    return data["items"], url, page


# ---------------- OpenStreetMap ----------------
async def geocode(q: str) -> Optional[dict]:
    """Nominatim first (exact), then Photon (fuzzy names). None if neither knows the place."""
    async with httpx.AsyncClient(timeout=12, headers={"User-Agent": UA}) as c:
        try:
            r = await c.get(NOMINATIM, params={"q": q, "format": "jsonv2", "limit": 1, "addressdetails": 1})
            r.raise_for_status()
            js = r.json()
            if js:
                h = js[0]
                return {"lat": float(h["lat"]), "lng": float(h["lon"]), "display": h.get("display_name"),
                        "osm_class": h.get("category") or h.get("class"), "osm_type": h.get("type")}
        except Exception as e:
            log.info("nominatim %r failed: %s", q, e)
        r = await c.get(PHOTON, params={"q": q, "limit": 1})
        r.raise_for_status()
        feats = r.json().get("features") or []
    if not feats:
        return None
    f = feats[0]
    pr, (lng, lat) = f.get("properties") or {}, f["geometry"]["coordinates"]
    display = ", ".join(str(x) for x in [pr.get("name"), " ".join(str(y) for y in [pr.get("housenumber"), pr.get("street")] if y),
                                         pr.get("city"), pr.get("state")] if x)
    return {"lat": float(lat), "lng": float(lng), "display": display,
            "osm_class": pr.get("osm_key"), "osm_type": pr.get("osm_value")}


_SUFFIX = re.compile(r"\b(company|co\.?|inc\.?|ltd\.?|llc|limited|corp\.?|the)\b", re.I)


def _name_variants(name: str) -> list[str]:
    short = " ".join(_SUFFIX.sub(" ", name).split())
    return [n for n in dict.fromkeys([name, short]) if n]


async def _address_from_pages(url: str, html: str) -> Optional[str]:
    """Look on contact / location pages for a street address."""
    soup = BeautifulSoup(html or "", "html.parser")
    host = urlparse(url).hostname
    links = []
    for a in soup.find_all("a", href=True):
        href = urljoin(url, a["href"])
        if urlparse(href).hostname == host and re.search(r"contact|location|visit|find|about|hours|stores?|cafes?",
                                                         f"{a.get_text(' ', strip=True)} {href}", re.I):
            links.append(href.split("#")[0])
    for link in list(dict.fromkeys(links))[:3]:
        try:
            page = await fetch_page(link)
        except Exception:
            continue
        m = _ADDR.search(page["text"])
        if m:
            return " ".join(m.group(0).split()).strip(" ,")
    return None


async def _overpass(query: str) -> list[dict]:
    """Race the public Overpass servers; return the first valid answer."""
    errors: list[str] = []

    async def ask(c: httpx.AsyncClient, url: str) -> list[dict]:
        r = await c.post(url, data={"data": query})
        if r.status_code != 200 or not r.headers.get("content-type", "").startswith("application/json"):
            raise RuntimeError(f"{urlparse(url).hostname}: HTTP {r.status_code}")
        return r.json().get("elements", [])

    async with httpx.AsyncClient(timeout=25, headers={"User-Agent": UA}) as c:
        tasks = [asyncio.create_task(ask(c, u)) for u in OVERPASS]
        try:
            for fut in asyncio.as_completed(tasks):
                try:
                    return await fut
                except Exception as e:
                    errors.append(str(e)[:80])
        finally:
            for t in tasks:
                t.cancel()
    raise RuntimeError("OpenStreetMap search is busy right now. Try again in a minute. (" + "; ".join(errors[:2]) + ")")


# Nominatim search words per category (it maps them to OpenStreetMap tags)
CATEGORY_WORDS = {
    "cafe": ["cafe"], "bakery": ["bakery"], "restaurant": ["restaurant"], "fast_food": ["fast food"],
    "bar": ["bar", "pub"], "ice_cream": ["ice cream"], "bicycle": ["bicycle shop"], "hairdresser": ["hairdresser"],
}


async def _nominatim_nearby(lat: float, lng: float, category: str, radius: int) -> list[dict]:
    """Fast (~0.6 s) and dependable: businesses of a type inside a box around us. Max 40 per word."""
    dlat = radius / 111_000
    dlng = radius / (111_000 * max(0.2, math.cos(math.radians(lat))))
    want = {v for _, v in CATEGORY_TAGS.get(category, CATEGORY_TAGS["cafe"])}
    out: list[dict] = []
    async with httpx.AsyncClient(timeout=12, headers={"User-Agent": UA}) as c:
        for i, word in enumerate(CATEGORY_WORDS.get(category, ["cafe"])):
            if i:
                await asyncio.sleep(1.0)              # Nominatim's usage policy: 1 request a second
            r = await c.get(NOMINATIM, params={
                "q": word, "format": "jsonv2", "limit": 40, "extratags": 1, "addressdetails": 1, "bounded": 1,
                "viewbox": f"{lng - dlng},{lat + dlat},{lng + dlng},{lat - dlat}"})
            r.raise_for_status()
            for h in r.json():
                if not h.get("name") or h.get("type") not in want:
                    continue
                t, a = h.get("extratags") or {}, h.get("address") or {}
                site = t.get("website") or t.get("contact:website") or t.get("url")
                if site and not site.startswith("http"):
                    site = "https://" + site.lstrip("/")
                la, lo = float(h["lat"]), float(h["lon"])
                out.append({"name": h["name"], "website": site, "phone": t.get("phone") or t.get("contact:phone"),
                            "email": t.get("email") or t.get("contact:email"),
                            "address": " ".join(x for x in [a.get("house_number"), a.get("road")] if x) or None,
                            "brand": t.get("brand"), "lat": la, "lng": lo,
                            "distance_m": haversine_m(lat, lng, la, lo)})
    return sorted(out, key=lambda x: x["distance_m"])


async def nearby(lat: float, lng: float, category: str, radius: int) -> list[dict]:
    """Nominatim first; the Overpass servers (slower, often busy) only if it fails."""
    try:
        return await _nominatim_nearby(lat, lng, category, radius)
    except Exception as e:
        log.info("nominatim nearby failed (%s); trying Overpass", e)
    tags = CATEGORY_TAGS.get(category) or CATEGORY_TAGS["cafe"]
    parts = "".join(f'nwr["{k}"="{v}"](around:{radius},{lat},{lng});' for k, v in tags)
    els = await _overpass(f"[out:json][timeout:20];({parts});out center tags 400;")
    out = []
    for e in els:
        t = e.get("tags") or {}
        name = t.get("name")
        la = e.get("lat") or (e.get("center") or {}).get("lat")
        lo = e.get("lon") or (e.get("center") or {}).get("lon")
        if not name or la is None:
            continue
        site = t.get("website") or t.get("contact:website") or t.get("url") or t.get("brand:website")
        if site and not site.startswith("http"):
            site = "https://" + site.lstrip("/")
        addr = " ".join(x for x in [t.get("addr:housenumber"), t.get("addr:street")] if x) or None
        out.append({"name": name, "website": site, "phone": t.get("phone") or t.get("contact:phone"),
                    "email": t.get("email") or t.get("contact:email"),
                    "address": addr, "brand": t.get("brand"), "lat": float(la), "lng": float(lo),
                    "distance_m": haversine_m(lat, lng, float(la), float(lo))})
    return sorted(out, key=lambda x: x["distance_m"])


def _pick(places: list[dict], us_name: str) -> list[dict]:
    me = re.sub(r"[^a-z0-9]", "", us_name.lower())
    seen, out = set(), []
    for p in places:
        key = re.sub(r"[^a-z0-9]", "", p["name"].lower())
        if p["distance_m"] < 20 or (me and (key == me or (len(me) > 4 and me in key))):
            continue                     # that's us
        if key in seen:                  # one entry per chain: the nearest branch
            continue
        seen.add(key)
        out.append(p)
    # nearest first, but make sure ones with a website (prices we can read) get in
    with_site = [p for p in out if p["website"]]
    chosen = with_site[: MAX_COMPETITORS - 2]
    for p in out:
        if len(chosen) >= MAX_COMPETITORS:
            break
        if p not in chosen:
            chosen.append(p)
    return sorted(chosen, key=lambda x: x["distance_m"])


def _slug(session: Session, name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "competitor"
    slug, n = base, 2
    while session.exec(select(Competitor).where(Competitor.slug == slug)).first():
        slug, n = f"{base}-{n}", n + 1
    return slug


# ---------------- the setup run ----------------
_task: Optional[asyncio.Task] = None


def start(website: Optional[str], name: Optional[str], address: Optional[str]) -> None:
    global _task
    _task = asyncio.create_task(run_setup(website, name, address))


def cancel() -> bool:
    if _task and not _task.done():
        _task.cancel()
        return True
    return False


async def run_setup(website: Optional[str], name: Optional[str], address: Optional[str]) -> None:
    state.setup = {"running": True, "steps": [], "error": None,
                   "input": {"website": website, "name": name, "address": address}}
    emit("setup_progress", dict(state.setup))
    try:
        await _run(website, name, address)
        state.setup["running"] = False
        emit("setup_progress", dict(state.setup))
    except asyncio.CancelledError:
        for st in state.setup.get("steps", []):
            if st["status"] == "running":
                st.update(status="failed", text=st["text"].rstrip("…") + " (stopped)")
        state.setup.update(running=False, error="Stopped. Change the details and try again.")
        emit("setup_progress", dict(state.setup))
    except Exception as e:
        log.exception("setup failed")
        state.setup.update(running=False, error=str(e)[:300])
        emit("setup_progress", dict(state.setup))
    emit("state_reset", {})


async def _run(website: Optional[str], name: Optional[str], address: Optional[str]) -> None:
    prof: dict[str, Any] = {}
    our_items: list[dict] = []
    site_html = ""
    if website:
        if "://" not in website:
            website = "https://" + website.strip()
        _progress("site", "running", f"Reading {urlparse(website).hostname}…")
        try:
            our_items, menu_url, page = await _read_prices(website)
            prof = _site_profile(website, page["html"] if page else "", page["text"] if page else "")
            site_html = page["html"] if page else ""
            found = f"{len(our_items)} prices" if our_items else "no prices"
            _progress("site", "done", f"Found {prof.get('name') or 'your site'}: {found}"
                      + (f", address {prof['address']}" if prof.get("address") else ""))
        except Exception as e:
            _progress("site", "failed", f"Couldn't read your website ({str(e)[:120]}). Carrying on with what you typed.")
    if name:
        prof["name"] = name.strip()
    if address:
        prof["address"] = address.strip()
    prof.setdefault("name", "Your business")
    prof.setdefault("category", "cafe")

    # where are we?
    _progress("geo", "running", "Finding your location…")
    loc = None
    if prof.get("lat") is not None:
        loc = {"lat": prof["lat"], "lng": prof["lng"], "display": prof.get("address")}
    if not prof.get("address") and website and site_html:
        prof["address"] = await _address_from_pages(website, site_html)
    queries = [prof.get("address")] + [f"{n} {prof.get('address') or ''}".strip() for n in _name_variants(prof["name"])]
    for q in queries:
        if loc or not q:
            continue
        try:
            loc = await geocode(q)
        except Exception as e:
            log.info("geocode %r failed: %s", q, e)
    if loc is None and llm.available():   # last resort: ask Gemini + Google Search for the address
        out = await llm.agenerate_grounded(
            f"What is the street address of {prof['name']}" + (f" ({website})" if website else "") +
            "? Reply with only the address, or NONE.", max_tokens=80)
        addr = (out or {}).get("text", "").strip()
        if addr and "NONE" not in addr.upper():
            prof["address"] = addr
            try:
                loc = await geocode(addr)
            except Exception as e:
                log.info("geocode %r failed: %s", addr, e)
    if loc is None:
        raise RuntimeError("I couldn't work out where your business is. Add your street address and try again.")
    prof["lat"], prof["lng"] = loc["lat"], loc["lng"]
    if not prof.get("address") and loc.get("display"):
        prof["address"] = ", ".join(x.strip() for x in loc["display"].split(",")[:3])
    osm_cat = next((c for c, ts in CATEGORY_TAGS.items() if any(v == loc.get("osm_type") for _, v in ts)), None)
    if osm_cat and not prof.get("category_from_ld"):
        prof["category"] = osm_cat          # the map's own label for our place beats guessing from page words
    label = CATEGORY_LABEL.get(prof["category"], prof["category"])
    _progress("geo", "done", f"You're at {prof.get('address') or (loc.get('display') or '').split(',')[0]} ({label})")

    # who's around?
    _progress("nearby", "running", f"Looking for other {label}s near you…")
    # small area first (dense downtown fills it); widen only when it's quiet
    places: list[dict] = []
    radius = RADII[0]
    for i, radius in enumerate((500,) + RADII[1:]):
        if i:
            _progress("nearby", "running", f"Only {len(places)} close by, looking within {radius:,} m…")
            await asyncio.sleep(1.0)                  # Nominatim: 1 request a second
        found = await nearby(prof["lat"], prof["lng"], prof["category"], radius)
        places = _pick([p for p in found if p["distance_m"] <= radius], prof["name"])
        if len(places) >= 6:
            break
    if not places:
        raise RuntimeError(f"OpenStreetMap lists no other {label}s within {RADII[-1] // 1000} km of you.")
    _progress("nearby", "done", f"Found {len(places)} {label}s within {radius:,} m")

    # save: a fresh workspace for this business
    with session_scope() as s:
        wipe_db(s)
        b = Business(name=prof["name"], website=website, address=prof.get("address"), lat=prof["lat"],
                     lng=prof["lng"], category=prof["category"], radius_m=radius)
        s.add(b)
        now = utcnow()
        for it in our_items:
            if s.exec(select(OurMenuItem).where(OurMenuItem.product == it["product"])).first():
                continue
            s.add(OurMenuItem(product=it["product"], price=it["price"], size_oz=it.get("size_oz")))
            s.add(Item(competitor_id=None, product=it["product"], price=it["price"], size_oz=it.get("size_oz"),
                       source="us", observed_at=now))
        for p in places:
            s.add(Competitor(name=p["name"], slug=_slug(s, p["name"]), url=p["website"], phone=p["phone"],
                             kind="web" if p["website"] else ("phone" if p["phone"] else "listed"),
                             distance_m=p["distance_m"], status="ok" if not p["website"] else "checking"))
            s.flush()
        s.commit()
        business.load(s)
        brain.recompute_threats(s, emit_updates=False)
    emit("state_reset", {})

    # read their prices
    to_scan = [p for p in places if p["website"]]
    osm_emails = {p["name"]: p["email"] for p in places if p.get("email")}
    if not to_scan:
        _progress("prices", "done", "None of them list a website on OpenStreetMap, so there are no prices to read yet.")
        await _draft_emails(osm_emails)
        return
    _progress("prices", "running", f"Reading prices from {len(to_scan)} websites…")
    sem = asyncio.Semaphore(3)
    got = 0

    async def scan(p: dict) -> None:
        try:
            await _scan(p)
        except Exception:
            log.exception("scanning %s failed", p["name"])
            with session_scope() as s:
                c = s.exec(select(Competitor).where(Competitor.name == p["name"])).first()
                if c and c.status == "checking":
                    c.status = "error"
                    s.add(c)
                    s.commit()

    async def _scan(p: dict) -> None:
        nonlocal got
        async with sem:
            with session_scope() as s:
                c = s.exec(select(Competitor).where(Competitor.name == p["name"])).first()
                if not c:
                    return
                try:
                    items, url, _ = await asyncio.wait_for(_read_prices(c.url), timeout=60)
                except Exception as e:
                    log.info("prices for %s failed: %s", c.name, e)
                    items, url = [], c.url
                if items:
                    c.url = url                       # remember the page that has the menu
                    s.add(c)
                    s.commit()
                    await engine.check_competitor(s, c)   # snapshot + prices, so later changes are detected
                    got += 1
                else:
                    c.status = "no_prices"
                    c.last_checked_at = utcnow()
                    s.add(c)
                    s.commit()
                _progress("prices", "running", f"Reading prices… {got} of {len(to_scan)} websites had a menu with prices")
                emit("state_reset", {})

    await asyncio.gather(*(scan(p) for p in to_scan))
    from .engine.fetch import _nimble_key
    hint = ""
    if not got:
        missing = [k for k, ok in (("NIMBLE_API_KEY", bool(_nimble_key())), ("GEMINI_API_KEY", llm.available())) if not ok]
        hint = (f" (Add {', '.join(missing)} on the backend to read JS-rendered menus & search prices.)"
                if missing else ". Most sites block bots or don't publish prices directly.")
    _progress("prices", "done", f"Got prices from {got} of {len(to_scan)} websites{hint}")

    # many local businesses don't publish prices on their own site: look for them on the web
    if llm.available():
        await _prices_from_web_search(prof)
    await _draft_emails(osm_emails)
    with session_scope() as s:
        brain.recompute_threats(s, emit_updates=True)
    emit("state_reset", {})


async def _draft_emails(osm_emails: dict[str, str]) -> None:
    """For places with no prices anywhere: find their email and draft a polite request (never sent here)."""
    from . import contact
    _progress("email", "running", "Finding email addresses for places that don't publish prices…")
    with session_scope() as s:
        n = await contact.prepare_requests(s, osm_emails)
        total = len(s.exec(select(ContactRequest)).all())
    if not total:
        _progress("email", "done", "Every competitor has prices, no emails needed")
    else:
        _progress("email", "done", f"Drafted emails asking {n} of {total} places for prices"
                  + (" (no public email for the rest)" if n < total else "") + ". Review and send them on the right.")
    emit("state_reset", {})


_PRICE_SEARCH_SYSTEM = (
    "You find current menu prices for local businesses using Google Search (their menu, delivery apps, "
    "reviews, social posts). Only report prices you actually saw in a search result. Never estimate. "
    "Reply with ONLY a JSON object, no prose."
)


async def _prices_from_web_search(prof: dict) -> None:
    with session_scope() as s:
        have = {i.competitor_id for i in s.exec(select(Item).where(Item.competitor_id != None)).all()}  # noqa: E711
        todo = [(c.id, c.name) for c in s.exec(select(Competitor)).all() if c.id not in have]
        ours = [m.product for m in s.exec(select(OurMenuItem)).all()]
    if not todo:
        return
    _progress("search", "running", f"Searching the web for prices at {len(todo)} places without a menu online…")
    area = prof.get("address") or ""
    focus = ", ".join(ours[:8]) or "their most popular items"
    found = 0
    sem = asyncio.Semaphore(2)

    async def one(cid: int, name: str) -> None:
        nonlocal found
        async with sem:
            out = await llm.agenerate_grounded(
                f'Current prices at "{name}"' + (f" near {area}" if area else "") + f". Focus on: {focus}. "
                'Return {"items":[{"product":"Latte","price":4.5,"size_oz":null}]} with only prices you found, '
                'or {"items":[]}.', system=_PRICE_SEARCH_SYSTEM, max_tokens=900, timeout=25.0)
        data = llm._parse_json(out["text"]) if out else None
        items = []
        for it in (data or {}).get("items", []) if isinstance(data, dict) else []:
            try:
                price = float(it["price"])
                if 0 < price < 100 and it.get("product"):
                    items.append({"product": normalize_product(str(it["product"])), "price": round(price, 2),
                                  "size_oz": float(it["size_oz"]) if it.get("size_oz") else None})
            except (KeyError, TypeError, ValueError):
                continue
        if not items or not out.get("sources"):
            return                       # no sources = we can't show where a price came from
        with session_scope() as s:
            for it in items[:12]:
                s.add(Item(competitor_id=cid, product=it["product"], price=it["price"], size_oz=it["size_oz"],
                           source="search"))
            c = s.get(Competitor, cid)
            if c:
                c.status = "ok"
                c.last_checked_at = utcnow()
                s.add(c)
            s.commit()
        found += 1
        _progress("search", "running", f"Searching the web for prices… found some for {found} of {len(todo)}")
        emit("state_reset", {})

    await asyncio.gather(*(one(cid, name) for cid, name in todo))
    _progress("search", "done", f"Found prices on the web for {found} of {len(todo)} places")

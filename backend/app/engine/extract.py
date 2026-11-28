"""Turn page text/html into menu items, fees, policies. Person 2 owns this.

Order: data-* attributes (demo path) -> text heuristic -> LLM (step 7, not yet).
"""
from __future__ import annotations
import re
import unicodedata
from bs4 import BeautifulSoup

CANONICAL = ["Latte", "Cappuccino", "Drip Coffee", "Cold Brew", "Matcha Latte",
             "Croissant", "Blueberry Muffin", "Breakfast Sandwich"]

# longest/most specific first so "matcha latte" wins over "latte"
ALIASES = [
    ("matcha", "Matcha Latte"), ("cappuccino", "Cappuccino"), ("cold brew", "Cold Brew"),
    ("drip", "Drip Coffee"), ("house coffee", "Drip Coffee"), ("brewed coffee", "Drip Coffee"),
    ("filter coffee", "Drip Coffee"), ("blueberry muffin", "Blueberry Muffin"), ("muffin", "Blueberry Muffin"),
    ("croissant", "Croissant"), ("breakfast sandwich", "Breakfast Sandwich"), ("sandwich", "Breakfast Sandwich"),
    ("latte", "Latte"),
]


def _strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


def normalize_product(name: str) -> str:
    """'Caffè Latte (12 oz)' -> 'Latte'. Unknown names are just tidied."""
    clean = _strip_accents(name).lower()
    clean = re.sub(r"\(.*?\)", " ", clean)
    clean = re.sub(r"\d+(\.\d+)?\s*(oz|ml)\b", " ", clean)
    for key, canon in ALIASES:
        if key in clean:
            return canon
    return " ".join(name.split()).strip(" -–:·") or name


def _num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def _make_item(product: str, price: float, size_oz) -> dict:
    ppo = round(price / size_oz, 3) if size_oz else None
    return {"product": normalize_product(product), "price": round(price, 2),
            "size_oz": size_oz, "unit": "oz" if size_oz else None, "price_per_oz": ppo}


def _from_attributes(html: str):
    soup = BeautifulSoup(html or "", "html.parser")
    items = []
    for el in soup.select("[data-product][data-price]"):
        price = _num(el.get("data-price"))
        if price is None:
            continue
        items.append(_make_item(el["data-product"], price, _num(el.get("data-size-oz"))))
    fees = [el["data-fee"].strip() for el in soup.select("[data-fee]")]
    policies = [el["data-policy"].strip() for el in soup.select("[data-policy]")]
    return items, fees, policies


# words that mark checkout / promo text rather than a menu item
JUNK_RE = re.compile(
    r"^(from|each|only|now|title|untitled|default title|product|item|add)$|^\d+\s*(for|pack|pcs|pieces|x|count|ct)\b|\b(for|buy)\s*\d+\s*$|^\d{1,2}\s?(am|pm)\b|\b\d{1,2}\s?(am|pm)\b|\b(shipping|shipments?|delivery fee|subtotal|total|sale|regular price|unit price|price|orders?|cart|checkout|gift ?cards?|"
    r"tax|taxes|discount|save|off|free|rewards?|points|log ?in|account|newsletter|sign ?up|starting|was|"
    r"deposit|tip|minimum|coupon|promo code|per month|subscription|subscribe|quantity|qty)\b", re.I)


def _plausible(name: str) -> bool:
    n = " ".join((name or "").split())
    if not (2 <= len(n) <= 50) or JUNK_RE.search(n):
        return False
    words = re.findall(r"[A-Za-zÀ-ÿ]{2,}", n)
    if not any(len(w) >= 3 for w in words) or n.isupper() and len(n) <= 4:   # "CA", "ON", "NY"
        return False
    return 1 <= len(words) <= 7 and n[0].isalnum() and not n.lower().startswith(("from ", "and ", "or ", "all "))


def _dedupe(items: list) -> list:
    seen, out = set(), []
    for it in items:
        k = (it["product"].lower(), it.get("size_oz"))
        if k not in seen:
            seen.add(k)
            out.append(it)
    return out


def _from_jsonld(html: str):
    """schema.org Menu/MenuItem/Product/Offer data that many real sites (Shopify, Square, Toast...) embed."""
    import json as _json
    soup = BeautifulSoup(html or "", "html.parser")
    items = []
    for tag in soup.find_all("script", type=lambda t: t and "ld+json" in t):
        try:
            data = _json.loads(tag.string or tag.get_text() or "")
        except Exception:
            continue
        stack = [data]
        while stack:
            d = stack.pop()
            if isinstance(d, list):
                stack.extend(d)
                continue
            if not isinstance(d, dict):
                continue
            types = d.get("@type")
            types = [types] if isinstance(types, str) else (types or [])
            if any(str(t) in ("MenuItem", "Product") for t in types) and d.get("name"):
                offers = d.get("offers")
                offers = offers if isinstance(offers, list) else [offers] if offers else []
                for o in offers:
                    if isinstance(o, dict):
                        price = _num(o.get("price") if o.get("price") is not None else o.get("lowPrice"))
                        if price and 0 < price < 500:
                            items.append(_make_item(str(d["name"]), price, None))
                            break
            for v in d.values():
                if isinstance(v, (dict, list)):
                    stack.append(v)
    return [it for it in items if _plausible(it["product"])]


PRICE_RE = re.compile(r"\$\s?(\d{1,3}(?:\.\d{2})?)")
SIZE_ONLY_RE = re.compile(r"^\s*\d+(?:\.\d+)?\s?(?:oz|ounce)s?\s*$", re.I)
SIZE_RE = re.compile(r"(\d+(?:\.\d+)?)\s?(?:oz|ounce)", re.I)


def _from_text(text: str):
    """Heuristic: a line with a $price; the words before it are the product name."""
    items, fees = [], []
    lines = [l.strip() for l in (text or "").splitlines() if l.strip()]
    for i, line in enumerate(lines):
        m = PRICE_RE.search(line)
        if not m:
            continue
        name = line[: m.start()].strip(" .-–:·\t")
        size_src = line
        j = i
        # name/size may sit on the lines above: walk back past size-only lines
        while (not name or SIZE_ONLY_RE.match(name)) and j > 0:
            j -= 1
            if SIZE_ONLY_RE.match(lines[j]):
                size_src += " " + lines[j]
                continue
            if PRICE_RE.search(lines[j]):
                name = ""
                break
            name = lines[j]
        if not name or len(name) > 60 or not _plausible(name):
            continue
        if re.search(r"\b(fees?|surcharge|delivery|tax)\b", name, re.I) or name.endswith("+") or "+" in line[:m.start()]:
            fees.append(line)       # "Oat milk +$0.75" is an add-on fee, not a menu item
            continue
        sm = SIZE_RE.search(size_src) or SIZE_RE.search(name)
        items.append(_make_item(name, float(m.group(1)), _num(sm.group(1)) if sm else None))
    return items, fees


LLM_SCHEMA = ('{"items":[{"product":str,"price":number,"size_oz":number|null,"unit":str|null,"notes":str|null}],'
              '"fees":[str],"policies":[str]}')


def _from_llm(text: str):
    """Last resort: ask Gemini (via app.llm, which returns None with no key / on any failure).
    Every price must literally appear in the page text, so nothing can be invented."""
    try:
        from .. import llm
        if not llm.available() or not (text or "").strip():
            return None
        out = llm.generate_json(
            "Extract the menu from this café web page text. Only use what is on the page; never guess.\n\n" + text[:8000],
            system="You extract menu items, extra fees and policies from page text.", schema_hint=LLM_SCHEMA)
    except Exception:
        return None
    if not isinstance(out, dict):
        return None
    items = []
    for it in out.get("items") or []:
        try:
            price, name = float(it["price"]), str(it["product"])
        except (KeyError, TypeError, ValueError):
            continue
        if not (0 < price < 200) or not any(f in text for f in (f"{price:.2f}", f"{price:g}")):
            continue                                   # price not on the page -> reject
        size = _num(it.get("size_oz"))
        items.append(_make_item(name, price, size))
    clean = lambda xs: [str(x).strip() for x in (xs or []) if isinstance(x, (str, int, float)) and str(x).strip()]
    return items, clean(out.get("fees")), clean(out.get("policies"))


def extract_items(text: str, html: str = "") -> dict:
    items, fees, policies = _from_attributes(html)
    if not items:
        items = _from_jsonld(html)
    if not items:
        items, text_fees = _from_text(text)
        fees = fees or text_fees
    if not items:
        got = _from_llm(text)
        if got:
            items, fees, policies = got[0], fees or got[1], policies or got[2]
    return {"items": _dedupe(items), "fees": fees, "policies": policies}

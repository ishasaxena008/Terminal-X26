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
        if not name or len(name) > 60:
            continue
        if re.search(r"\b(fees?|surcharge|delivery|tax)\b", name, re.I) or name.endswith("+") or "+" in line[:m.start()]:
            fees.append(line)       # "Oat milk +$0.75" is an add-on fee, not a menu item
            continue
        sm = SIZE_RE.search(size_src) or SIZE_RE.search(name)
        items.append(_make_item(name, float(m.group(1)), _num(sm.group(1)) if sm else None))
    return items, fees


def extract_items(text: str, html: str = "") -> dict:
    items, fees, policies = _from_attributes(html)
    if not items:
        items, text_fees = _from_text(text)
        fees = fees or text_fees
    # (step 7: if still no items and GEMINI_API_KEY set -> ask Gemini with a strict JSON schema)
    return {"items": items, "fees": fees, "policies": policies}

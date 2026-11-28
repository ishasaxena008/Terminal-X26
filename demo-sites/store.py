"""Demo-site data store. Person 2 owns this.

Current state lives in data/<slug>.json; pristine copy in data/defaults.json.
Used by app.py (the web server) and scripts/change_price.py (command line).
"""
from __future__ import annotations
import json
from pathlib import Path

DATA = Path(__file__).parent / "data"
SLUGS = ["bean-there", "daily-grind"]
OAT_FEE = "Oat milk surcharge: $0.50"


def _defaults() -> dict:
    return json.loads((DATA / "defaults.json").read_text())


def reset() -> None:
    d = _defaults()
    for slug in SLUGS:
        (DATA / f"{slug}.json").write_text(json.dumps(d[slug], indent=2, ensure_ascii=False))


def load(slug: str) -> dict:
    p = DATA / f"{slug}.json"
    if not p.exists():
        reset()
    return json.loads(p.read_text())


def save(slug: str, site: dict) -> None:
    (DATA / f"{slug}.json").write_text(json.dumps(site, indent=2, ensure_ascii=False))


def set_item(slug: str, product: str, price: float | None = None, size_oz: float | None = None) -> str:
    site = load(slug)
    for it in site["items"]:
        if it["product"].lower() == product.lower():
            old = (it["price"], it["size_oz"])
            if price is not None:
                it["price"] = round(float(price), 2)
            if size_oz is not None:
                it["size_oz"] = size_oz
            save(slug, site)
            return f"{slug}: {it['product']} {old} -> ({it['price']}, {it['size_oz']})"
    raise ValueError(f"No product '{product}' on {slug}")


def add_fee(slug: str, fee: str) -> None:
    site = load(slug)
    if fee not in site["fees"]:
        site["fees"].append(fee)
        save(slug, site)


def remove_fee(slug: str, fee: str) -> None:
    site = load(slug)
    site["fees"] = [f for f in site["fees"] if f != fee]
    save(slug, site)


SCENARIOS = {
    "main": "Daily Grind cuts latte to $3.95 + adds $0.50 oat-milk fee",
    "shrink": "Bean There shrinks muffin 4oz→3oz, same price",
    "reset": "Reset sites",
}


def run_scenario(name: str) -> str:
    if name == "main":
        set_item("daily-grind", "Latte", price=3.95)
        add_fee("daily-grind", OAT_FEE)
    elif name == "shrink":
        set_item("bean-there", "Blueberry Muffin", size_oz=3)
    elif name == "reset":
        reset()
    else:
        raise ValueError(f"Unknown scenario '{name}'")
    return SCENARIOS[name]

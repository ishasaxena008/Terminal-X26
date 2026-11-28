"""The owner's business (name, location, category), cached in memory. Set by app/discover.py."""
from __future__ import annotations

from typing import Optional

from sqlmodel import select

from .config import OUR_NAME, env

_cache: Optional[dict] = None


def load(session) -> Optional[dict]:
    global _cache
    from .models import Business
    b = session.exec(select(Business)).first()
    _cache = None if b is None else dict(
        name=b.name, website=b.website, address=b.address, lat=b.lat, lng=b.lng,
        category=b.category, radius_m=b.radius_m)
    return _cache


def current() -> Optional[dict]:
    return _cache


def set_current(d: Optional[dict]) -> None:
    global _cache
    _cache = d


def our_name() -> str:
    return (_cache or {}).get("name") or OUR_NAME


def our_area() -> str:
    b = _cache or {}
    if b.get("address"):
        return b["address"]
    if b.get("lat") is not None:
        return f"near latitude {b['lat']:.4f}, longitude {b['lng']:.4f}"
    return env("OUR_AREA")

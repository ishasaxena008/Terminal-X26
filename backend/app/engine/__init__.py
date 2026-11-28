"""Scraping, extraction, snapshots, change detection, watcher.

>>> PERSON 2 OWNS THIS PACKAGE. <<<  This is Person 1's stub: signatures from CONTRACT §C.8 with minimal
working behaviour so the rest of the team can run. Replace freely; keep the function names and return shapes.

Integration notes from Person 1:
- Use `from app.db import session_scope` inside the watcher (one session per check).
- Emit payloads via app.schemas (change_out etc.) so the frontend gets contract shapes.
- On a NEW snapshot also add Item rows (feeds /api/history). The grid reads the latest snapshot's items either way.
- main.py already emits ui_action highlight for high-severity change_detected and prices_updated after a
  scan_finished whose `changes` (an int count) is > 0. You don't need to.
- Seed gives each web competitor a baseline Snapshot (source "seed", content_hash "seed") with the
  demo_menus.json items, so the first live scan should produce no changes.
"""
import asyncio
import re
import time

import httpx

from .. import brain, schemas
from ..events import emit
from ..models import Change, Competitor, utcnow

_watcher_task: asyncio.Task | None = None


async def fetch_page(url: str) -> dict:
    """Return {text, html, source, ms}. Stub: plain httpx only (Person 2 adds Nimble + Playwright)."""
    t0 = time.perf_counter()
    async with httpx.AsyncClient(timeout=8, follow_redirects=True) as client:
        r = await client.get(url, headers={"Cache-Control": "no-cache"})
        r.raise_for_status()
    html = r.text
    text = re.sub(r"<[^>]+>", " ", html)
    return {"text": re.sub(r"\s+", " ", text).strip(), "html": html, "source": "httpx",
            "ms": int((time.perf_counter() - t0) * 1000)}


def extract_items(text: str, html: str) -> dict:
    """Return {items:[{product, price, size_oz, unit}], fees:[], policies:[]}. Stub: data-* attributes only."""
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(html or "", "html.parser")
    items = []
    for el in soup.select("[data-product]"):
        try:
            size = el.get("data-size-oz")
            items.append({"product": el["data-product"], "price": float(el["data-price"]),
                          "size_oz": float(size) if size not in (None, "", "null") else None, "unit": "each"})
        except Exception:
            continue
    fees = [el.get("data-fee") or el.get_text(" ", strip=True) for el in soup.select("[data-fee]")]
    policies = [el.get("data-policy") or el.get_text(" ", strip=True) for el in soup.select("[data-policy]")]
    return {"items": items, "fees": fees, "policies": policies}


def detect_changes(prev, new, our_menu) -> list[Change]:
    """Stub: returns no changes. Person 2 implements price_down/up, shrinkflation, fees, policies, severity."""
    return []


async def check_competitor(session, competitor: Competitor) -> list[Change]:
    """fetch -> extract -> snapshot -> detect -> save -> emit -> brain.on_change. Stub: just marks it checked."""
    t0 = time.perf_counter()
    emit("scan_started", {"slug": competitor.slug})
    competitor.last_checked_at = utcnow()
    competitor.status = "ok"
    session.add(competitor)
    session.commit()
    changes: list[Change] = []
    for ch in changes:
        emit("change_detected", schemas.change_out(session, ch))
        brain.on_change(session, ch)
    emit("scan_finished", {"slug": competitor.slug, "changes": len(changes),
                           "ms": int((time.perf_counter() - t0) * 1000)})
    return changes


async def start_watcher(app) -> None:
    """Stub: no background loop yet (Person 2: asyncio loop every WATCH_INTERVAL_SECONDS, 20s timeout/check)."""
    return None


async def stop_watcher() -> None:
    global _watcher_task
    if _watcher_task:
        _watcher_task.cancel()
        _watcher_task = None

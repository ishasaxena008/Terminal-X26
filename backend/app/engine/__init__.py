"""Engine package. Person 2 owns this.

fetch.py (fetch_page) | extract.py (extract_items) | snapshots.py | detect.py (detect_changes) | watcher (step 4)
"""
import asyncio
import time

from .. import brain, schemas
from ..events import emit
from ..models import Change, Competitor, utcnow
from .fetch import fetch_page
from .extract import extract_items, normalize_product
from .snapshots import normalize_text, content_hash, is_duplicate
from .detect import detect_changes

_watcher_task: asyncio.Task | None = None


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

"""check_competitor + watcher. Person 2 owns this.

fetch -> extract -> snapshot (skip if unchanged) -> detect -> save -> emit -> brain.on_change.
Never raises: errors become an `error` event and the competitor's status becomes "error".
"""
from __future__ import annotations
import asyncio
import logging
import time

from sqlmodel import select

from .. import brain, schemas
from ..config import REAL_SITE_INTERVAL_SECONDS, WATCH_INTERVAL_SECONDS
from ..db import session_scope
from ..events import emit
from ..models import Change, Competitor, Item, OurMenuItem, Snapshot, utcnow
from .detect import detect_changes
from .extract import extract_items
from .fetch import fetch_page, is_local
from .snapshots import content_hash

log = logging.getLogger("signalgrid.engine")
_locks: dict[str, asyncio.Lock] = {}
_watcher_task: asyncio.Task | None = None
CHECK_TIMEOUT = 20


def _aware(dt):
    from datetime import timezone
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _lock(slug: str) -> asyncio.Lock:
    return _locks.setdefault(slug, asyncio.Lock())


async def check_competitor(session, competitor: Competitor) -> list[Change]:
    async with _lock(competitor.slug):          # a manual scan and the watcher never overlap
        return await _check(session, competitor)


async def _check(session, competitor: Competitor) -> list[Change]:
    t0 = time.perf_counter()
    slug = competitor.slug
    emit("scan_started", {"slug": slug})
    changes: list[Change] = []
    try:
        competitor.status = "checking"
        session.add(competitor)
        session.commit()

        page = await fetch_page(competitor.url)
        data = await asyncio.to_thread(extract_items, page["text"], page["html"])   # may call Gemini
        h = content_hash(page["text"])

        prev = session.exec(select(Snapshot).where(Snapshot.competitor_id == competitor.id)
                            .order_by(Snapshot.id.desc())).first()
        if prev is not None and prev.content_hash == h:
            log.debug("%s: page unchanged, snapshot skipped", slug)
        elif not data["items"]:
            raise RuntimeError("no menu items found on the page")
        else:
            snap = Snapshot(competitor_id=competitor.id, source=page["source"], content_hash=h,
                            text=page["text"], items=data["items"], fees=data["fees"], policies=data["policies"])
            session.add(snap)
            for it in data["items"]:           # feeds /api/history
                session.add(Item(competitor_id=competitor.id, product=it["product"], price=it["price"],
                                 size_oz=it.get("size_oz"), source="web"))
            if prev is not None:
                our_menu = session.exec(select(OurMenuItem)).all()
                changes = detect_changes(prev, snap, our_menu, competitor_name=competitor.name)
                for ch in changes:
                    session.add(ch)
            session.commit()

        competitor.status = "ok"
        competitor.last_checked_at = utcnow()
        session.add(competitor)
        session.commit()
    except Exception as e:
        session.rollback()
        log.warning("check failed for %s: %s", slug, e)
        competitor.status = "error"
        session.add(competitor)
        session.commit()
        emit("error", {"where": f"scan:{slug}", "message": str(e)[:200]})
        emit("scan_finished", {"slug": slug, "changes": 0, "ms": int((time.perf_counter() - t0) * 1000)})
        return []

    for ch in changes:
        emit("change_detected", schemas.change_out(session, ch))
    emit("scan_finished", {"slug": slug, "changes": len(changes), "ms": int((time.perf_counter() - t0) * 1000)})

    for ch in changes:                          # insight + actions; must never break the scan
        try:
            await asyncio.to_thread(brain.on_change, session, ch)
        except Exception as e:
            log.exception("brain.on_change failed")
            emit("error", {"where": "brain.on_change", "message": str(e)[:200]})
    return changes


async def _check_one(slug: str) -> None:
    with session_scope() as s:
        c = s.exec(select(Competitor).where(Competitor.slug == slug)).first()
        if c and c.url:
            await asyncio.wait_for(check_competitor(s, c), timeout=CHECK_TIMEOUT)


async def _watch_loop() -> None:
    while True:
        try:
            with session_scope() as s:
                now = utcnow()
                slugs = [c.slug for c in s.exec(select(Competitor)).all() if c.kind == "web" and c.url and (
                    is_local(c.url) or c.last_checked_at is None
                    or (now - _aware(c.last_checked_at)).total_seconds() >= REAL_SITE_INTERVAL_SECONDS)]
            for slug in slugs:
                try:
                    await _check_one(slug)
                except asyncio.TimeoutError:
                    emit("error", {"where": f"scan:{slug}", "message": f"check timed out after {CHECK_TIMEOUT}s"})
                except Exception as e:
                    log.exception("watcher check failed for %s", slug)
                    emit("error", {"where": f"scan:{slug}", "message": str(e)[:200]})
        except Exception:
            log.exception("watcher loop error")
        await asyncio.sleep(max(1.0, WATCH_INTERVAL_SECONDS))


async def start_watcher(app) -> None:
    global _watcher_task
    if _watcher_task is None or _watcher_task.done():
        _watcher_task = asyncio.create_task(_watch_loop())


async def stop_watcher() -> None:
    global _watcher_task
    if _watcher_task:
        _watcher_task.cancel()
        try:
            await _watcher_task
        except (asyncio.CancelledError, Exception):
            pass
        _watcher_task = None

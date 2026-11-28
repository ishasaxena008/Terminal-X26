"""WebSocket hub. Owner: Person 1.

    from app.events import emit
    emit("change_detected", change_out_dict)

`emit(type, payload)` is safe from sync code (threadpool routes), async code (watcher) and other threads.
Payloads are run through FastAPI's jsonable_encoder, so dicts, pydantic models and SQLModel rows all work.
Every event is also kept in `recent` (last 300), readable at GET /api/events/recent for debugging.
"""
import asyncio
import json
import logging
import time
from collections import deque
from datetime import datetime, timezone
from typing import Any, Callable

from fastapi import WebSocket, WebSocketDisconnect
from fastapi.encoders import jsonable_encoder

log = logging.getLogger("signalgrid.events")

_clients: set[WebSocket] = set()
_loop: asyncio.AbstractEventLoop | None = None
_queue: asyncio.Queue | None = None
_tasks: list[asyncio.Task] = []
_hooks: list[Callable[[str, Any], None]] = []
recent: deque = deque(maxlen=300)


def _iso(dt: datetime) -> str:
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt.isoformat() + "Z"


def encode(payload: Any) -> Any:
    return jsonable_encoder(payload, custom_encoder={datetime: _iso})


def add_hook(fn: Callable[[str, Any], None]) -> None:
    """Run fn(type, payload) after every emit (used by main.py for auto-highlight etc.)."""
    _hooks.append(fn)


def emit(type: str, payload: Any = None) -> None:
    msg = {"type": type, "payload": encode(payload if payload is not None else {})}
    recent.append({**msg, "ts": time.time()})
    _dispatch(msg)
    for h in list(_hooks):
        try:
            h(type, msg["payload"])
        except Exception:
            log.exception("event hook failed for %s", type)


def call_later(delay: float, fn: Callable[[], None]) -> None:
    """Run a sync fn on the event loop after `delay` seconds (thread-safe). Runs immediately if no loop."""
    if _loop is None or _loop.is_closed():
        fn()
        return

    def _safe():
        try:
            fn()
        except Exception:
            log.exception("call_later failed")

    _loop.call_soon_threadsafe(lambda: _loop.call_later(delay, _safe))


def _dispatch(msg: dict) -> None:
    if _loop is None or _queue is None or _loop.is_closed():
        return
    try:
        running = asyncio.get_running_loop()
    except RuntimeError:
        running = None
    if running is _loop:
        _queue.put_nowait(msg)
    else:
        _loop.call_soon_threadsafe(_queue.put_nowait, msg)


async def _send(ws: WebSocket, text: str) -> None:
    try:
        await asyncio.wait_for(ws.send_text(text), timeout=3)
    except Exception:
        _clients.discard(ws)


async def _broadcaster() -> None:
    while True:
        msg = await _queue.get()
        text = json.dumps(msg)
        if _clients:
            await asyncio.gather(*(_send(ws, text) for ws in list(_clients)))


async def _heartbeat() -> None:
    while True:
        await asyncio.sleep(20)
        emit("heartbeat", {"at": _iso(datetime.now(timezone.utc)), "clients": len(_clients)})


async def start() -> None:
    global _loop, _queue
    _loop = asyncio.get_running_loop()
    _queue = asyncio.Queue()
    _tasks[:] = [asyncio.create_task(_broadcaster()), asyncio.create_task(_heartbeat())]


async def stop() -> None:
    global _loop
    for t in _tasks:
        t.cancel()
    _tasks.clear()
    _loop = None


async def websocket_endpoint(ws: WebSocket) -> None:
    await ws.accept()
    _clients.add(ws)
    try:
        await ws.send_text(json.dumps({"type": "hello", "payload": {"clients": len(_clients)}}))
        while True:
            await ws.receive_text()   # ignore client messages; keeps the socket open
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        _clients.discard(ws)

"""SignalGrid backend entrypoint. Owner: Person 1.

    cd backend && python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
"""
import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlmodel import select

from . import engine, events, schemas, seed
from .config import PUBLIC_BACKEND_URL, WATCHER_ENABLED, env, SEED_DEMO
from .db import init_db, new_session
from .models import Competitor
from .routes.api import router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("signalgrid")

# ---------------- event hooks ----------------
_last_highlight: dict[str, float] = {}


def _auto_focus(type: str, payload) -> None:
    """High-severity change -> dashboard jumps to it with no voice command needed."""
    if type != "change_detected" or not isinstance(payload, dict) or payload.get("severity") != "high":
        return
    slug, product = payload.get("competitor_slug"), payload.get("product")
    now = time.time()
    if not product and now - _last_highlight.get(slug or "", 0) < 5:
        return   # don't jump away from the product cell for a follow-up fee change
    _last_highlight[slug or ""] = now
    name = payload.get("competitor_name") or slug
    events.emit("ui_action", {"action": "highlight", "params": {"competitor": slug, "product": product},
                              "toast": f"New: {payload.get('summary') or name}"})


def _grid_after_scan(type: str, payload) -> None:
    """After a scan with changes, push the fresh grid (engine may or may not emit prices_updated itself)."""
    if type != "scan_finished" or not isinstance(payload, dict) or not payload.get("changes"):
        return

    def push():
        with new_session() as s:
            events.emit("prices_updated", schemas.build_grid(s))
    events.call_later(0.3, push)


events.add_hook(_auto_focus)
events.add_hook(_grid_after_scan)


# ---------------- lifespan ----------------
@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    with new_session() as s:
        from . import business
        from .db import wipe_db
        if SEED_DEMO and s.exec(select(Competitor)).first() is None:
            log.info("empty DB - seeding demo data (SEED_DEMO=true)")
            seed.seed(s)
        elif not SEED_DEMO and business.load(s) is None and s.exec(select(Competitor)).first() is not None:
            log.info("demo data left over and no business set up - clearing it (SEED_DEMO=false)")
            wipe_db(s)
        business.load(s)
    await events.start()
    if WATCHER_ENABLED:
        try:
            await engine.start_watcher(app)
        except Exception:
            log.exception("engine.start_watcher failed (continuing without watcher)")
    yield
    try:
        await engine.stop_watcher()
    except Exception:
        log.exception("engine.stop_watcher failed")
    await events.stop()


app = FastAPI(title="SignalGrid", version="0.1.0", lifespan=lifespan)

_extra = [o.strip() for o in env("CORS_ORIGINS").split(",") if o.strip()]
if PUBLIC_BACKEND_URL:
    _extra.append(PUBLIC_BACKEND_URL.rstrip("/"))
app.add_middleware(
    CORSMiddleware,
    allow_origins=_extra,
    # localhost + any private LAN IP on any port, plus cloudflare tunnels
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|"
                       r"172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[a-z0-9-]+\.trycloudflare\.com)(:\d+)?",
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router, prefix="/api")
app.add_api_websocket_route("/ws", events.websocket_endpoint)


@app.get("/")
def root():
    return {"name": "SignalGrid", "docs": "/docs", "health": "/api/health", "ws": "/ws"}

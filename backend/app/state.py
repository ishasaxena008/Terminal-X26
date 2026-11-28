"""In-memory runtime state (not persisted). Owner: Person 1."""
import threading
from typing import Optional

_lock = threading.Lock()
hover: Optional[dict] = None        # latest HoverContext
prev_hover: Optional[dict] = None   # the one before it (for "compare these")
listening: bool = False
setup: dict = {"running": False, "steps": [], "error": None}   # progress of app/discover.py


def push_hover(ctx: dict) -> None:
    global hover, prev_hover
    with _lock:
        if hover and hover.get("element_id") == ctx.get("element_id"):
            hover = ctx
        else:
            prev_hover, hover = hover, ctx


def reset() -> None:
    global hover, prev_hover, listening
    with _lock:
        hover = prev_hover = None
        listening = False

"""Compatibility layer bridging `backend/app/brain/` with Person 1's core app.

Works seamlessly both when merged into SignalGrid's FastAPI/SQLModel backend
(`backend/app/models.py`, `backend/app/events.py`) and in standalone tests
before Person 1's core files are present.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable, TypeVar

try:
    from sqlmodel import select as _sqlmodel_select
except ImportError:  # pragma: no cover - standalone test env without sqlmodel
    _sqlmodel_select = None

try:
    from .. import models as _app_models
except (ImportError, ValueError):  # pragma: no cover
    _app_models = None

try:
    from .. import events as _app_events
except (ImportError, ValueError):  # pragma: no cover
    _app_events = None


T = TypeVar("T")

# Optional test hook for capturing emitted WebSocket events
_event_hook: Callable[[str, Any], None] | None = None

CANONICAL_PRODUCTS: list[str] = [
    "Latte",
    "Cappuccino",
    "Drip Coffee",
    "Cold Brew",
    "Matcha Latte",
    "Croissant",
    "Blueberry Muffin",
    "Breakfast Sandwich",
]

_PRODUCT_ALIASES: dict[str, str] = {
    "latte": "Latte",
    "caffe latte": "Latte",
    "café latte": "Latte",
    "cappuccino": "Cappuccino",
    "drip": "Drip Coffee",
    "drip coffee": "Drip Coffee",
    "brewed coffee": "Drip Coffee",
    "coffee": "Drip Coffee",
    "cold brew": "Cold Brew",
    "matcha": "Matcha Latte",
    "matcha latte": "Matcha Latte",
    "croissant": "Croissant",
    "butter croissant": "Croissant",
    "muffin": "Blueberry Muffin",
    "blueberry muffin": "Blueberry Muffin",
    "sandwich": "Breakfast Sandwich",
    "breakfast sandwich": "Breakfast Sandwich",
}


# ---------------------------------------------------------------------------
# Fallback dataclasses mirroring §C.5 (used ONLY when app.models is absent)
# ---------------------------------------------------------------------------


@dataclass
class _FallbackCompetitor:
    id: int | None = None
    name: str = ""
    slug: str = ""
    kind: str = "web"
    url: str | None = None
    phone: str | None = None
    distance_m: int | None = None
    last_checked_at: Any = None
    status: str = "ok"


@dataclass
class _FallbackSnapshot:
    id: int | None = None
    competitor_id: int = 0
    fetched_at: Any = None
    source: str = "httpx"
    content_hash: str = ""
    text: str = ""
    items: Any = field(default_factory=list)
    fees: Any = field(default_factory=list)
    policies: Any = field(default_factory=list)


@dataclass
class _FallbackItem:
    id: int | None = None
    competitor_id: int | None = None
    product: str = ""
    price: float = 0.0
    size_oz: float | None = None
    source: str = "web"
    observed_at: Any = None


@dataclass
class _FallbackOurMenuItem:
    id: int | None = None
    product: str = ""
    price: float = 0.0
    size_oz: float | None = None


@dataclass
class _FallbackChange:
    id: int | None = None
    competitor_id: int = 0
    detected_at: Any = None
    kind: str = "price_down"
    product: str | None = None
    before: Any = None
    after: Any = None
    pct: float | None = None
    severity: str = "medium"
    summary: str = ""


@dataclass
class _FallbackSignal:
    id: int | None = None
    competitor_id: int | None = None
    type: str = "news"
    headline: str = ""
    url: str | None = None
    source: str = ""
    at: Any = None
    demo: bool = False


@dataclass
class _FallbackThreat:
    competitor_id: int = 0
    score: int = 0
    prev_score: int = 0
    reason: str = ""
    updated_at: Any = None
    id: int | None = None


@dataclass
class _FallbackInsight:
    id: int | None = None
    change_id: int = 0
    text: str = ""
    connection: str | None = None
    sources: Any = field(default_factory=list)
    created_at: Any = None


@dataclass
class _FallbackAction:
    id: int | None = None
    insight_id: int = 0
    kind: str = "hold"
    label: str = ""
    status: str = "suggested"
    draft: Any = None


@dataclass
class _FallbackMention:
    id: int | None = None
    entity: str = ""
    source: str = "listen"
    first_seen: Any = None


@dataclass
class _FallbackResearchCard:
    id: int | None = None
    mention_id: int = 0
    name: str = ""
    status: str = "ready"
    summary: str = ""
    distance_m: int | None = None
    prices: Any = field(default_factory=list)
    news: Any = field(default_factory=list)
    threat_estimate: int | None = None
    created_at: Any = None


_FALLBACK_MODELS: dict[str, type] = {
    "Competitor": _FallbackCompetitor,
    "Snapshot": _FallbackSnapshot,
    "Item": _FallbackItem,
    "OurMenuItem": _FallbackOurMenuItem,
    "Change": _FallbackChange,
    "Signal": _FallbackSignal,
    "Threat": _FallbackThreat,
    "Insight": _FallbackInsight,
    "Action": _FallbackAction,
    "Mention": _FallbackMention,
    "ResearchCard": _FallbackResearchCard,
}


def get_model(name: str) -> type:
    """Resolve a SQLModel class from Person 1's `app.models`, or fallback."""
    if _app_models is not None and hasattr(_app_models, name):
        return getattr(_app_models, name)
    return _FALLBACK_MODELS[name]


# ---------------------------------------------------------------------------
# Event bus bridge
# ---------------------------------------------------------------------------


def set_event_hook(hook: Callable[[str, Any], None] | None) -> None:
    """Register or clear a hook for unit tests to inspect emitted WS events."""
    global _event_hook
    _event_hook = hook


def emit_event(event_type: str, payload: Any) -> None:
    """Emit a WebSocket event through Person 1's `events.emit`, safely."""
    safe_payload = to_jsonable(payload)
    if _event_hook is not None:
        _event_hook(event_type, safe_payload)
    if _app_events is not None and hasattr(_app_events, "emit"):
        try:
            _app_events.emit(event_type, safe_payload)
        except Exception:
            # Never let WS broadcast failures crash business logic
            pass


# ---------------------------------------------------------------------------
# DB session helpers (compatible with SQLModel, SQLAlchemy, and test sessions)
# ---------------------------------------------------------------------------


def query_all(session: Any, model_cls: type[T]) -> list[T]:
    """Fetch all rows of `model_cls` regardless of session implementation."""
    if session is None:
        return []
    if hasattr(session, "all_of"):
        return list(session.all_of(model_cls))
    if _sqlmodel_select is not None and hasattr(session, "exec"):
        return list(session.exec(_sqlmodel_select(model_cls)).all())
    if hasattr(session, "query"):
        return list(session.query(model_cls).all())
    if hasattr(session, "execute") and _sqlmodel_select is not None:
        return list(session.execute(_sqlmodel_select(model_cls)).scalars().all())
    return []


def get_by_id(session: Any, model_cls: type[T], obj_id: Any) -> T | None:
    """Fetch a single row by primary key."""
    if session is None or obj_id is None:
        return None
    if hasattr(session, "get"):
        try:
            return session.get(model_cls, obj_id)
        except Exception:
            pass
    for row in query_all(session, model_cls):
        if getattr(row, "id", None) == obj_id:
            return row
    return None


def save_obj(
    session: Any,
    obj: T,
    *,
    commit: bool = True,
    refresh: bool = True,
) -> T:
    """Persist an object via SQLModel/SQLAlchemy or in-memory test session."""
    if session is None:
        return obj
    session.add(obj)
    if commit:
        session.commit()
    elif hasattr(session, "flush"):
        session.flush()
    if refresh and hasattr(session, "refresh"):
        try:
            session.refresh(obj)
        except Exception:
            pass
    return obj


# ---------------------------------------------------------------------------
# Field conversion helpers (datetime, JSON columns, product normalization)
# ---------------------------------------------------------------------------


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso_utc(dt: datetime | str | None = None) -> str:
    """Return an ISO 8601 UTC timestamp string."""
    if dt is None:
        dt = utc_now()
    if isinstance(dt, str):
        parsed = parse_dt(dt)
        if parsed is None:
            return dt
        dt = parsed
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_dt(val: Any) -> datetime | None:
    """Parse a datetime or ISO 8601 string into an aware UTC datetime."""
    if val is None:
        return None
    if isinstance(val, datetime):
        if val.tzinfo is None:
            return val.replace(tzinfo=timezone.utc)
        return val.astimezone(timezone.utc)
    if isinstance(val, str):
        raw = val.strip()
        if not raw:
            return None
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        try:
            parsed = datetime.fromisoformat(raw)
            if parsed.tzinfo is None:
                return parsed.replace(tzinfo=timezone.utc)
            return parsed.astimezone(timezone.utc)
        except ValueError:
            return None
    return None


def _field_expects_str(model_cls: type, field_name: str) -> bool:
    """Inspect a SQLModel / Pydantic / dataclass field to see if it stores str."""
    # Pydantic v2 / SQLModel
    model_fields = getattr(model_cls, "model_fields", None)
    if isinstance(model_fields, dict) and field_name in model_fields:
        ann = model_fields[field_name].annotation
        return _annotation_is_str(ann)
    # Pydantic v1 fallback
    legacy_fields = getattr(model_cls, "__fields__", None)
    if isinstance(legacy_fields, dict) and field_name in legacy_fields:
        return _annotation_is_str(legacy_fields[field_name].outer_type_)
    # Plain annotations
    annotations = getattr(model_cls, "__annotations__", {})
    if field_name in annotations:
        return _annotation_is_str(annotations[field_name])
    return False


def _annotation_is_str(ann: Any) -> bool:
    if ann is str:
        return True
    text = str(ann)
    if text in ("str", "<class 'str'>", "str | None", "typing.Optional[str]"):
        return True
    if "datetime" in text or "dict" in text or "list" in text or "Any" in text:
        return False
    return "str" in text and "None" in text


def format_dt_for_model(model_cls: type, field_name: str, dt: datetime | None = None) -> Any:
    """Return ISO string if the model field is `str`, otherwise UTC `datetime`."""
    dt = dt or utc_now()
    if _field_expects_str(model_cls, field_name):
        return iso_utc(dt)
    return dt


def format_json_for_model(model_cls: type, field_name: str, value: Any) -> Any:
    """Return JSON string if the model field is `str`, otherwise native Python."""
    if value is None:
        return None
    if _field_expects_str(model_cls, field_name):
        return json.dumps(value)
    return value


def load_json_field(val: Any, default: Any = None) -> Any:
    """Read a JSON field regardless of whether SQLite stored str or dict/list."""
    if val is None:
        return default
    if isinstance(val, (dict, list)):
        return val
    if isinstance(val, str):
        raw = val.strip()
        if not raw:
            return default
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return default
    return default


def parse_float(val: Any) -> float | None:
    """Extract a float price/number from float, int, or string like '$3.95'."""
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str):
        match = re.search(r"-?\d+(?:\.\d+)?", val.replace(",", ""))
        if match:
            try:
                return float(match.group(0))
            except ValueError:
                return None
    return None


def normalize_product(name: str | None) -> str | None:
    """Normalize a product name to the canonical list in §C.9."""
    if not name:
        return None
    cleaned = re.sub(r"\([^)]*\)", "", name).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    key = cleaned.lower()
    if key in _PRODUCT_ALIASES:
        return _PRODUCT_ALIASES[key]
    for canonical in CANONICAL_PRODUCTS:
        if canonical.lower() == key:
            return canonical
    for alias, canonical in _PRODUCT_ALIASES.items():
        if alias in key:
            return canonical
    return cleaned


def slugify(text: str) -> str:
    """Turn a business name into a URL-safe slug."""
    s = text.lower().strip()
    s = s.replace("é", "e").replace("è", "e").replace("'", "").replace("’", "")
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-")


def to_jsonable(obj: Any) -> Any:
    """Recursively convert datetimes and models into JSON-serializable values."""
    if obj is None or isinstance(obj, (str, int, float, bool)):
        return obj
    if isinstance(obj, datetime):
        return iso_utc(obj)
    if isinstance(obj, dict):
        return {str(k): to_jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple, set)):
        return [to_jsonable(v) for v in obj]
    if hasattr(obj, "model_dump"):
        return to_jsonable(obj.model_dump())
    if hasattr(obj, "dict") and callable(obj.dict):
        return to_jsonable(obj.dict())
    if hasattr(obj, "__dict__"):
        return to_jsonable(
            {k: v for k, v in vars(obj).items() if not k.startswith("_")}
        )
    return str(obj)

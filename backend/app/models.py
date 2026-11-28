"""Data model (CONTRACT §C.5). Owner: Person 1.

Timestamps are timezone-aware UTC (use `utcnow()`, never datetime.utcnow()); schemas.iso() renders "...Z".
JSON columns: REASSIGN the value (x.items = [...]) instead of mutating in place, or the change is not saved.
"""
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import JSON, Column
from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    """Timezone-aware UTC now. sqlmodel>=0.0.50 rejects naive datetimes, so ALWAYS use this."""
    return datetime.now(timezone.utc)


def _json_list():
    return Field(default_factory=list, sa_column=Column(JSON, nullable=False))


class Competitor(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    slug: str = Field(unique=True, index=True)
    kind: str = "web"                       # web | phone | seeded
    url: Optional[str] = None
    phone: Optional[str] = None
    distance_m: Optional[int] = None
    last_checked_at: Optional[datetime] = None
    status: str = "ok"                      # ok | error | checking


class Snapshot(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    competitor_id: int = Field(index=True)
    fetched_at: datetime = Field(default_factory=utcnow)
    source: str = "httpx"                   # nimble | httpx | playwright | seed
    content_hash: str = ""
    text: str = ""
    items: list[Any] = _json_list()         # [{product, price, size_oz, unit}]
    fees: list[Any] = _json_list()          # [str]
    policies: list[Any] = _json_list()      # [str]


class Item(SQLModel, table=True):
    """One observed price. competitor_id None = us.
    Engine: add one Item per extracted item whenever you save a NEW snapshot (feeds /history)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    competitor_id: Optional[int] = Field(default=None, index=True)
    product: str = Field(index=True)
    price: float
    size_oz: Optional[float] = None
    source: str = "web"                     # web | phone | seed | us
    observed_at: datetime = Field(default_factory=utcnow)


class OurMenuItem(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    product: str = Field(unique=True)
    price: float
    size_oz: Optional[float] = None


class Change(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    competitor_id: int = Field(index=True)
    detected_at: datetime = Field(default_factory=utcnow)
    kind: str                               # price_down|price_up|item_added|item_removed|shrinkflation|fee_added|fee_removed|policy_changed
    product: Optional[str] = None
    before: Optional[float] = None
    after: Optional[float] = None
    pct: Optional[float] = None
    severity: str = "low"                   # low | medium | high
    summary: str = ""


class Signal(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    competitor_id: Optional[int] = Field(default=None, index=True)
    type: str                               # news | opening | review | hiring
    headline: str
    url: Optional[str] = None
    source: str = "demo"
    at: datetime = Field(default_factory=utcnow)
    demo: bool = False


class Threat(SQLModel, table=True):
    competitor_id: int = Field(primary_key=True)
    score: int = 0
    prev_score: int = 0
    reason: str = ""
    updated_at: datetime = Field(default_factory=utcnow)
    history: list[Any] = _json_list()       # recent scores, oldest first -> ThreatOut.sparkline


class Insight(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    change_id: int = Field(index=True)
    text: str
    connection: Optional[str] = None
    sources: list[Any] = _json_list()       # [{type, id, label}]
    created_at: datetime = Field(default_factory=utcnow)


class Action(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    insight_id: int = Field(index=True)
    kind: str                               # match | promo | hold
    label: str
    status: str = "suggested"               # suggested | awaiting_approval | approved | dismissed
    draft: Optional[dict] = Field(default=None, sa_column=Column(JSON, nullable=True))
    created_at: datetime = Field(default_factory=utcnow)


class Mention(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    entity: str = Field(index=True)
    source: str = "listen"                  # listen | dictation | debug
    first_seen: datetime = Field(default_factory=utcnow)


class ResearchCard(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    mention_id: Optional[int] = None
    name: str = Field(index=True)
    status: str = "researching"             # researching | ready | not_found
    summary: str = ""
    distance_m: Optional[int] = None
    prices: list[Any] = _json_list()
    news: list[Any] = _json_list()          # [{headline, url, source}]
    threat_estimate: Optional[int] = None
    created_at: datetime = Field(default_factory=utcnow)


def push_threat_score(t: Threat, new_score: int, reason: str) -> Threat:
    """Helper for Person 3: update a Threat, keeping prev_score and the sparkline history."""
    t.prev_score = t.score if t.history else int(new_score)
    t.score = int(new_score)
    t.reason = reason
    t.updated_at = utcnow()
    t.history = (list(t.history or []) + [int(new_score)])[-12:]
    return t


class Business(SQLModel, table=True):
    """The owner's own business, set up from their website (see app/discover.py). One row."""
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    website: Optional[str] = None
    address: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    category: str = "cafe"                  # cafe | bakery | restaurant | bar | ... (OpenStreetMap-style)
    radius_m: int = 800
    created_at: datetime = Field(default_factory=utcnow)


class ContactRequest(SQLModel, table=True):
    """An email asking a competitor for prices they don't publish. Drafted automatically,
    sent only when the owner presses Send (see app/contact.py)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    competitor_id: int = Field(index=True)
    to_email: Optional[str] = None          # None = no address found
    subject: str = ""
    body: str = ""
    status: str = "draft"                   # no_email | draft | sent | failed | replied
    error: Optional[str] = None
    sent_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=utcnow)


class EmailAccount(SQLModel, table=True):
    """The owner's own email account for sending price requests (one row). Kept when the business
    changes. The password stays in the local database only and is never sent back to the browser."""
    id: Optional[int] = Field(default=None, primary_key=True)
    provider: str = "smtp"                  # smtp | brevo
    email: str
    display_name: Optional[str] = None
    smtp_host: Optional[str] = None
    smtp_port: int = 587
    smtp_user: Optional[str] = None
    secret: str = ""                        # app password, or Brevo API key
    verified_at: Optional[datetime] = None

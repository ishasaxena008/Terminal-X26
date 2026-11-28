"""Snapshot helpers. Person 2 owns this."""
from __future__ import annotations
import hashlib
import re


def normalize_text(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip().lower()


def content_hash(text: str) -> str:
    return hashlib.sha256(normalize_text(text).encode("utf-8")).hexdigest()


def is_duplicate(last_hash: str | None, text: str) -> bool:
    """True if page text is unchanged since the last snapshot (skip saving)."""
    return last_hash is not None and last_hash == content_hash(text)

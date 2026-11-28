"""Anthropic Claude wrapper for Person 3 (`backend/app/brain/`).

Rules from the SignalGrid spec:
- Use the Anthropic SDK with `ANTHROPIC_MODEL` (default `claude-haiku-5-5`).
- Enforce a strict 6-second timeout.
- Every caller has a deterministic template fallback when no key is set,
  the SDK is unavailable, or the call times out / errors.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any

DEFAULT_MODEL = "claude-haiku-5-5"
DEFAULT_TIMEOUT_SECONDS = 6.0

try:
    import anthropic as _anthropic
except ImportError:  # pragma: no cover - optional in offline unit tests
    _anthropic = None


def get_model_name() -> str:
    return os.getenv("ANTHROPIC_MODEL", "").strip() or DEFAULT_MODEL


def is_llm_available() -> bool:
    return bool(os.getenv("ANTHROPIC_API_KEY", "").strip()) and _anthropic is not None


def _get_client(timeout: float = DEFAULT_TIMEOUT_SECONDS) -> Any | None:
    api_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    if not api_key or _anthropic is None:
        return None
    try:
        return _anthropic.Anthropic(api_key=api_key, timeout=timeout, max_retries=0)
    except Exception:
        return None


def call_claude_text(
    system_prompt: str,
    user_prompt: str,
    *,
    max_tokens: int = 300,
    temperature: float = 0.2,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
) -> str | None:
    """Call Claude and return plain text, or None on any failure / missing key."""
    client = _get_client(timeout=timeout)
    if client is None:
        return None
    try:
        resp = client.messages.create(
            model=get_model_name(),
            max_tokens=max_tokens,
            temperature=temperature,
            system=system_prompt,
            messages=[{"role": "user", "content": user_prompt}],
            timeout=timeout,
        )
        parts: list[str] = []
        for block in getattr(resp, "content", []) or []:
            text = getattr(block, "text", None)
            if isinstance(text, str):
                parts.append(text)
        result = "".join(parts).strip()
        return result or None
    except Exception:
        return None


def _extract_json_block(raw: str) -> Any | None:
    """Parse JSON from raw LLM text, tolerating fenced ```json blocks."""
    cleaned = raw.strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence:
        cleaned = fence.group(1).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass
    # Try locating first JSON object or array
    obj_match = re.search(r"(\{[\s\S]*\}|\[[\s\S]*\])", cleaned)
    if obj_match:
        try:
            return json.loads(obj_match.group(1))
        except json.JSONDecodeError:
            return None
    return None


def call_claude_json(
    system_prompt: str,
    user_prompt: str,
    *,
    max_tokens: int = 450,
    temperature: float = 0.1,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
) -> dict[str, Any] | None:
    """Call Claude and parse a JSON object response, or return None on failure."""
    raw = call_claude_text(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        max_tokens=max_tokens,
        temperature=temperature,
        timeout=timeout,
    )
    if not raw:
        return None
    parsed = _extract_json_block(raw)
    if isinstance(parsed, dict):
        return parsed
    return None


def limit_sentences(text: str, max_sentences: int) -> str:
    """Trim text cleanly to at most `max_sentences` sentences."""
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        return ""
    # Split on sentence-ending punctuation followed by whitespace, avoiding decimals like $3.95
    sentences = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"'“])", cleaned)
    trimmed = " ".join(s.strip() for s in sentences[:max_sentences] if s.strip())
    return trimmed

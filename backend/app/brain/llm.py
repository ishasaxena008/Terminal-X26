"""LLM helper for the brain (`backend/app/brain/`).

Function names say "claude" for history, but every call goes through the shared Google Gemini
wrapper `app.llm` (the project uses Gemini, not Anthropic). Every caller keeps a deterministic
template fallback: these return None when there is no key, or on timeout / error.
"""

from __future__ import annotations

import json
import re
from typing import Any

from .. import llm as _llm

DEFAULT_TIMEOUT_SECONDS = 10.0


def get_model_name() -> str:
    return _llm.model_name()


def is_llm_available() -> bool:
    return _llm.available()


def call_claude_text(
    system_prompt: str,
    user_prompt: str,
    *,
    max_tokens: int = 300,
    temperature: float = 0.2,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    json_mode: bool = False,
) -> str | None:
    """Return plain text from Gemini, or None on any failure / missing key."""
    return _llm.generate(user_prompt, system=system_prompt, json_mode=json_mode,
                         temperature=temperature, timeout=timeout, max_tokens=max_tokens)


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
        json_mode=True,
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

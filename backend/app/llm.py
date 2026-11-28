"""Shared LLM helper: Google Gemini (we are NOT using Anthropic). Owner: Person 1.

Persons 2, 3 and 6: call these instead of using an SDK directly. Both return None on ANY failure
(no key, timeout, bad JSON, network), so always keep a template fallback:

    from app import llm
    out = llm.generate_json(prompt, system="...", schema_hint='{"items":[{"product":str,"price":float}]}')
    if out is None:
        out = template_fallback()

    text = llm.generate(prompt)                      # plain text or None
    out = await llm.agenerate_json(prompt, ...)      # async versions run in a thread

Env: GEMINI_API_KEY, GEMINI_MODEL (default gemini-2.5-flash), LLM_TIMEOUT_SECONDS (default 6).
"""
import asyncio
import json
import logging
import re
from typing import Any, Optional

from .config import env

log = logging.getLogger("signalgrid.llm")
_client = None
_client_failed = False


def model_name() -> str:
    return env("GEMINI_MODEL", "gemini-2.5-flash")


def available() -> bool:
    return bool(env("GEMINI_API_KEY") or env("GOOGLE_API_KEY")) and not _client_failed


def _get_client(timeout_s: float):
    global _client, _client_failed
    if _client is not None:
        return _client
    try:
        from google import genai
        from google.genai import types
        _client = genai.Client(
            api_key=env("GEMINI_API_KEY") or env("GOOGLE_API_KEY"),
            http_options=types.HttpOptions(timeout=int(timeout_s * 1000)),
        )
        return _client
    except Exception as e:  # package missing or bad key format
        log.warning("Gemini client unavailable: %s", e)
        _client_failed = True
        return None


def generate(prompt: str, *, system: Optional[str] = None, json_mode: bool = False,
             temperature: float = 0.2, timeout: Optional[float] = None, max_tokens: int = 800) -> Optional[str]:
    if not available():
        return None
    timeout = timeout or float(env("LLM_TIMEOUT_SECONDS", "6"))
    client = _get_client(timeout)
    if client is None:
        return None
    try:
        from google.genai import types
        cfg: dict[str, Any] = dict(temperature=temperature, max_output_tokens=max_tokens)
        if system:
            cfg["system_instruction"] = system
        if json_mode:
            cfg["response_mime_type"] = "application/json"
        try:  # no "thinking" on flash models = much faster
            config = types.GenerateContentConfig(**cfg, thinking_config=types.ThinkingConfig(thinking_budget=0))
        except Exception:
            config = types.GenerateContentConfig(**cfg)
        resp = client.models.generate_content(model=model_name(), contents=prompt, config=config)
        return (resp.text or "").strip() or None
    except Exception as e:
        log.warning("Gemini call failed (%s): %s", model_name(), e)
        return None


def _parse_json(text: str) -> Optional[Any]:
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
    try:
        return json.loads(text)
    except Exception:
        m = re.search(r"(\{.*\}|\[.*\])", text, re.S)
        if m:
            try:
                return json.loads(m.group(1))
            except Exception:
                return None
    return None


def generate_json(prompt: str, *, system: Optional[str] = None, schema_hint: Optional[str] = None,
                  temperature: float = 0.1, timeout: Optional[float] = None, max_tokens: int = 1200) -> Optional[Any]:
    """Ask for JSON. `schema_hint` is a short description of the exact JSON shape you want."""
    sys = (system or "") + "\nReply with ONLY valid JSON, no prose."
    if schema_hint:
        sys += f"\nThe JSON must match exactly this shape: {schema_hint}"
    out = generate(prompt, system=sys.strip(), json_mode=True, temperature=temperature, timeout=timeout,
                   max_tokens=max_tokens)
    return _parse_json(out) if out else None


async def agenerate(prompt: str, **kw) -> Optional[str]:
    return await asyncio.to_thread(generate, prompt, **kw)


async def agenerate_json(prompt: str, **kw) -> Optional[Any]:
    return await asyncio.to_thread(generate_json, prompt, **kw)

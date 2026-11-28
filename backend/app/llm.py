"""Shared LLM helper: Google Gemini (we are NOT using Anthropic). Owner: Person 1.

Persons 2, 3 and 6: call these instead of using an SDK directly. Both return None on ANY failure
(no key, timeout, bad JSON, network), so always keep a template fallback:

    from app import llm
    out = llm.generate_json(prompt, system="...", schema_hint='{"items":[{"product":str,"price":float}]}')
    if out is None:
        out = template_fallback()

    text = llm.generate(prompt)                      # plain text or None
    out = await llm.agenerate_json(prompt, ...)      # async versions run in a thread

Env: GEMINI_API_KEY, GEMINI_MODEL (default gemini-3.5-flash-lite), LLM_TIMEOUT_SECONDS (default 10).
New AI Studio keys can't use gemini-2.5-flash (404). Gemini rejects request deadlines under 10s, so the
deadline sent to Google is at least 10s; a shorter `timeout` on the async helpers still returns None early.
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
MIN_DEADLINE_S = 10.0   # Gemini API: "Minimum allowed deadline is 10s"


def model_name() -> str:
    return env("GEMINI_MODEL", "gemini-3.5-flash-lite")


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
            http_options=types.HttpOptions(timeout=int(max(timeout_s, MIN_DEADLINE_S) * 1000)),
        )
        return _client
    except Exception as e:  # package missing or bad key format
        log.warning("Gemini client unavailable: %s", e)
        _client_failed = True
        return None


def _default_timeout() -> float:
    return float(env("LLM_TIMEOUT_SECONDS", "10"))


def _config(types, cfg: dict, *, thinking: bool):
    """Keep "thinking" as low as the model allows (much faster). Gemini 2.x: thinking_budget=0.
    Gemini 3.x rejects thinking_budget=0 (400 INVALID_ARGUMENT) and takes thinking_level instead."""
    if thinking:
        try:
            if model_name().startswith("gemini-2"):
                tc = types.ThinkingConfig(thinking_budget=0)
            else:
                tc = types.ThinkingConfig(thinking_level="minimal")
            return types.GenerateContentConfig(**cfg, thinking_config=tc)
        except Exception:  # older google-genai without these fields
            pass
    return types.GenerateContentConfig(**cfg)


def generate(prompt: str, *, system: Optional[str] = None, json_mode: bool = False,
             temperature: float = 0.2, timeout: Optional[float] = None, max_tokens: int = 800) -> Optional[str]:
    if not available():
        return None
    timeout = timeout or _default_timeout()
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
        try:
            resp = client.models.generate_content(model=model_name(), contents=prompt,
                                                  config=_config(types, cfg, thinking=True))
        except Exception as e:
            if "INVALID_ARGUMENT" not in str(e):
                raise
            # some models reject the thinking setting: retry once without it
            resp = client.models.generate_content(model=model_name(), contents=prompt,
                                                  config=_config(types, cfg, thinking=False))
        return (resp.text or "").strip() or None
    except Exception as e:
        log.warning("Gemini call failed (%s): %s", model_name(), e)
        return None


def generate_grounded(prompt: str, *, system: Optional[str] = None, temperature: float = 0.3,
                      timeout: Optional[float] = None, max_tokens: int = 900) -> Optional[dict]:
    """Like generate(), but Gemini may run Google Search first. Returns
    {"text": str, "sources": [{"title": str, "url": str}]} or None on any failure.
    Search results come from Google, so `sources` are real pages (Gemini picks them, we only pass them on)."""
    if not available():
        return None
    timeout = timeout or max(_default_timeout(), 20.0)   # a search round-trip takes longer
    client = _get_client(timeout)
    if client is None:
        return None
    try:
        from google.genai import types
        cfg: dict[str, Any] = dict(temperature=temperature, max_output_tokens=max_tokens,
                                   tools=[types.Tool(google_search=types.GoogleSearch())],
                                   http_options=types.HttpOptions(timeout=int(max(timeout, MIN_DEADLINE_S) * 1000)))
        if system:
            cfg["system_instruction"] = system
        try:
            resp = client.models.generate_content(model=model_name(), contents=prompt,
                                                  config=_config(types, cfg, thinking=True))
        except Exception as e:
            if "INVALID_ARGUMENT" not in str(e):
                raise
            resp = client.models.generate_content(model=model_name(), contents=prompt,
                                                  config=_config(types, cfg, thinking=False))
        text = (resp.text or "").strip()
        if not text:
            return None
        sources: list[dict] = []
        seen: set[str] = set()
        for cand in resp.candidates or []:
            gm = getattr(cand, "grounding_metadata", None)
            for ch in (getattr(gm, "grounding_chunks", None) or []):
                web = getattr(ch, "web", None)
                url = getattr(web, "uri", None)
                if url and url not in seen:
                    seen.add(url)
                    sources.append({"title": getattr(web, "title", None) or url, "url": url})
        return {"text": text, "sources": sources[:6]}
    except Exception as e:
        log.warning("Gemini grounded call failed (%s): %s", model_name(), e)
        return None


async def agenerate_grounded(prompt: str, **kw) -> Optional[dict]:
    limit = kw.get("timeout") or max(_default_timeout(), 20.0)
    try:
        return await asyncio.wait_for(asyncio.to_thread(generate_grounded, prompt, **kw), timeout=limit + 2)
    except asyncio.TimeoutError:
        log.warning("Gemini grounded call timed out after %ss", limit)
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


async def _in_thread(fn, prompt: str, kw: dict):
    # Google needs a deadline of at least 10s, so a shorter caller timeout is enforced here instead.
    limit = kw.get("timeout") or _default_timeout()
    try:
        return await asyncio.wait_for(asyncio.to_thread(fn, prompt, **kw), timeout=limit)
    except asyncio.TimeoutError:
        log.warning("Gemini call timed out after %ss (%s)", limit, model_name())
        return None


async def agenerate(prompt: str, **kw) -> Optional[str]:
    return await _in_thread(generate, prompt, kw)


async def agenerate_json(prompt: str, **kw) -> Optional[Any]:
    return await _in_thread(generate_json, prompt, kw)

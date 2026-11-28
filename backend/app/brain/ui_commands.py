"""Voice-driven UI command parser (§B Person 3, Task 4).

Regex handles all demo lines and common spoken commands first (zero latency,
works offline). Claude is called ONLY for unrecognized commands.
Emits WS event `ui_action` and returns `UiAction {action, params, toast}`.
"""

from __future__ import annotations

import json
import re
from typing import Any

from .compat import CANONICAL_PRODUCTS, emit_event, slugify
from .llm import call_claude_json

ALLOWED_ACTIONS = frozenset(
    {"filter", "zoom", "compare", "open", "back", "fullscreen", "highlight"}
)

# Canonical demo competitors so voice transcripts normalize cleanly
_KNOWN_COMPETITORS: list[tuple[str, str, str]] = [
    ("daily grind", "daily-grind", "Daily Grind"),
    ("bean there cafe", "bean-there", "Bean There Café"),
    ("bean there café", "bean-there", "Bean There Café"),
    ("bean there", "bean-there", "Bean There Café"),
    ("joe's bakery", "joes-bakery", "Joe's Bakery"),
    ("joes bakery", "joes-bakery", "Joe's Bakery"),
    ("joe bakery", "joes-bakery", "Joe's Bakery"),
    ("starbucks", "starbucks", "Starbucks"),
    ("pilot coffee", "pilot-coffee", "Pilot Coffee"),
    ("corner bean", "corner-bean", "Corner Bean"),
]


def _extract_competitor(text: str) -> tuple[str, str] | None:
    """Return `(slug, display_name)` if a known competitor is mentioned."""
    lower = text.lower()
    for pattern, slug, display in _KNOWN_COMPETITORS:
        if pattern in lower:
            return slug, display
    return None


def _extract_product(text: str) -> str | None:
    lower = text.lower()
    for prod in CANONICAL_PRODUCTS:
        if prod.lower() in lower:
            return prod
    for kw, canonical in (
        ("latte", "Latte"),
        ("cappuccino", "Cappuccino"),
        ("drip", "Drip Coffee"),
        ("cold brew", "Cold Brew"),
        ("matcha", "Matcha Latte"),
        ("croissant", "Croissant"),
        ("muffin", "Blueberry Muffin"),
        ("sandwich", "Breakfast Sandwich"),
    ):
        if re.search(rf"\b{re.escape(kw)}s?\b", lower):
            return canonical
    return None


def _extract_days(text: str) -> tuple[int, str] | None:
    """Parse timeframe expressions like 'last month', 'past 2 weeks', '7 days'."""
    lower = text.lower()
    if re.search(r"\b(last|past|over\s+the\s+last|over\s+the\s+past)\s+(?:1\s+)?month\b", lower) or "30 days" in lower:
        return 30, "last 30 days"
    if re.search(r"\b(last|past|over\s+the\s+last|over\s+the\s+past)\s+(?:1\s+)?week\b", lower) or "7 days" in lower:
        return 7, "last 7 days"
    if re.search(r"\b(last|past)\s+(?:two|2)\s+weeks\b", lower) or "14 days" in lower:
        return 14, "last 14 days"
    if re.search(r"\b(last|past)\s+(?:three|3)\s+months\b", lower) or "90 days" in lower:
        return 90, "last 90 days"
    if re.search(r"\b(today|last\s+24\s+hours|past\s+24\s+hours|last\s+day|overnight)\b", lower):
        return 1, "last 24 hours"

    num_match = re.search(r"\b(\d+)\s*(day|days|week|weeks|month|months)\b", lower)
    if num_match:
        n = int(num_match.group(1))
        unit = num_match.group(2)
        if unit.startswith("week"):
            days = n * 7
            return days, f"last {days} days"
        if unit.startswith("month"):
            days = n * 30
            return days, f"last {days} days"
        return n, f"last {n} days"
    return None


def _regex_parse(text: str) -> dict[str, Any] | None:
    """Fast deterministic regex parser covering all demo lines & common commands."""
    raw = (text or "").strip()
    lower = raw.lower()
    if not lower:
        return None

    # 1. Back / previous view
    if re.match(
        r"^(please\s+)?(go\s+back|back|previous(\s+view)?|undo(\s+view)?|return|exit\s+view|reset\s+view)\b",
        lower,
    ):
        return {
            "action": "back",
            "params": {},
            "toast": "Back to previous view",
        }

    # 2. Full screen / exit full screen
    if re.search(r"\b(full\s*-?\s*screen|maximize|expand)\b", lower):
        enabled = not bool(re.search(r"\b(exit|leave|close|off|un)\s*full\s*-?\s*screen\b", lower))
        target = "timeline" if any(w in lower for w in ("chart", "timeline", "graph")) else "grid" if "grid" in lower else "timeline"
        label = "Timeline chart" if target == "timeline" else "Price grid"
        return {
            "action": "fullscreen",
            "params": {"target": target, "enabled": enabled},
            "toast": f"Full screen · {label}" if enabled else f"Exited full screen · {label}",
        }

    # 3. Compare these / compare X and Y
    if re.search(r"\bcompare\b", lower):
        if re.search(r"\bcompare\s+(these|them|those|both|the\s+two)\b", lower) or lower == "compare":
            return {
                "action": "compare",
                "params": {"use_hover": True},
                "toast": "Comparing selected items",
            }
        # Named competitor comparison ("compare Daily Grind and Bean There")
        found: list[tuple[str, str]] = []
        seen_slugs: set[str] = set()
        for pat, slug, disp in _KNOWN_COMPETITORS:
            if pat in lower and slug not in seen_slugs:
                seen_slugs.add(slug)
                found.append((slug, disp))
        product = _extract_product(raw)
        if len(found) >= 2:
            params: dict[str, Any] = {"competitors": [f[0] for f in found[:2]]}
            if product:
                params["product"] = product
            return {
                "action": "compare",
                "params": params,
                "toast": f"Comparing {found[0][1]} vs {found[1][1]}",
            }
        return {
            "action": "compare",
            "params": {"use_hover": True, **({"product": product} if product else {})},
            "toast": "Comparing selected items",
        }

    comp = _extract_competitor(raw)
    product = _extract_product(raw)
    timeframe = _extract_days(raw)

    # 4. Highlight / focus
    if re.search(r"\b(highlight|focus(\s+on)?|jump\s+to|point\s+to)\b", lower):
        params = {}
        parts = []
        if comp:
            params["competitor"] = comp[0]
            parts.append(comp[1])
        if product:
            params["product"] = product
            parts.append(product)
        if parts:
            return {
                "action": "highlight",
                "params": params,
                "toast": f"Highlighting {' · '.join(parts)}",
            }

    # 5. Show me <competitor> [over the last <timeframe>] / Filter by <competitor/product>
    if re.search(r"\b(show(\s+me)?|filter(\s+by|\s+to)?|only\s+show|view)\b", lower):
        # Check for "show all" / clear filter
        if re.search(r"\b(show\s+all|all\s+competitors|clear\s+filter|everyone)\b", lower):
            return {
                "action": "filter",
                "params": {"competitor": None, "product": None},
                "toast": "Showing all competitors",
            }

        # Fallback extraction for unknown competitor name in "show me <Name> over the last ..."
        comp_slug: str | None = comp[0] if comp else None
        comp_name: str | None = comp[1] if comp else None
        if comp_slug is None and product is None:
            m = re.search(
                r"\b(?:show(?:\s+me)?|filter(?:\s+by|\s+to)?)\s+([A-Za-z0-9'’\-\s]{2,40}?)(?:\s+(?:over|for|in|from|during)\b|$)",
                raw,
                re.IGNORECASE,
            )
            if m:
                candidate = m.group(1).strip(" .?!")
                if candidate.lower() not in ("the chart", "the timeline", "the grid", "alerts", "everything"):
                    comp_slug = slugify(candidate)
                    comp_name = candidate

        if comp_slug or product or timeframe:
            params = {}
            toast_parts: list[str] = []
            if comp_slug:
                params["competitor"] = comp_slug
                params["competitor_name"] = comp_name
                toast_parts.append(comp_name or comp_slug)
            if product:
                params["product"] = product
                toast_parts.append(product)
            if timeframe:
                params["days"] = timeframe[0]
                toast_parts.append(timeframe[1])

            action = "zoom" if (timeframe and not comp_slug and not product) else "filter"
            toast_prefix = "Zoomed to" if action == "zoom" else "Showing"
            return {
                "action": action,
                "params": params,
                "toast": f"{toast_prefix} {' · '.join(toast_parts)}",
            }

    # 6. Zoom to timeframe
    if re.search(r"\bzoom\b", lower) or (timeframe and not comp and not product):
        days, label = timeframe or (30, "last 30 days")
        params = {"days": days}
        if comp:
            params["competitor"] = comp[0]
        if product:
            params["product"] = product
        return {
            "action": "zoom",
            "params": params,
            "toast": f"Zoomed to {label}",
        }

    # 7. Open panel/section/competitor
    open_match = re.match(r"^(?:please\s+)?open\s+(?:the\s+)?(.+)$", lower)
    if open_match:
        target_raw = open_match.group(1).strip(" .?!")
        if comp:
            return {
                "action": "open",
                "params": {"target": "competitor", "competitor": comp[0]},
                "toast": f"Opening {comp[1]}",
            }
        return {
            "action": "open",
            "params": {"target": slugify(target_raw)},
            "toast": f"Opening {target_raw.title()}",
        }

    # 8. Bare competitor + timeframe without leading verb ("Daily Grind last month")
    if comp and timeframe:
        return {
            "action": "filter",
            "params": {"competitor": comp[0], "competitor_name": comp[1], "days": timeframe[0]},
            "toast": f"Showing {comp[1]} · {timeframe[1]}",
        }

    return None


def _claude_parse(text: str) -> dict[str, Any] | None:
    """Use Claude ONLY when regex does not match."""
    system_prompt = (
        "Convert a voice UI command for the SignalGrid café pricing dashboard into strict JSON:\n"
        '{"action": "filter"|"zoom"|"compare"|"open"|"back"|"fullscreen"|"highlight", '
        '"params": {...}, "toast": "Short toast text"}.\n'
        "Known competitor slugs: daily-grind, bean-there, joes-bakery, starbucks.\n"
        "Known products: Latte, Cappuccino, Drip Coffee, Cold Brew, Matcha Latte, Croissant, Blueberry Muffin, Breakfast Sandwich.\n"
        "Return ONLY valid JSON."
    )
    resp = call_claude_json(
        system_prompt=system_prompt,
        user_prompt=json.dumps({"command": text}),
        max_tokens=160,
    )
    if not resp:
        return None
    action = resp.get("action")
    params = resp.get("params")
    toast = resp.get("toast")
    if action not in ALLOWED_ACTIONS or not isinstance(params, dict) or not isinstance(toast, str):
        return None
    return {
        "action": action,
        "params": params,
        "toast": toast.strip() or f"UI: {action}",
    }


def parse_ui_command(text: str) -> dict[str, Any]:
    """Parse a spoken UI command into `UiAction {action, params, toast}` and emit `ui_action`."""
    result = _regex_parse(text)
    if result is None:
        result = _claude_parse(text)
    if result is None:
        # Safe deterministic fallback
        comp = _extract_competitor(text or "")
        product = _extract_product(text or "")
        if comp or product:
            params: dict[str, Any] = {}
            parts: list[str] = []
            if comp:
                params["competitor"] = comp[0]
                parts.append(comp[1])
            if product:
                params["product"] = product
                parts.append(product)
            result = {
                "action": "filter",
                "params": params,
                "toast": f"Showing {' · '.join(parts)}",
            }
        else:
            result = {
                "action": "open",
                "params": {"target": "dashboard", "query": (text or "").strip()},
                "toast": f"Dashboard · {(text or 'overview').strip()[:40]}",
            }

    emit_event("ui_action", result)
    return result

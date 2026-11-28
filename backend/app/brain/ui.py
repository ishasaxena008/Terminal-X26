"""parse_ui_command: spoken words -> {action, params, toast}. Person 3 owns this.

Regex handles the demo lines first (fast, offline); Gemini only for anything else, against a fixed schema and
validated (unknown competitors / actions are dropped). Actions: filter | zoom | compare | open | back | fullscreen | highlight.
"""
from __future__ import annotations

import re
from typing import Optional

from ..db import new_session
from ..events import emit
from ..models import Competitor
from .common import find_competitor, find_product, llm_json
from sqlmodel import select

ACTIONS = {"filter", "zoom", "compare", "open", "back", "fullscreen", "highlight"}
_NUM = {"a": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "ten": 10}
_UNIT = {"day": 1, "week": 7, "month": 30, "quarter": 90, "year": 365}


def _days(t: str) -> Optional[int]:
    m = re.search(r"\b(\d+|a|one|two|three|four|five|six|ten)\s+(day|week|month|quarter|year)s?\b", t)
    if m:
        n = int(m.group(1)) if m.group(1).isdigit() else _NUM[m.group(1)]
        return n * _UNIT[m.group(2)]
    for word, d in (("quarter", 90), ("month", 30), ("week", 7), ("year", 365), ("today", 1)):
        if word in t:
            return d
    return None


def _span(days: int) -> str:
    return {1: "today", 7: "last week", 30: "last 30 days", 90: "last quarter", 365: "last year"}.get(days, f"last {days} days")


def _competitors(session) -> list[Competitor]:
    return session.exec(select(Competitor)).all()


def _regex(text: str, session) -> Optional[dict]:
    t = text.lower().strip()
    comp, prod, days = find_competitor(session, t), find_product(t), _days(t)
    name, slug = (comp.name, comp.slug) if comp else (None, None)
    if re.search(r"\b(go )?back\b|\bundo\b|previous view", t):
        return {"action": "back", "params": {}, "toast": "Back"}
    if re.search(r"full[\s-]?screen|maximi[sz]e", t):
        target = "grid" if re.search(r"grid|table|prices", t) else "timeline"
        return {"action": "fullscreen", "params": {"target": target}, "toast": "Full screen"}
    if re.search(r"\bcompare\b", t):
        names = [c for c in _competitors(session) if find_competitor(session, c.name.lower()) and re.search(rf"\b{re.escape(c.name.lower().split()[0])}", t)]
        if len(names) >= 2:
            return {"action": "compare", "params": {"competitors": [c.slug for c in names[:2]]},
                    "toast": f"Comparing {names[0].name} and {names[1].name}"}
        return {"action": "compare", "params": {}, "toast": "Comparing these"}
    if re.search(r"^(please )?(open|go to|jump to|pull up)\b", t):
        target = next((w for w in ("alerts", "research", "timeline", "grid", "briefing") if w.rstrip("s") in t), None)
        if comp:
            return {"action": "open", "params": {"competitor": slug}, "toast": f"Opening {name}"}
        if target:
            return {"action": "open", "params": {"target": target}, "toast": f"Opening {target}"}
    if re.search(r"\bhighlight\b|point out|where is|show me where", t) and (comp or prod):
        p = {k: v for k, v in {"competitor": slug, "product": prod}.items() if v}
        return {"action": "highlight", "params": p, "toast": f"Highlighting {name or prod}"}
    if re.search(r"\bzoom (in|out)\b", t):
        d = 7 if "in" in t.split("zoom")[1].split()[0] else 90
        return {"action": "zoom", "params": {"days": d}, "toast": f"Zoom · {_span(d)}"}
    if (comp or prod) and (days or re.search(r"\b(show|zoom|over|chart|timeline|history|trend)\b", t)) and (days or comp):
        d = days or 30
        p = {k: v for k, v in {"competitor": slug, "product": prod, "days": d}.items() if v}
        return {"action": "zoom", "params": p, "toast": f"Showing {name or prod} · {_span(d)}"}
    if re.search(r"\b(filter|only|just|show)\b", t) and (comp or prod):
        p = {k: v for k, v in {"competitor": slug, "product": prod}.items() if v}
        return {"action": "filter", "params": p, "toast": f"Showing {name or prod}"}
    return None


def _llm(text: str, session) -> Optional[dict]:
    comps = {c.slug: c.name for c in _competitors(session)}
    out = llm_json(
        f"Command: {text!r}\nCompetitors (slug: name): {comps}\n"
        "Map it to one dashboard action: filter, zoom, compare, open, back, fullscreen, highlight. "
        "params may contain only: competitor (a slug above), product, days (integer), target, competitors (list of slugs). "
        "If it is not a dashboard command return action null.",
        system="You translate spoken dashboard commands into JSON. Never invent competitors.",
        schema_hint='{"action": str|null, "params": object, "toast": str}', timeout=3)
    if not isinstance(out, dict) or out.get("action") not in ACTIONS:
        return None
    p = out.get("params") if isinstance(out.get("params"), dict) else {}
    clean: dict = {}
    if p.get("competitor") in comps:
        clean["competitor"] = p["competitor"]
    if isinstance(p.get("product"), str) and find_product(p["product"]):
        clean["product"] = find_product(p["product"])
    if isinstance(p.get("days"), int) and 1 <= p["days"] <= 730:
        clean["days"] = p["days"]
    if p.get("target") in ("timeline", "grid", "alerts", "research", "briefing"):
        clean["target"] = p["target"]
    if isinstance(p.get("competitors"), list):
        clean["competitors"] = [s for s in p["competitors"] if s in comps][:2]
    toast = out.get("toast") if isinstance(out.get("toast"), str) and out["toast"].strip() else out["action"].title()
    return {"action": out["action"], "params": clean, "toast": toast[:80]}


def parse_ui_command(text: str) -> dict:
    out = None
    try:
        with new_session() as s:
            out = _regex(text or "", s) or _llm(text or "", s)
    except Exception:  # noqa: BLE001  never break the voice flow
        out = None
    out = out or {"action": "highlight", "params": {}, "toast": f"Didn't catch that: {text}"}
    emit("ui_action", out)
    return out

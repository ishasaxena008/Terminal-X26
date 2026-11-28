"""Contract serializers (§C.6) for WebSocket payloads emitted by `brain/`."""

from __future__ import annotations

from typing import Any

from .compat import (
    CANONICAL_PRODUCTS,
    get_by_id,
    get_model,
    iso_utc,
    load_json_field,
    normalize_product,
    parse_dt,
    parse_float,
    query_all,
)
from ..business import our_name


def serialize_change(session: Any, change: Any, competitor: Any = None) -> dict[str, Any]:
    """Build a `ChangeOut` dict matching §C.6."""
    Competitor = get_model("Competitor")
    if competitor is None and session is not None:
        competitor = get_by_id(session, Competitor, getattr(change, "competitor_id", None))
    return {
        "id": getattr(change, "id", None),
        "competitor_slug": getattr(competitor, "slug", "") if competitor else "",
        "competitor_name": getattr(competitor, "name", "Unknown") if competitor else "Unknown",
        "detected_at": iso_utc(getattr(change, "detected_at", None)),
        "kind": getattr(change, "kind", ""),
        "product": getattr(change, "product", None),
        "before": getattr(change, "before", None),
        "after": getattr(change, "after", None),
        "pct": getattr(change, "pct", None),
        "severity": getattr(change, "severity", "medium"),
        "summary": getattr(change, "summary", ""),
    }


def serialize_action(action: Any) -> dict[str, Any]:
    """Build an `ActionOut` dict matching §C.6."""
    return {
        "id": getattr(action, "id", None),
        "insight_id": getattr(action, "insight_id", None),
        "kind": getattr(action, "kind", "hold"),
        "label": getattr(action, "label", ""),
        "status": getattr(action, "status", "suggested"),
        "draft": load_json_field(getattr(action, "draft", None), None),
    }


def serialize_insight(
    session: Any,
    insight: Any,
    change: Any = None,
    actions: list[Any] | None = None,
) -> dict[str, Any]:
    """Build an `InsightOut` dict matching §C.6."""
    Change = get_model("Change")
    Action = get_model("Action")
    if change is None and session is not None:
        change = get_by_id(session, Change, getattr(insight, "change_id", None))
    if actions is None and session is not None:
        all_actions = query_all(session, Action)
        actions = [a for a in all_actions if getattr(a, "insight_id", None) == getattr(insight, "id", None)]
    return {
        "id": getattr(insight, "id", None),
        "change": serialize_change(session, change) if change is not None else None,
        "text": getattr(insight, "text", ""),
        "connection": getattr(insight, "connection", None),
        "sources": load_json_field(getattr(insight, "sources", None), []),
        "actions": [serialize_action(a) for a in (actions or [])],
    }


def serialize_threat(
    threat: Any,
    competitor: Any,
    sparkline: list[int] | None = None,
) -> dict[str, Any]:
    """Build a `ThreatOut` dict matching §C.6."""
    score = int(getattr(threat, "score", 0))
    prev_score = int(getattr(threat, "prev_score", score))
    if sparkline is None:
        if prev_score != score:
            sparkline = [prev_score, prev_score, score]
        else:
            sparkline = [score, score, score]
    return {
        "slug": getattr(competitor, "slug", "") if competitor else "",
        "name": getattr(competitor, "name", "Unknown") if competitor else "Unknown",
        "score": score,
        "prev_score": prev_score,
        "reason": getattr(threat, "reason", ""),
        "sparkline": sparkline,
    }


def build_price_grid(session: Any) -> dict[str, Any]:
    """Build a full `PriceGrid` payload (§C.6) for `prices_updated` events."""
    OurMenuItem = get_model("OurMenuItem")
    Competitor = get_model("Competitor")
    Item = get_model("Item")
    Change = get_model("Change")

    our_items = query_all(session, OurMenuItem)
    competitors = query_all(session, Competitor)
    all_items = query_all(session, Item)
    all_changes = query_all(session, Change)

    # Order products canonically, preserving any extra tracked products
    our_by_product: dict[str, Any] = {}
    for item in our_items:
        prod = normalize_product(getattr(item, "product", "")) or getattr(item, "product", "")
        our_by_product[prod] = item

    seen_products: list[str] = []
    for p in CANONICAL_PRODUCTS:
        if p in our_by_product:
            seen_products.append(p)
    for p in our_by_product:
        if p not in seen_products:
            seen_products.append(p)
    for item in all_items:
        prod = normalize_product(getattr(item, "product", "")) or getattr(item, "product", "")
        if prod and prod not in seen_products:
            seen_products.append(prod)

    columns = [{"slug": "us", "name": our_name(), "is_us": True}]
    for comp in competitors:
        columns.append(
            {
                "slug": getattr(comp, "slug", ""),
                "name": getattr(comp, "name", ""),
                "is_us": False,
            }
        )

    # Latest item observation per (competitor_id, product)
    latest_item: dict[tuple[int, str], Any] = {}
    for item in all_items:
        cid = getattr(item, "competitor_id", None)
        if cid is None:
            continue
        prod = normalize_product(getattr(item, "product", "")) or getattr(item, "product", "")
        key = (cid, prod)
        cur = latest_item.get(key)
        if cur is None:
            latest_item[key] = item
        else:
            cur_dt = parse_dt(getattr(cur, "observed_at", None))
            new_dt = parse_dt(getattr(item, "observed_at", None))
            if new_dt is not None and (cur_dt is None or new_dt >= cur_dt):
                latest_item[key] = item

    # Latest price change per (competitor_id, product)
    latest_change: dict[tuple[int, str], Any] = {}
    for ch in all_changes:
        if getattr(ch, "kind", None) not in ("price_down", "price_up"):
            continue
        cid = getattr(ch, "competitor_id", None)
        prod = normalize_product(getattr(ch, "product", ""))
        if cid is None or not prod:
            continue
        key = (cid, prod)
        cur = latest_change.get(key)
        if cur is None:
            latest_change[key] = ch
        else:
            cur_dt = parse_dt(getattr(cur, "detected_at", None))
            new_dt = parse_dt(getattr(ch, "detected_at", None))
            if new_dt is not None and (cur_dt is None or new_dt >= cur_dt):
                latest_change[key] = ch

    cells: list[dict[str, Any]] = []
    for prod in seen_products:
        row_cells: list[dict[str, Any]] = []
        our_item = our_by_product.get(prod)
        our_price = parse_float(getattr(our_item, "price", None)) if our_item else None
        our_size = parse_float(getattr(our_item, "size_oz", None)) if our_item else None

        if our_price is not None:
            row_cells.append(
                {
                    "product": prod,
                    "slug": "us",
                    "price": round(our_price, 2),
                    "size_oz": our_size,
                    "price_per_oz": round(our_price / our_size, 3) if our_size else None,
                    "source": "us",
                    "delta_pct": 0.0,
                    "cheapest": False,
                }
            )

        for comp in competitors:
            obs = latest_item.get((getattr(comp, "id", None), prod))
            if obs is None:
                continue
            price = parse_float(getattr(obs, "price", None))
            if price is None:
                continue
            size_oz = parse_float(getattr(obs, "size_oz", None))
            delta_pct = (
                round(((price - our_price) / our_price) * 100.0, 1)
                if our_price and our_price > 0
                else 0.0
            )
            cell: dict[str, Any] = {
                "product": prod,
                "slug": getattr(comp, "slug", ""),
                "price": round(price, 2),
                "size_oz": size_oz,
                "price_per_oz": round(price / size_oz, 3) if size_oz else None,
                "source": getattr(obs, "source", "web"),
                "delta_pct": delta_pct,
                "cheapest": False,
            }
            ch = latest_change.get((getattr(comp, "id", None), prod))
            if ch is not None:
                cell["changed_at"] = iso_utc(getattr(ch, "detected_at", None))
                prev_p = parse_float(getattr(ch, "before", None))
                if prev_p is not None:
                    cell["prev_price"] = round(prev_p, 2)
            row_cells.append(cell)

        if row_cells:
            min_price = min(c["price"] for c in row_cells)
            for c in row_cells:
                c["cheapest"] = c["price"] == min_price
            cells.extend(row_cells)

    return {
        "products": seen_products,
        "columns": columns,
        "cells": cells,
    }

"""Change detection. Person 2 owns this.

Compares two snapshots (anything with .items/.fees/.policies) and our menu.
Returns Change objects. Uses app.models.Change once Person 1 has it; until
then a plain dataclass with the same fields is used.
"""
from __future__ import annotations
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

try:  # Person 1's real model
    from app.models import Change  # type: ignore
except Exception:  # stand-in with the same fields as CONTRACT C.5
    @dataclass
    class Change:  # type: ignore
        competitor_id: Optional[int] = None
        kind: str = ""
        product: Optional[str] = None
        before: Optional[str] = None
        after: Optional[str] = None
        pct: Optional[float] = None
        severity: str = "low"
        summary: str = ""
        detected_at: datetime = None  # type: ignore
        id: Optional[int] = None


def _get(obj, key, default=None):
    return obj.get(key, default) if isinstance(obj, dict) else getattr(obj, key, default)


def _our_prices(our_menu) -> dict:
    return {_get(m, "product"): float(_get(m, "price")) for m in (our_menu or [])}


def _by_product(items) -> dict:
    return {i["product"]: i for i in (items or [])}


def _num(x):
    """Change.before/after are floats in the DB; non-numeric values (fee names) live in the summary."""
    return float(x) if isinstance(x, (int, float)) else None


def _money(x: float) -> str:
    return f"${x:.2f}"


def _fmt_oz(x) -> str:
    return f"{x:g}oz"


def detect_changes(prev, new, our_menu, competitor_name: str = "A competitor") -> list:
    """Diff two snapshots. Severity rules are in the Person 2 spec."""
    now = datetime.now(timezone.utc)
    cid = _get(new, "competitor_id")
    ours = _our_prices(our_menu)
    out = []

    def add(kind, severity, summary, product=None, before=None, after=None, pct=None):
        out.append(Change(competitor_id=cid, kind=kind, product=product,
                          before=_num(before), after=_num(after),
                          pct=None if pct is None else round(pct, 1),
                          severity=severity, summary=summary, detected_at=now))

    old_items, new_items = _by_product(_get(prev, "items")), _by_product(_get(new, "items"))
    name = competitor_name

    for p, n in new_items.items():
        o = old_items.get(p)
        if o is None:
            add("item_added", "low", f"{name} added {p} at {_money(n['price'])}.", p, None, n["price"])
            continue
        op, np_ = float(o["price"]), float(n["price"])
        if np_ != op:
            pct = (np_ - op) / op * 100
            kind = "price_down" if np_ < op else "price_up"
            word = "cut" if np_ < op else "raised"
            s = f"{name} {word} its {p.lower()} from {_money(op)} to {_money(np_)} ({pct:+.0f}%)".replace("-", "−")
            sells = p in ours
            if sells:
                gap = (np_ - ours[p]) / ours[p] * 100
                s += f", now {abs(gap):.0f}% {'below' if gap < 0 else 'above'} yours" if gap else ", now level with yours"
            s += "."
            sev = "high" if (kind == "price_down" and sells and -pct >= 10) else "medium" if abs(pct) < 10 or sells else "low"
            if not sells and abs(pct) >= 10:
                sev = "low"
            add(kind, sev, s, p, op, np_, pct)
        else:
            os_, ns = o.get("size_oz"), n.get("size_oz")
            if os_ and ns and ns < os_:
                add("shrinkflation", "medium",
                    f"{name} shrank its {p.lower()} from {_fmt_oz(os_)} to {_fmt_oz(ns)} at the same price ({_money(np_)}).",
                    p, os_, ns, (ns - os_) / os_ * 100)

    for p, o in old_items.items():
        if p not in new_items:
            add("item_removed", "low", f"{name} removed {p} from its menu.", p, o["price"], None)

    old_fees, new_fees = list(_get(prev, "fees") or []), list(_get(new, "fees") or [])
    for f in new_fees:
        if f not in old_fees:
            add("fee_added", "high", f"{name} added a new fee: {f}.", None, None, f)
    for f in old_fees:
        if f not in new_fees:
            add("fee_removed", "low", f"{name} dropped a fee: {f}.", None, f, None)

    old_pol, new_pol = list(_get(prev, "policies") or []), list(_get(new, "policies") or [])
    if set(old_pol) != set(new_pol):
        added = [p for p in new_pol if p not in old_pol]
        removed = [p for p in old_pol if p not in new_pol]
        bits = []
        if added:
            bits.append("added: " + "; ".join(added))
        if removed:
            bits.append("removed: " + "; ".join(removed))
        add("policy_changed", "medium", f"{name} changed its policies ({' | '.join(bits)}).",
            None, "; ".join(removed) or None, "; ".join(added) or None)
    return out

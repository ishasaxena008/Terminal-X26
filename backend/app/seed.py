"""Seed + reset. Owner: Person 1.

    cd backend && python -m app.seed           # seed if empty
    cd backend && python -m app.seed --reset   # wipe + seed

Data comes from shared/fixtures/demo_menus.json (+ optional shared/fixtures/seed_content.json:
    {"signals": [{competitor_slug, type, headline, url, source, days_ago, demo}],
     "competitors": [{name, slug, kind, url?, phone?, distance_m, items:[{product, price, size_oz}]}]})
"""
import argparse
import json
from datetime import timedelta

from sqlmodel import Session, select

from . import brain
from .config import DEMO_SITE_URL, FIXTURES
from .models import Change, Competitor, Insight, Item, OurMenuItem, Signal, Snapshot, Threat, utcnow

HISTORY_DAYS = 28


def _load(name: str) -> dict:
    p = FIXTURES / name
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def _price_on(slug: str, product: str, base: float, days_ago: int) -> float:
    # the one seeded historical move: Bean There raised its latte 4.75 -> 4.95 two weeks ago
    if slug == "bean-there" and product == "Latte" and days_ago > 14:
        return 4.75
    return base


def seed(session: Session) -> None:
    menus = _load("demo_menus.json")
    extra = _load("seed_content.json")
    now = utcnow()

    # the demo business itself, so the dashboard opens straight onto the demo (no setup screen)
    from .config import OUR_LAT, OUR_LNG
    from .models import Business
    if session.exec(select(Business)).first() is None:
        session.add(Business(name=menus["us"].get("name", "Priya's Café"), address="Near Toronto Metropolitan University",
                             lat=OUR_LAT, lng=OUR_LNG, category="cafe", radius_m=1000))

    for it in menus["us"]["items"]:
        session.add(OurMenuItem(product=it["product"], price=it["price"], size_oz=it["size_oz"]))
        for d in range(HISTORY_DAYS, -1, -1):
            session.add(Item(competitor_id=None, product=it["product"], price=it["price"], size_oz=it["size_oz"],
                             source="us", observed_at=now - timedelta(days=d, hours=1)))

    comps: dict[str, Competitor] = {}
    for spec in menus["competitors"] + extra.get("competitors", []):
        if spec["slug"] in comps:
            continue
        kind = spec.get("kind", "seeded")
        url = spec.get("url") or (f"{DEMO_SITE_URL}{spec['path']}" if spec.get("path") else None)
        c = Competitor(name=spec["name"], slug=spec["slug"], kind=kind, url=url, phone=spec.get("phone"),
                       distance_m=spec.get("distance_m"), status="ok")
        session.add(c)
        session.flush()
        comps[c.slug] = c
        src = {"phone": "phone", "web": "web"}.get(kind, "seed")
        for it in spec.get("items", []):
            for d in range(HISTORY_DAYS, -1, -1):
                session.add(Item(competitor_id=c.id, product=it["product"],
                                 price=_price_on(c.slug, it["product"], it["price"], d),
                                 size_oz=it.get("size_oz"), source=src,
                                 observed_at=now - timedelta(days=d, hours=1)))
        if kind == "web":
            # baseline snapshot = the demo site's base menu, so the first live scan sees no change
            session.add(Snapshot(competitor_id=c.id, fetched_at=now - timedelta(minutes=5), source="seed",
                                 content_hash="seed", text="",
                                 items=[dict(product=i["product"], price=i["price"], size_oz=i.get("size_oz"),
                                             unit="each") for i in spec.get("items", [])],
                                 fees=list(spec.get("fees", [])), policies=list(spec.get("policies", []))))

    bt = comps.get("bean-there")
    if bt:
        ch = Change(competitor_id=bt.id, detected_at=now - timedelta(days=14), kind="price_up", product="Latte",
                    before=4.75, after=4.95, pct=4.21, severity="medium",
                    summary="Bean There Café raised its latte from $4.75 to $4.95 (+4%), now 4% above yours.")
        session.add(ch)
        session.flush()
        session.add(Insight(change_id=ch.id, created_at=ch.detected_at,
                            text="Bean There Café is now pricier than you on lattes. No action needed.",
                            sources=[{"type": "change", "id": ch.id, "label": "Bean There latte +4%"}]))

    for s in menus.get("signals", []) + extra.get("signals", []):
        c = comps.get(s.get("competitor_slug") or "")
        session.add(Signal(competitor_id=c.id if c else None, type=s["type"], headline=s["headline"],
                           url=s.get("url"), source=s.get("source", "demo"),
                           at=now - timedelta(days=s.get("days_ago", 0)), demo=bool(s.get("demo", True))))
    session.commit()

    try:
        brain.recompute_threats(session)
    except Exception as e:  # brain is someone else's code - never let it break seeding
        print(f"[seed] brain.recompute_threats failed: {e}")
    # flat, honest sparkline history to start
    for t in session.exec(select(Threat)).all():
        t.prev_score = t.score
        t.history = [t.score] * 7
        session.add(t)
    session.commit()


def reset(session: Session) -> None:
    from .db import wipe_db
    wipe_db(session)
    seed(session)


if __name__ == "__main__":
    from .db import init_db, new_session
    ap = argparse.ArgumentParser()
    ap.add_argument("--reset", action="store_true")
    args = ap.parse_args()
    init_db()
    with new_session() as s:
        if args.reset:
            reset(s)
            print("reset + seeded")
        elif s.exec(select(Competitor)).first() is None:
            seed(s)
            print("seeded")
        else:
            print("DB already has data (use --reset to wipe)")

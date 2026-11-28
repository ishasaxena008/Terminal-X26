"""Point-and-ask end to end over HTTP: POST /context -> POST /ask -> WS `answer`. Runs with NO LLM key (template tier)."""
import os
import tempfile

os.environ.setdefault("SIGNALGRID_DB", os.path.join(tempfile.mkdtemp(), "test.db"))
os.environ["WATCHER_ENABLED"] = "false"
os.environ["API_TOKEN"] = "testtoken"
for k in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "ANTHROPIC_API_KEY"):
    os.environ[k] = ""

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import events  # noqa: E402
from app.db import new_session  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Change, Competitor, utcnow  # noqa: E402
from sqlmodel import select  # noqa: E402

H = {"Authorization": "Bearer testtoken"}
LATTE = {"element_id": "cell:daily-grind:Latte", "kind": "price_cell", "competitor": "daily-grind",
         "product": "Latte", "value": 3.95, "label": "Daily Grind latte $3.95"}


@pytest.fixture()
def client():
    with TestClient(app) as c:
        c.post("/api/reset", headers=H)
        yield c


def add_latte_drop():
    with new_session() as s:
        dg = s.exec(select(Competitor).where(Competitor.slug == "daily-grind")).first()
        ch = Change(competitor_id=dg.id, kind="price_down", product="Latte", before=4.75, after=3.95, pct=-16.8,
                    severity="high", detected_at=utcnow(),
                    summary="Daily Grind cut its latte from $4.75 to $3.95 (−17%), now 17% below yours.")
        s.add(ch); s.commit(); s.refresh(ch)
        return ch.id


def test_hover_then_ask_gives_anchored_answer_with_price_and_source(client):
    cid = add_latte_drop()
    assert client.post("/api/context", json=LATTE, headers=H).json() == {"ok": True}
    n0 = len(events.recent)
    r = client.post("/api/ask", json={"question": "why did this drop?"}, headers={**H, "X-Source": "voiceos"})
    out = r.json()
    assert r.status_code == 200 and "3.95" in out["answer"] and "4.75" in out["answer"]
    assert out["anchor"] == "cell:daily-grind:Latte"
    assert any(s["type"] == "change" and s["id"] == cid for s in out["sources"])
    new = list(events.recent)[n0:]
    assert any(e["type"] == "answer" and e["payload"]["anchor"] == "cell:daily-grind:Latte" for e in new)
    assert any(e["type"] == "voice_command" and e["payload"]["tool"] == "ask" and e["payload"]["text"] == "why did this drop?" for e in new)


def test_ask_with_no_hover_says_how_to_use_it(client):
    r = client.post("/api/ask", json={"question": "why did this drop?"}, headers=H).json()
    assert r["answer"] == "Point at something on the dashboard first, then ask." and r["anchor"] is None


def test_compare_these_uses_current_and_previous_hover(client):
    prev = {"element_id": "cell:bean-there:Latte", "kind": "price_cell", "competitor": "bean-there", "product": "Latte", "label": "Bean There latte"}
    client.post("/api/context", json=prev, headers=H)
    client.post("/api/context", json=LATTE, headers=H)
    out = client.post("/api/ask", json={"question": "compare these"}, headers=H).json()
    assert out["anchor"] == "cell:daily-grind:Latte" and len(out["sources"]) >= 2


def test_context_is_fast_and_keeps_two_hovers(client):
    from app import state
    client.post("/api/context", json=LATTE, headers=H)
    client.post("/api/context", json={**LATTE, "element_id": "cell:bean-there:Latte", "competitor": "bean-there"}, headers=H)
    assert state.hover["element_id"] == "cell:bean-there:Latte" and state.prev_hover["element_id"] == "cell:daily-grind:Latte"
    assert client.post("/api/context", json={"nope": 1}, headers=H).status_code == 422     # body is validated

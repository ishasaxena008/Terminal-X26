import os
os.environ.setdefault("OUR_NAME", "Priya's Café")   # the tests assert the demo persona's name
os.environ.setdefault("SEED_DEMO", "true")         # tests run against the demo cafés
# lets `pytest backend/tests/...` work from the repo root (Person 1)
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest


@pytest.fixture(autouse=True)
def _offline_llm(monkeypatch):
    """Tests use the deterministic template fallbacks, never the real Gemini API."""
    from app import llm
    monkeypatch.setattr(llm, "available", lambda: False)



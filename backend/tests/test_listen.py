import asyncio

from app import listen


def test_extracts_business_from_demo_line(monkeypatch):
    monkeypatch.setattr(listen.llm, "agenerate_json", lambda *args, **kwargs: asyncio.sleep(0, result=None))
    assert asyncio.run(listen._extract_entities("Apparently a new café called Pilot Coffee opened near Dundas Square")) == ["Pilot Coffee"]


def test_extracts_named_bakery(monkeypatch):
    monkeypatch.setattr(listen.llm, "agenerate_json", lambda *args, **kwargs: asyncio.sleep(0, result=None))
    assert asyncio.run(listen._extract_entities("Try the new bakery called Maple Crumb")) == ["Maple Crumb"]


def test_listening_state():
    assert listen.set_listening(True) is True
    assert listen.set_listening(False) is False

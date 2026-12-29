from fastapi.testclient import TestClient

from app.api import chat
from app.config import get_settings
from app.main import app


def _asked_top_k(monkeypatch, body: dict) -> int:
    seen = {}

    def fake_retrieve(question, top_k, subject_id):
        seen["top_k"] = top_k
        raise RuntimeError("stop before the LLM")

    monkeypatch.setattr(chat, "retrieve", fake_retrieve)
    monkeypatch.setattr(get_settings(), "retrieval_top_k", 4)
    client = TestClient(app, base_url="http://localhost", raise_server_exceptions=False)
    client.post("/qa/ask", json=body)
    return seen["top_k"]


def test_uses_the_configured_number_of_excerpts(monkeypatch):
    assert _asked_top_k(monkeypatch, {"question": "?"}) == 4


def test_request_can_override_it(monkeypatch):
    assert _asked_top_k(monkeypatch, {"question": "?", "top_k": 7}) == 7

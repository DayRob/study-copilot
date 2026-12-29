from fastapi.testclient import TestClient

from app.main import app


def test_unknown_host_is_rejected():
    client = TestClient(app, base_url="http://evil.example")
    assert client.get("/health").status_code == 400


def test_local_host_is_accepted():
    client = TestClient(app, base_url="http://localhost")
    assert client.get("/health").status_code == 200

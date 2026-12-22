"""Tests for GET /api/v1/health."""

from datetime import datetime

from fastapi.testclient import TestClient


def test_health_returns_ok_and_version(client: TestClient) -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.headers.get("X-Request-ID")

    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "DHUNDHGUARD API"
    assert payload["version"] == "0.1.0"
    assert payload["environment"] == "test"

    parsed_ts = datetime.fromisoformat(payload["timestamp"])
    assert parsed_ts.tzinfo is not None


def test_health_preserves_incoming_request_id(client: TestClient) -> None:
    response = client.get("/api/v1/health", headers={"X-Request-ID": "trace-abc-123"})

    assert response.status_code == 200
    assert response.headers.get("X-Request-ID") == "trace-abc-123"


def test_health_cors_allows_configured_origin(client: TestClient) -> None:
    origin = "http://localhost:5173"
    response = client.get("/api/v1/health", headers={"Origin": origin})

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == origin
    assert "X-Request-ID" in response.headers.get("access-control-expose-headers", "")


def test_health_cors_rejects_unconfigured_origin(client: TestClient) -> None:
    response = client.get("/api/v1/health", headers={"Origin": "https://evil.example"})

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") is None

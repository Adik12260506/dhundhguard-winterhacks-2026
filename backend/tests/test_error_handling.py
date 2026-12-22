"""Tests for centralized error handling and JSON error envelopes."""

from fastapi import APIRouter
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.exceptions import AppError
from app.main import create_app


def test_not_found_uses_error_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/does-not-exist")

    assert response.status_code == 404
    body = response.json()
    assert "error" in body
    assert body["error"]["code"] == "http_404"
    assert body["error"]["message"] == "Not Found"
    assert body["error"]["request_id"] == response.headers.get("X-Request-ID")


def test_app_error_uses_error_envelope() -> None:
    settings = Settings(_env_file=None, app_env="test", log_level="WARNING")
    app = create_app(settings=settings)

    router = APIRouter()

    @router.get("/api/v1/_test-error")
    async def trigger_error() -> None:
        raise AppError(
            "Upstream service unavailable",
            status_code=503,
            code="upstream_unavailable",
            details={"service": "open-meteo"},
        )

    app.include_router(router)

    with TestClient(app) as local_client:
        response = local_client.get("/api/v1/_test-error")

    assert response.status_code == 503
    body = response.json()
    assert body["error"]["code"] == "upstream_unavailable"
    assert body["error"]["message"] == "Upstream service unavailable"
    assert body["error"]["details"] == {"service": "open-meteo"}
    assert body["error"]["request_id"]

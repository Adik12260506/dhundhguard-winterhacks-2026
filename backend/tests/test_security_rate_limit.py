"""Tests for per-client API rate limiting and security error handling."""

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def test_rate_limiter_blocks_excess_requests_and_allows_health() -> None:
    settings = Settings(
        _env_file=None,
        app_env="test",
        log_level="WARNING",
        rate_limit_per_minute=2,
    )
    app = create_app(settings=settings)

    with TestClient(app) as client:
        # Health checks bypass rate limiting.
        for _ in range(4):
            assert client.get("/api/v1/health").status_code == 200

        # Non-health routes enforce the 2 req/min limit.
        assert client.get("/api/v1/missing-1").status_code == 404
        assert client.get("/api/v1/missing-2").status_code == 404
        blocked = client.get("/api/v1/missing-3")
        assert blocked.status_code == 429
        assert blocked.headers.get("Retry-After")
        assert blocked.json()["error"]["code"] == "rate_limit_exceeded"

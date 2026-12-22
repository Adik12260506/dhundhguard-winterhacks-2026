"""Shared pytest fixtures for backend tests."""

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.main import create_app


@pytest.fixture
def test_settings() -> Settings:
    """Provide isolated test settings without reading local .env files."""
    return Settings(
        _env_file=None,
        app_name="DHUNDHGUARD API",
        app_version="0.1.0",
        app_env="test",
        debug=False,
        log_level="WARNING",
        log_format="console",
        cors_origins="http://127.0.0.1:5173,http://localhost:5173",
    )


@pytest.fixture
def client(test_settings: Settings) -> TestClient:
    """Return a FastAPI TestClient wired to isolated test settings."""
    app = create_app(settings=test_settings)
    app.dependency_overrides[get_settings] = lambda: test_settings
    with TestClient(app) as test_client:
        yield test_client

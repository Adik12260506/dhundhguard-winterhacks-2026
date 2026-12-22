"""Application configuration loaded from environment variables."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed environment settings for the DHUNDHGUARD API."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = Field(default="DHUNDHGUARD API")
    app_version: str = Field(default="0.1.0")
    app_env: Literal["development", "staging", "production", "test"] = Field(
        default="development"
    )
    debug: bool = Field(default=False)

    host: str = Field(default="127.0.0.1")
    port: int = Field(default=8000, ge=1, le=65535)

    api_v1_prefix: str = Field(default="/api/v1")

    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = Field(
        default="INFO"
    )
    log_format: Literal["console", "json"] = Field(default="console")

    cors_origins: str = Field(
        default="http://127.0.0.1:5173,http://localhost:5173",
        description="Comma-separated list of allowed CORS origins.",
    )

    # External service endpoints (Open-Meteo requires no API key)
    open_meteo_weather_base_url: str = Field(default="https://api.open-meteo.com/v1")
    open_meteo_air_quality_base_url: str = Field(
        default="https://air-quality-api.open-meteo.com/v1"
    )
    osrm_base_url: str = Field(default="https://router.project-osrm.org")
    nominatim_base_url: str = Field(default="https://nominatim.openstreetmap.org")
    http_timeout_seconds: float = Field(default=10.0, gt=0.0, le=60.0)
    http_max_retries: int = Field(default=2, ge=0, le=5)
    http_retry_backoff_seconds: float = Field(default=0.25, ge=0.0, le=5.0)
    weather_cache_ttl_seconds: int = Field(default=300, ge=0, le=3600)
    weather_cache_max_entries: int = Field(default=256, ge=1, le=4096)
    default_forecast_hours: int = Field(default=24, ge=1, le=72)

    # AWS settings (used in upcoming persistence/deployment phases)
    aws_region: str = Field(default="ap-south-1")
    dynamodb_table_prefix: str = Field(default="dhundhguard-dev")

    # Community hazard reports persistence backend: sqlite (local dev) | dynamodb (AWS prod)
    reports_backend: Literal["sqlite", "dynamodb"] = Field(default="sqlite")
    reports_db_path: str = Field(default="./data/dhundhguard_reports.db")
    reports_radius_km: float = Field(default=25.0, gt=0.0, le=200.0)
    reports_max_age_hours: float = Field(default=12.0, gt=0.0, le=168.0)

    # Lightweight per-client API rate limit (0 disables middleware)
    rate_limit_per_minute: int = Field(default=120, ge=0, le=10000)

    @field_validator("api_v1_prefix")
    @classmethod
    def ensure_leading_slash(cls, value: str) -> str:
        normalized = value.strip().rstrip("/")
        if not normalized.startswith("/"):
            normalized = f"/{normalized}"
        return normalized

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()

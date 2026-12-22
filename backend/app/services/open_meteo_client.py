"""Async HTTP client for Open-Meteo Weather and Air Quality APIs."""

import asyncio
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx
from pydantic import BaseModel, Field, ValidationError

from app.core.geo import haversine_km
from app.schemas.weather import (
    AirQualityReadings,
    AirQualityUnits,
    Coordinates,
    HourlyAirQualityPoint,
    HourlyWeatherPoint,
    WeatherObservations,
    WeatherUnits,
)

logger = logging.getLogger(__name__)

RETRYABLE_STATUS_CODES = frozenset({429, 502, 503, 504})

WEATHER_VARIABLES = (
    "temperature_2m",
    "relative_humidity_2m",
    "precipitation",
    "wind_speed_10m",
    "visibility",
)

AIR_QUALITY_VARIABLES = (
    "pm2_5",
    "pm10",
    "european_aqi",
    "us_aqi",
)


class OpenMeteoError(Exception):
    """Structured failure raised when an Open-Meteo API request fails or is invalid."""

    def __init__(
        self,
        message: str,
        *,
        provider: str,
        code: str,
        is_timeout: bool = False,
        upstream_status: int | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.provider = provider
        self.code = code
        self.is_timeout = is_timeout
        self.upstream_status = upstream_status


class _RawWeatherCurrent(BaseModel):
    time: str
    temperature_2m: float | None = None
    relative_humidity_2m: float | None = None
    precipitation: float | None = None
    wind_speed_10m: float | None = None
    visibility: float | None = None


class _RawWeatherHourly(BaseModel):
    time: list[str] = Field(default_factory=list)
    temperature_2m: list[float | None] = Field(default_factory=list)
    relative_humidity_2m: list[float | None] = Field(default_factory=list)
    precipitation: list[float | None] = Field(default_factory=list)
    wind_speed_10m: list[float | None] = Field(default_factory=list)
    visibility: list[float | None] = Field(default_factory=list)


class _RawWeatherResponse(BaseModel):
    latitude: float
    longitude: float
    current: _RawWeatherCurrent | None = None
    current_units: dict[str, str] = Field(default_factory=dict)
    hourly: _RawWeatherHourly | None = None
    hourly_units: dict[str, str] = Field(default_factory=dict)


class _RawAirQualityCurrent(BaseModel):
    time: str
    pm2_5: float | None = None
    pm10: float | None = None
    european_aqi: float | None = None
    us_aqi: float | None = None


class _RawAirQualityHourly(BaseModel):
    time: list[str] = Field(default_factory=list)
    pm2_5: list[float | None] = Field(default_factory=list)
    pm10: list[float | None] = Field(default_factory=list)
    european_aqi: list[float | None] = Field(default_factory=list)
    us_aqi: list[float | None] = Field(default_factory=list)


class _RawAirQualityResponse(BaseModel):
    latitude: float
    longitude: float
    current: _RawAirQualityCurrent | None = None
    current_units: dict[str, str] = Field(default_factory=dict)
    hourly: _RawAirQualityHourly | None = None
    hourly_units: dict[str, str] = Field(default_factory=dict)


@dataclass(frozen=True)
class WeatherFetchResult:
    """Validated weather payload paired with retrieval and spatial metadata."""

    endpoint: str
    current: WeatherObservations
    hourly: list[HourlyWeatherPoint]
    resolved_coordinates: Coordinates
    model_grid_distance_km: float
    retrieved_at: datetime


@dataclass(frozen=True)
class AirQualityFetchResult:
    """Validated air quality payload paired with retrieval and spatial metadata."""

    endpoint: str
    current: AirQualityReadings
    hourly: list[HourlyAirQualityPoint]
    resolved_coordinates: Coordinates
    model_grid_distance_km: float
    retrieved_at: datetime


def _parse_utc_timestamp(value: str) -> datetime:
    """Parse Open-Meteo GMT ISO-8601 timestamp into timezone-aware UTC datetime."""
    normalized = value.strip()
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    parsed = datetime.fromisoformat(normalized)
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC)


def _safe_index(values: list[float | None], index: int) -> float | None:
    return values[index] if index < len(values) else None


class OpenMeteoClient:
    """Resilient client for Open-Meteo Weather and Air Quality APIs."""

    def __init__(
        self,
        *,
        weather_base_url: str,
        air_quality_base_url: str,
        timeout_seconds: float = 10.0,
        max_retries: int = 2,
        retry_backoff_seconds: float = 0.25,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self._weather_endpoint = f"{weather_base_url.rstrip('/')}/forecast"
        self._air_quality_endpoint = f"{air_quality_base_url.rstrip('/')}/air-quality"
        self._timeout = httpx.Timeout(timeout_seconds)
        self._max_retries = max_retries
        self._retry_backoff_seconds = retry_backoff_seconds
        self._external_client = http_client

    async def _get_json(
        self,
        *,
        provider: str,
        endpoint: str,
        params: dict[str, Any],
    ) -> dict[str, Any]:
        last_error: OpenMeteoError | None = None

        for attempt in range(self._max_retries + 1):
            try:
                if self._external_client is not None:
                    response = await self._external_client.get(
                        endpoint,
                        params=params,
                        timeout=self._timeout,
                    )
                else:
                    async with httpx.AsyncClient(timeout=self._timeout) as client:
                        response = await client.get(endpoint, params=params)
            except httpx.TimeoutException as exc:
                last_error = OpenMeteoError(
                    f"{provider} request timed out after {self._timeout.read}s.",
                    provider=provider,
                    code="upstream_timeout",
                    is_timeout=True,
                )
                logger.warning(
                    "%s timeout (attempt %d/%d): %s",
                    provider,
                    attempt + 1,
                    self._max_retries + 1,
                    exc,
                )
            except httpx.HTTPError as exc:
                last_error = OpenMeteoError(
                    f"{provider} transport error: {exc}",
                    provider=provider,
                    code="upstream_network_error",
                )
                logger.warning(
                    "%s transport error (attempt %d/%d): %s",
                    provider,
                    attempt + 1,
                    self._max_retries + 1,
                    exc,
                )
            else:
                if response.status_code in RETRYABLE_STATUS_CODES:
                    last_error = OpenMeteoError(
                        f"{provider} returned transient HTTP {response.status_code}.",
                        provider=provider,
                        code="upstream_http_error",
                        upstream_status=response.status_code,
                    )
                    logger.warning(
                        "%s transient HTTP %d (attempt %d/%d)",
                        provider,
                        response.status_code,
                        attempt + 1,
                        self._max_retries + 1,
                    )
                elif response.status_code >= 400:
                    raise OpenMeteoError(
                        f"{provider} rejected request with HTTP {response.status_code}.",
                        provider=provider,
                        code="upstream_http_error",
                        upstream_status=response.status_code,
                    )
                else:
                    try:
                        payload = response.json()
                    except ValueError as exc:
                        raise OpenMeteoError(
                            f"{provider} returned invalid JSON.",
                            provider=provider,
                            code="upstream_invalid_json",
                        ) from exc
                    if not isinstance(payload, dict):
                        raise OpenMeteoError(
                            f"{provider} returned an unexpected JSON structure.",
                            provider=provider,
                            code="upstream_invalid_schema",
                        )
                    return payload

            if attempt < self._max_retries and self._retry_backoff_seconds > 0:
                await asyncio.sleep(self._retry_backoff_seconds * (2**attempt))

        assert last_error is not None
        raise last_error

    async def fetch_weather(
        self,
        *,
        latitude: float,
        longitude: float,
        forecast_hours: int = 24,
    ) -> WeatherFetchResult:
        """Fetch current weather observations and hourly forecast from Open-Meteo."""
        params = {
            "latitude": latitude,
            "longitude": longitude,
            "current": ",".join(WEATHER_VARIABLES),
            "hourly": ",".join(WEATHER_VARIABLES),
            "forecast_hours": forecast_hours,
            "timezone": "GMT",
        }
        raw_payload = await self._get_json(
            provider="open-meteo-weather",
            endpoint=self._weather_endpoint,
            params=params,
        )
        retrieved_at = datetime.now(UTC)

        try:
            parsed = _RawWeatherResponse.model_validate(raw_payload)
            units = WeatherUnits(
                temperature_c=parsed.current_units.get("temperature_2m", "°C"),
                relative_humidity_pct=parsed.current_units.get("relative_humidity_2m", "%"),
                visibility_m=parsed.current_units.get("visibility", "m"),
                wind_speed_kmh=parsed.current_units.get("wind_speed_10m", "km/h"),
                precipitation_mm=parsed.current_units.get("precipitation", "mm"),
            )
            current = (
                WeatherObservations(
                    observation_time=_parse_utc_timestamp(parsed.current.time),
                    temperature_c=parsed.current.temperature_2m,
                    relative_humidity_pct=parsed.current.relative_humidity_2m,
                    visibility_m=parsed.current.visibility,
                    wind_speed_kmh=parsed.current.wind_speed_10m,
                    precipitation_mm=parsed.current.precipitation,
                    units=units,
                )
                if parsed.current is not None
                else WeatherObservations(units=units)
            )
            hourly: list[HourlyWeatherPoint] = []
            if parsed.hourly is not None:
                for idx, timestamp_str in enumerate(parsed.hourly.time):
                    hourly.append(
                        HourlyWeatherPoint(
                            time=_parse_utc_timestamp(timestamp_str),
                            temperature_c=_safe_index(parsed.hourly.temperature_2m, idx),
                            relative_humidity_pct=_safe_index(
                                parsed.hourly.relative_humidity_2m, idx
                            ),
                            visibility_m=_safe_index(parsed.hourly.visibility, idx),
                            wind_speed_kmh=_safe_index(parsed.hourly.wind_speed_10m, idx),
                            precipitation_mm=_safe_index(parsed.hourly.precipitation, idx),
                        )
                    )
        except (ValidationError, ValueError) as exc:
            raise OpenMeteoError(
                f"open-meteo-weather response failed validation: {exc}",
                provider="open-meteo-weather",
                code="upstream_invalid_schema",
            ) from exc

        resolved = Coordinates(latitude=parsed.latitude, longitude=parsed.longitude)
        distance_km = haversine_km(latitude, longitude, resolved.latitude, resolved.longitude)
        return WeatherFetchResult(
            endpoint=self._weather_endpoint,
            current=current,
            hourly=hourly,
            resolved_coordinates=resolved,
            model_grid_distance_km=distance_km,
            retrieved_at=retrieved_at,
        )

    async def fetch_air_quality(
        self,
        *,
        latitude: float,
        longitude: float,
        forecast_hours: int = 24,
    ) -> AirQualityFetchResult:
        """Fetch current and hourly air quality readings from Open-Meteo."""
        params = {
            "latitude": latitude,
            "longitude": longitude,
            "current": ",".join(AIR_QUALITY_VARIABLES),
            "hourly": ",".join(AIR_QUALITY_VARIABLES),
            "forecast_hours": forecast_hours,
            "timezone": "GMT",
        }
        raw_payload = await self._get_json(
            provider="open-meteo-air-quality",
            endpoint=self._air_quality_endpoint,
            params=params,
        )
        retrieved_at = datetime.now(UTC)

        try:
            parsed = _RawAirQualityResponse.model_validate(raw_payload)
            units = AirQualityUnits(
                pm2_5=parsed.current_units.get("pm2_5", "μg/m³"),
                pm10=parsed.current_units.get("pm10", "μg/m³"),
                european_aqi=parsed.current_units.get("european_aqi", "EAQI"),
                us_aqi=parsed.current_units.get("us_aqi", "USAQI"),
            )
            current = (
                AirQualityReadings(
                    observation_time=_parse_utc_timestamp(parsed.current.time),
                    pm2_5=parsed.current.pm2_5,
                    pm10=parsed.current.pm10,
                    european_aqi=parsed.current.european_aqi,
                    us_aqi=parsed.current.us_aqi,
                    units=units,
                )
                if parsed.current is not None
                else AirQualityReadings(units=units)
            )
            hourly: list[HourlyAirQualityPoint] = []
            if parsed.hourly is not None:
                for idx, timestamp_str in enumerate(parsed.hourly.time):
                    hourly.append(
                        HourlyAirQualityPoint(
                            time=_parse_utc_timestamp(timestamp_str),
                            pm2_5=_safe_index(parsed.hourly.pm2_5, idx),
                            pm10=_safe_index(parsed.hourly.pm10, idx),
                            european_aqi=_safe_index(parsed.hourly.european_aqi, idx),
                            us_aqi=_safe_index(parsed.hourly.us_aqi, idx),
                        )
                    )
        except (ValidationError, ValueError) as exc:
            raise OpenMeteoError(
                f"open-meteo-air-quality response failed validation: {exc}",
                provider="open-meteo-air-quality",
                code="upstream_invalid_schema",
            ) from exc

        resolved = Coordinates(latitude=parsed.latitude, longitude=parsed.longitude)
        distance_km = haversine_km(latitude, longitude, resolved.latitude, resolved.longitude)
        return AirQualityFetchResult(
            endpoint=self._air_quality_endpoint,
            current=current,
            hourly=hourly,
            resolved_coordinates=resolved,
            model_grid_distance_km=distance_km,
            retrieved_at=retrieved_at,
        )

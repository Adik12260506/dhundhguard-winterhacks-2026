"""Tests for OpenMeteoClient and WeatherService using mocked HTTP transports."""

from datetime import UTC, datetime

import httpx
import pytest

from app.core.cache import TTLCache
from app.core.exceptions import AppError
from app.services.open_meteo_client import OpenMeteoClient
from app.services.weather_service import WeatherService


def _weather_payload(
    *,
    visibility: float | None = 9500.0,
    temperature: float = 14.0,
    humidity: float = 55.0,
    wind: float = 8.0,
    precipitation: float = 0.0,
    obs_time: str = "2026-12-20T09:00",
    resolved_lat: float = 28.60,
    resolved_lon: float = 77.20,
) -> dict:
    return {
        "latitude": resolved_lat,
        "longitude": resolved_lon,
        "current_units": {
            "time": "iso8601",
            "temperature_2m": "°C",
            "relative_humidity_2m": "%",
            "precipitation": "mm",
            "wind_speed_10m": "km/h",
            "visibility": "m",
        },
        "current": {
            "time": obs_time,
            "temperature_2m": temperature,
            "relative_humidity_2m": humidity,
            "precipitation": precipitation,
            "wind_speed_10m": wind,
            "visibility": visibility,
        },
        "hourly": {
            "time": ["2026-12-20T09:00", "2026-12-20T10:00"],
            "temperature_2m": [temperature, temperature - 0.5],
            "relative_humidity_2m": [humidity, humidity + 2],
            "precipitation": [precipitation, precipitation],
            "wind_speed_10m": [wind, wind + 1.0],
            "visibility": [visibility, visibility],
        },
    }


def _aq_payload(
    *,
    pm25: float = 18.0,
    pm10: float = 30.0,
    eaqi: float = 24.0,
    us_aqi: float = 63.0,
    obs_time: str = "2026-12-20T09:00",
) -> dict:
    return {
        "latitude": 28.60,
        "longitude": 77.20,
        "current_units": {
            "pm10": "μg/m³",
            "pm2_5": "μg/m³",
            "european_aqi": "EAQI",
            "us_aqi": "USAQI",
        },
        "current": {
            "time": obs_time,
            "pm2_5": pm25,
            "pm10": pm10,
            "european_aqi": eaqi,
            "us_aqi": us_aqi,
        },
        "hourly": {
            "time": ["2026-12-20T09:00", "2026-12-20T10:00"],
            "pm2_5": [pm25, pm25 + 2.0],
            "pm10": [pm10, pm10 + 3.0],
            "european_aqi": [eaqi, eaqi + 1.0],
            "us_aqi": [us_aqi, us_aqi + 2.0],
        },
    }


async def test_weather_service_normal_conditions_and_cache() -> None:
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        if request.url.path.endswith("/forecast"):
            return httpx.Response(200, json=_weather_payload())
        return httpx.Response(200, json=_aq_payload())

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http_client:
        client = OpenMeteoClient(
            weather_base_url="https://weather.test/v1",
            air_quality_base_url="https://aq.test/v1",
            http_client=http_client,
            retry_backoff_seconds=0.0,
        )
        service = WeatherService(
            client=client,
            weather_cache=TTLCache(ttl_seconds=300),
            air_quality_cache=TTLCache(ttl_seconds=300),
        )

        first = await service.get_weather_intelligence(latitude=28.6139, longitude=77.2090)
        assert first.weather is not None
        assert first.weather.temperature_c == 14.0
        assert first.weather.visibility_m == 9500.0
        assert first.weather.observation_time == datetime(2026, 12, 20, 9, 0, tzinfo=UTC)
        assert first.air_quality is not None
        assert first.air_quality.european_aqi == 24.0
        assert first.sources["weather"].cached is False
        assert first.sources["air_quality"].cached is False
        assert first.sources["weather"].model_grid_distance_km is not None
        assert first.data_availability.missing_measurements == []
        assert len(calls) == 2

        second = await service.get_weather_intelligence(latitude=28.6139, longitude=77.2090)
        assert second.sources["weather"].cached is True
        assert second.sources["air_quality"].cached is True
        assert len(calls) == 2


async def test_weather_service_missing_visibility_is_reported_explicitly() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/forecast"):
            return httpx.Response(200, json=_weather_payload(visibility=None))
        return httpx.Response(200, json=_aq_payload())

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http_client:
        client = OpenMeteoClient(
            weather_base_url="https://weather.test/v1",
            air_quality_base_url="https://aq.test/v1",
            http_client=http_client,
            retry_backoff_seconds=0.0,
        )
        service = WeatherService(client=client)
        result = await service.get_weather_intelligence(latitude=28.6139, longitude=77.2090)

        assert result.weather is not None
        assert result.weather.visibility_m is None
        assert result.data_availability.visibility is False
        assert "visibility" in result.data_availability.missing_measurements


async def test_weather_service_retries_timeout_and_raises_504_when_both_fail() -> None:
    attempts = {"weather": 0, "aq": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/forecast"):
            attempts["weather"] += 1
        else:
            attempts["aq"] += 1
        raise httpx.ReadTimeout("upstream timed out", request=request)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http_client:
        client = OpenMeteoClient(
            weather_base_url="https://weather.test/v1",
            air_quality_base_url="https://aq.test/v1",
            timeout_seconds=1.0,
            max_retries=2,
            retry_backoff_seconds=0.0,
            http_client=http_client,
        )
        service = WeatherService(client=client)

        with pytest.raises(AppError) as exc_info:
            await service.get_weather_intelligence(latitude=28.6139, longitude=77.2090)

        assert exc_info.value.status_code == 504
        assert exc_info.value.code == "upstream_timeout"
        assert attempts["weather"] == 3
        assert attempts["aq"] == 3


async def test_weather_service_partial_failure_does_not_fabricate_air_quality() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/forecast"):
            return httpx.Response(200, json=_weather_payload(visibility=180.0))
        return httpx.Response(503, text="Service unavailable")

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http_client:
        client = OpenMeteoClient(
            weather_base_url="https://weather.test/v1",
            air_quality_base_url="https://aq.test/v1",
            max_retries=1,
            retry_backoff_seconds=0.0,
            http_client=http_client,
        )
        service = WeatherService(client=client)
        result = await service.get_weather_intelligence(latitude=28.6139, longitude=77.2090)

        assert result.weather is not None
        assert result.weather.visibility_m == 180.0
        assert result.air_quality is None
        assert result.sources["weather"].status == "ok"
        assert result.sources["air_quality"].status == "error"
        assert result.data_availability.european_aqi is False
        assert "european_aqi" in result.data_availability.missing_measurements
        assert "pm2_5" in result.data_availability.missing_measurements


async def test_open_meteo_retries_transient_503_then_succeeds() -> None:
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return httpx.Response(503, text="Temporary failure")
        return httpx.Response(200, json=_weather_payload())

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http_client:
        client = OpenMeteoClient(
            weather_base_url="https://weather.test/v1",
            air_quality_base_url="https://aq.test/v1",
            max_retries=2,
            retry_backoff_seconds=0.0,
            http_client=http_client,
        )
        result = await client.fetch_weather(latitude=28.6139, longitude=77.2090)
        assert calls == 2
        assert result.current.temperature_c == 14.0

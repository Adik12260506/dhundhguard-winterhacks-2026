"""Modular weather intelligence service aggregating weather and air quality data."""

import asyncio
import logging
from datetime import UTC, datetime

from app.core.cache import TTLCache
from app.core.config import Settings
from app.core.exceptions import AppError
from app.schemas.weather import (
    AirQualityReadings,
    Coordinates,
    DataAvailability,
    HourlyAirQualityPoint,
    HourlyWeatherPoint,
    SourceInfo,
    WeatherIntelligenceResponse,
    WeatherObservations,
)
from app.services.open_meteo_client import (
    AirQualityFetchResult,
    OpenMeteoClient,
    OpenMeteoError,
    WeatherFetchResult,
)

logger = logging.getLogger(__name__)


def _cache_key(prefix: str, latitude: float, longitude: float, forecast_hours: int) -> str:
    return f"{prefix}:{latitude:.3f}:{longitude:.3f}:{forecast_hours}"


def build_data_availability(
    weather: WeatherObservations | None,
    hourly_weather: list[HourlyWeatherPoint],
    air_quality: AirQualityReadings | None,
    hourly_air_quality: list[HourlyAirQualityPoint],
) -> DataAvailability:
    """Compute explicit availability flags and a list of missing measurements."""
    flags = {
        "temperature": weather is not None and weather.temperature_c is not None,
        "relative_humidity": weather is not None and weather.relative_humidity_pct is not None,
        "visibility": weather is not None and weather.visibility_m is not None,
        "wind_speed": weather is not None and weather.wind_speed_kmh is not None,
        "precipitation": weather is not None and weather.precipitation_mm is not None,
        "hourly_weather_forecast": len(hourly_weather) > 0,
        "pm2_5": air_quality is not None and air_quality.pm2_5 is not None,
        "pm10": air_quality is not None and air_quality.pm10 is not None,
        "european_aqi": air_quality is not None and air_quality.european_aqi is not None,
        "us_aqi": air_quality is not None and air_quality.us_aqi is not None,
        "hourly_air_quality_forecast": len(hourly_air_quality) > 0,
    }
    missing = [name for name, available in flags.items() if not available]
    return DataAvailability(**flags, missing_measurements=missing)


class WeatherService:
    """Coordinates cached Open-Meteo Weather and Air Quality fetches."""

    def __init__(
        self,
        client: OpenMeteoClient,
        *,
        weather_cache: TTLCache[WeatherFetchResult] | None = None,
        air_quality_cache: TTLCache[AirQualityFetchResult] | None = None,
        default_forecast_hours: int = 24,
        weather_endpoint: str = "https://api.open-meteo.com/v1/forecast",
        air_quality_endpoint: str = "https://air-quality-api.open-meteo.com/v1/air-quality",
    ) -> None:
        self._client = client
        self._weather_cache = weather_cache or TTLCache()
        self._air_quality_cache = air_quality_cache or TTLCache()
        self._default_forecast_hours = default_forecast_hours
        self._weather_endpoint = weather_endpoint
        self._air_quality_endpoint = air_quality_endpoint

    async def _load_weather(
        self,
        latitude: float,
        longitude: float,
        forecast_hours: int,
    ) -> tuple[WeatherFetchResult | None, SourceInfo]:
        key = _cache_key("weather", latitude, longitude, forecast_hours)
        cached = self._weather_cache.get(key)
        if cached is not None:
            result = cached.value
            return result, SourceInfo(
                provider="open-meteo-weather",
                endpoint=result.endpoint,
                status="ok",
                observation_time=result.current.observation_time,
                retrieved_at=result.retrieved_at,
                cached=True,
                resolved_coordinates=result.resolved_coordinates,
                model_grid_distance_km=result.model_grid_distance_km,
            )

        try:
            result = await self._client.fetch_weather(
                latitude=latitude,
                longitude=longitude,
                forecast_hours=forecast_hours,
            )
        except OpenMeteoError as exc:
            logger.error("Failed to fetch Open-Meteo weather data: %s", exc.message)
            return None, SourceInfo(
                provider="open-meteo-weather",
                endpoint=self._weather_endpoint,
                status="error",
                retrieved_at=datetime.now(UTC),
                cached=False,
                error_message=exc.message,
            )

        self._weather_cache.set(key, result)
        return result, SourceInfo(
            provider="open-meteo-weather",
            endpoint=result.endpoint,
            status="ok",
            observation_time=result.current.observation_time,
            retrieved_at=result.retrieved_at,
            cached=False,
            resolved_coordinates=result.resolved_coordinates,
            model_grid_distance_km=result.model_grid_distance_km,
        )

    async def _load_air_quality(
        self,
        latitude: float,
        longitude: float,
        forecast_hours: int,
    ) -> tuple[AirQualityFetchResult | None, SourceInfo]:
        key = _cache_key("air_quality", latitude, longitude, forecast_hours)
        cached = self._air_quality_cache.get(key)
        if cached is not None:
            result = cached.value
            return result, SourceInfo(
                provider="open-meteo-air-quality",
                endpoint=result.endpoint,
                status="ok",
                observation_time=result.current.observation_time,
                retrieved_at=result.retrieved_at,
                cached=True,
                resolved_coordinates=result.resolved_coordinates,
                model_grid_distance_km=result.model_grid_distance_km,
            )

        try:
            result = await self._client.fetch_air_quality(
                latitude=latitude,
                longitude=longitude,
                forecast_hours=forecast_hours,
            )
        except OpenMeteoError as exc:
            logger.error("Failed to fetch Open-Meteo air quality data: %s", exc.message)
            return None, SourceInfo(
                provider="open-meteo-air-quality",
                endpoint=self._air_quality_endpoint,
                status="error",
                retrieved_at=datetime.now(UTC),
                cached=False,
                error_message=exc.message,
            )

        self._air_quality_cache.set(key, result)
        return result, SourceInfo(
            provider="open-meteo-air-quality",
            endpoint=result.endpoint,
            status="ok",
            observation_time=result.current.observation_time,
            retrieved_at=result.retrieved_at,
            cached=False,
            resolved_coordinates=result.resolved_coordinates,
            model_grid_distance_km=result.model_grid_distance_km,
        )

    async def get_weather_intelligence(
        self,
        *,
        latitude: float,
        longitude: float,
        forecast_hours: int | None = None,
    ) -> WeatherIntelligenceResponse:
        """Return live weather and air quality intelligence for the coordinates.

        Raises AppError(503/504) if both upstream APIs fail. If only one fails,
        returns real data from the healthy provider and marks the failed provider
        explicitly in `sources` and `data_availability`.
        """
        hours = forecast_hours if forecast_hours is not None else self._default_forecast_hours

        (weather_result, weather_source), (aq_result, aq_source) = await asyncio.gather(
            self._load_weather(latitude, longitude, hours),
            self._load_air_quality(latitude, longitude, hours),
        )

        if weather_result is None and aq_result is None:
            both_timed_out = (
                weather_source.error_message is not None
                and "timed out" in weather_source.error_message.lower()
                and aq_source.error_message is not None
                and "timed out" in aq_source.error_message.lower()
            )
            raise AppError(
                "Unable to retrieve live weather or air quality data from Open-Meteo.",
                status_code=504 if both_timed_out else 503,
                code="upstream_timeout" if both_timed_out else "upstream_unavailable",
                details={
                    "weather_error": weather_source.error_message,
                    "air_quality_error": aq_source.error_message,
                },
            )

        weather_obs = weather_result.current if weather_result is not None else None
        hourly_weather = weather_result.hourly if weather_result is not None else []
        aq_obs = aq_result.current if aq_result is not None else None
        hourly_aq = aq_result.hourly if aq_result is not None else []

        primary_ts = (
            weather_obs.observation_time
            if weather_obs is not None and weather_obs.observation_time is not None
            else (aq_obs.observation_time if aq_obs is not None else None)
        )

        availability = build_data_availability(weather_obs, hourly_weather, aq_obs, hourly_aq)

        return WeatherIntelligenceResponse(
            coordinates=Coordinates(latitude=latitude, longitude=longitude),
            weather=weather_obs,
            hourly_forecast=hourly_weather,
            air_quality=aq_obs,
            hourly_air_quality=hourly_aq,
            observation_timestamp=primary_ts,
            retrieved_at=datetime.now(UTC),
            sources={
                "weather": weather_source,
                "air_quality": aq_source,
            },
            data_availability=availability,
        )


def build_weather_service(settings: Settings) -> WeatherService:
    """Create a WeatherService wired to application settings."""
    client = OpenMeteoClient(
        weather_base_url=settings.open_meteo_weather_base_url,
        air_quality_base_url=settings.open_meteo_air_quality_base_url,
        timeout_seconds=settings.http_timeout_seconds,
        max_retries=settings.http_max_retries,
        retry_backoff_seconds=settings.http_retry_backoff_seconds,
    )
    return WeatherService(
        client=client,
        weather_cache=TTLCache(
            ttl_seconds=settings.weather_cache_ttl_seconds,
            max_entries=settings.weather_cache_max_entries,
        ),
        air_quality_cache=TTLCache(
            ttl_seconds=settings.weather_cache_ttl_seconds,
            max_entries=settings.weather_cache_max_entries,
        ),
        default_forecast_hours=settings.default_forecast_hours,
        weather_endpoint=f"{settings.open_meteo_weather_base_url.rstrip('/')}/forecast",
        air_quality_endpoint=f"{settings.open_meteo_air_quality_base_url.rstrip('/')}/air-quality",
    )

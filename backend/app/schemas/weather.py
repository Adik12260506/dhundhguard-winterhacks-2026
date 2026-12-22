"""Schemas for Open-Meteo weather and air quality responses."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class Coordinates(BaseModel):
    """WGS84 geographic coordinates."""

    latitude: float = Field(..., ge=-90.0, le=90.0, description="Latitude in decimal degrees.")
    longitude: float = Field(..., ge=-180.0, le=180.0, description="Longitude in decimal degrees.")


class WeatherUnits(BaseModel):
    """Units corresponding to weather measurements."""

    temperature_c: str = Field(default="°C")
    relative_humidity_pct: str = Field(default="%")
    visibility_m: str = Field(default="m")
    wind_speed_kmh: str = Field(default="km/h")
    precipitation_mm: str = Field(default="mm")


class AirQualityUnits(BaseModel):
    """Units corresponding to air quality measurements."""

    pm2_5: str = Field(default="μg/m³")
    pm10: str = Field(default="μg/m³")
    european_aqi: str = Field(default="EAQI")
    us_aqi: str = Field(default="USAQI")


class WeatherObservations(BaseModel):
    """Current weather observations from Open-Meteo."""

    observation_time: datetime | None = Field(
        default=None, description="UTC timestamp of the observation."
    )
    temperature_c: float | None = Field(default=None, description="Air temperature at 2 m (°C).")
    relative_humidity_pct: float | None = Field(
        default=None, description="Relative humidity at 2 m (%)."
    )
    visibility_m: float | None = Field(default=None, description="Horizontal visibility (m).")
    wind_speed_kmh: float | None = Field(default=None, description="Wind speed at 10 m (km/h).")
    precipitation_mm: float | None = Field(
        default=None, description="Combined precipitation over the reporting interval (mm)."
    )
    units: WeatherUnits = Field(default_factory=WeatherUnits)


class HourlyWeatherPoint(BaseModel):
    """Single hourly forecast entry from Open-Meteo Weather API."""

    time: datetime = Field(..., description="UTC forecast timestamp.")
    temperature_c: float | None = None
    relative_humidity_pct: float | None = None
    visibility_m: float | None = None
    wind_speed_kmh: float | None = None
    precipitation_mm: float | None = None


class AirQualityReadings(BaseModel):
    """Current air quality readings from Open-Meteo Air Quality API."""

    observation_time: datetime | None = Field(
        default=None, description="UTC timestamp of the air quality reading."
    )
    pm2_5: float | None = Field(default=None, description="PM2.5 concentration (μg/m³).")
    pm10: float | None = Field(default=None, description="PM10 concentration (μg/m³).")
    european_aqi: float | None = Field(
        default=None, description="European Air Quality Index (EAQI, 0–100+ scale)."
    )
    us_aqi: float | None = Field(
        default=None, description="US Air Quality Index (USAQI, 0–500 scale)."
    )
    units: AirQualityUnits = Field(default_factory=AirQualityUnits)


class HourlyAirQualityPoint(BaseModel):
    """Single hourly forecast entry from Open-Meteo Air Quality API."""

    time: datetime = Field(..., description="UTC forecast timestamp.")
    pm2_5: float | None = None
    pm10: float | None = None
    european_aqi: float | None = None
    us_aqi: float | None = None


class SourceInfo(BaseModel):
    """Provenance, freshness, and status metadata for an upstream data source."""

    provider: str
    endpoint: str
    status: Literal["ok", "error"]
    observation_time: datetime | None = None
    retrieved_at: datetime
    cached: bool = False
    resolved_coordinates: Coordinates | None = None
    model_grid_distance_km: float | None = Field(
        default=None,
        description=(
            "Distance from requested coordinates to the resolved Open-Meteo numerical model "
            "grid cell. Open-Meteo does not return physical ground weather station distance."
        ),
    )
    error_message: str | None = None


class DataAvailability(BaseModel):
    """Explicit flags describing which measurements were returned by live providers."""

    temperature: bool
    relative_humidity: bool
    visibility: bool
    wind_speed: bool
    precipitation: bool
    hourly_weather_forecast: bool
    pm2_5: bool
    pm10: bool
    european_aqi: bool
    us_aqi: bool
    hourly_air_quality_forecast: bool
    missing_measurements: list[str] = Field(default_factory=list)


class WeatherIntelligenceResponse(BaseModel):
    """Unified response payload for GET /api/v1/weather."""

    coordinates: Coordinates
    weather: WeatherObservations | None = None
    hourly_forecast: list[HourlyWeatherPoint] = Field(default_factory=list)
    air_quality: AirQualityReadings | None = None
    hourly_air_quality: list[HourlyAirQualityPoint] = Field(default_factory=list)
    observation_timestamp: datetime | None = Field(
        default=None,
        description="Primary observation timestamp (weather observation when available, else AQ).",
    )
    retrieved_at: datetime
    sources: dict[str, SourceInfo]
    data_availability: DataAvailability

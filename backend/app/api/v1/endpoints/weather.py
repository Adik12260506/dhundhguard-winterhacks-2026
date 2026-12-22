"""Weather intelligence endpoint backed by Open-Meteo APIs."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import get_weather_service
from app.core.config import Settings, get_settings
from app.schemas.weather import WeatherIntelligenceResponse
from app.services.weather_service import WeatherService

router = APIRouter(tags=["weather"])


@router.get(
    "/weather",
    response_model=WeatherIntelligenceResponse,
    summary="Fetch live weather and air quality intelligence",
    description=(
        "Retrieves live weather observations, hourly forecasts, and air quality readings from "
        "Open-Meteo for the specified WGS84 coordinates, along with timestamps, provenance, "
        "and explicit data availability flags."
    ),
)
async def get_weather(
    latitude: Annotated[
        float,
        Query(..., ge=-90.0, le=90.0, description="Latitude in decimal degrees (-90 to 90)."),
    ],
    longitude: Annotated[
        float,
        Query(..., ge=-180.0, le=180.0, description="Longitude in decimal degrees (-180 to 180)."),
    ],
    weather_service: Annotated[WeatherService, Depends(get_weather_service)],
    settings: Annotated[Settings, Depends(get_settings)],
    forecast_hours: Annotated[
        int | None,
        Query(ge=1, le=72, description="Number of hourly forecast entries to retrieve (1–72)."),
    ] = None,
) -> WeatherIntelligenceResponse:
    """Return unified Open-Meteo weather and air quality response."""
    return await weather_service.get_weather_intelligence(
        latitude=latitude,
        longitude=longitude,
        forecast_hours=forecast_hours or settings.default_forecast_hours,
    )

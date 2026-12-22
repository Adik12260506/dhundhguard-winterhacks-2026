"""Risk and data confidence assessment endpoint."""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import get_reports_store, get_weather_service
from app.core.config import Settings, get_settings
from app.schemas.risk import HazardReportSummary, RiskAssessmentResponse
from app.services.confidence_engine import evaluate_confidence
from app.services.reports_store import ReportsStore
from app.services.risk_engine import evaluate_risk
from app.services.weather_service import WeatherService

router = APIRouter(prefix="/risk", tags=["risk"])


@router.get(
    "/assessment",
    response_model=RiskAssessmentResponse,
    summary="Compute winter commute risk and independent data confidence",
    description=(
        "Fetches live Open-Meteo weather and air quality data for the specified coordinates, "
        "evaluates an explainable heuristic winter risk score (0–100), and computes an "
        "independent data confidence assessment."
    ),
)
async def get_risk_assessment(
    latitude: Annotated[
        float,
        Query(..., ge=-90.0, le=90.0, description="Latitude in decimal degrees (-90 to 90)."),
    ],
    longitude: Annotated[
        float,
        Query(..., ge=-180.0, le=180.0, description="Longitude in decimal degrees (-180 to 180)."),
    ],
    weather_service: Annotated[WeatherService, Depends(get_weather_service)],
    reports_store: Annotated[ReportsStore, Depends(get_reports_store)],
    settings: Annotated[Settings, Depends(get_settings)],
    forecast_hours: Annotated[
        int | None,
        Query(ge=1, le=72, description="Number of hourly forecast entries to retrieve (1–72)."),
    ] = None,
    hazard_count: Annotated[
        int,
        Query(
            ge=0,
            le=500,
            description="Optional count of active community-reported hazards near the location.",
        ),
    ] = 0,
    max_hazard_severity: Annotated[
        Literal["low", "moderate", "high", "severe"] | None,
        Query(description="Optional highest severity among active community hazard reports."),
    ] = None,
    hazard_reported_at: Annotated[
        datetime | None,
        Query(description="Optional ISO-8601 UTC timestamp of newest community hazard report."),
    ] = None,
) -> RiskAssessmentResponse:
    """Return winter risk assessment paired with independent data confidence."""
    weather_data = await weather_service.get_weather_intelligence(
        latitude=latitude,
        longitude=longitude,
        forecast_hours=forecast_hours or settings.default_forecast_hours,
    )

    if hazard_count > 0:
        hazards: HazardReportSummary | None = HazardReportSummary(
            report_count=hazard_count,
            max_severity=max_hazard_severity,
            most_recent_reported_at=hazard_reported_at,
        )
    else:
        hazards = reports_store.summarize_nearby(
            latitude=latitude,
            longitude=longitude,
            radius_km=settings.reports_radius_km,
            max_age_hours=settings.reports_max_age_hours,
        )

    risk = evaluate_risk(
        weather=weather_data.weather,
        air_quality=weather_data.air_quality,
        hazards=hazards,
    )
    confidence = evaluate_confidence(
        availability=weather_data.data_availability,
        sources=weather_data.sources,
        hazards=hazards,
    )

    return RiskAssessmentResponse(
        coordinates=weather_data.coordinates,
        risk=risk,
        confidence=confidence,
        weather=weather_data.weather,
        air_quality=weather_data.air_quality,
        observation_timestamp=weather_data.observation_timestamp,
        retrieved_at=weather_data.retrieved_at,
        sources=weather_data.sources,
        data_availability=weather_data.data_availability,
    )

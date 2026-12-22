"""Route-based winter travel assessment and smart departure window endpoints."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import get_route_service
from app.schemas.route import RouteAssessmentResponse, RouteDepartureWindowsResponse
from app.services.route_service import RouteAssessmentService

router = APIRouter(prefix="/routes", tags=["routes"])


@router.get(
    "/assessment",
    response_model=RouteAssessmentResponse,
    summary="Assess winter environmental risk along a generated OSRM route",
    description=(
        "Generates a driving route via OSRM, samples bounded checkpoints along the polyline, "
        "retrieves cached Open-Meteo weather and air quality forecasts for each sample ETA, "
        "and returns a risk summary with explicit data coverage and confidence safeguards."
    ),
)
async def get_route_assessment(
    origin_lat: Annotated[float, Query(..., ge=-90.0, le=90.0)],
    origin_lon: Annotated[float, Query(..., ge=-180.0, le=180.0)],
    dest_lat: Annotated[float, Query(..., ge=-90.0, le=90.0)],
    dest_lon: Annotated[float, Query(..., ge=-180.0, le=180.0)],
    route_service: Annotated[RouteAssessmentService, Depends(get_route_service)],
    departure_time: Annotated[
        datetime | None,
        Query(description="Optional ISO-8601 UTC departure time (defaults to now)."),
    ] = None,
    max_samples: Annotated[int, Query(ge=2, le=8)] = 5,
    min_spacing_km: Annotated[float, Query(ge=1.0, le=100.0)] = 15.0,
) -> RouteAssessmentResponse:
    """Return sampled route environmental risk assessment."""
    return await route_service.assess_route(
        origin_lat=origin_lat,
        origin_lon=origin_lon,
        dest_lat=dest_lat,
        dest_lon=dest_lon,
        departure_time=departure_time,
        max_samples=max_samples,
        min_spacing_km=min_spacing_km,
    )


@router.get(
    "/departure-windows",
    response_model=RouteDepartureWindowsResponse,
    summary="Compare route-wide risk and confidence across upcoming departure windows",
    description=(
        "Reuses cached route geometry and hourly forecasts across sampled coordinates to compare "
        "multiple departure windows. Recommends a lower-risk window only when forecast coverage, "
        "visibility data, and confidence meet minimum thresholds."
    ),
)
async def get_route_departure_windows(
    origin_lat: Annotated[float, Query(..., ge=-90.0, le=90.0)],
    origin_lon: Annotated[float, Query(..., ge=-180.0, le=180.0)],
    dest_lat: Annotated[float, Query(..., ge=-90.0, le=90.0)],
    dest_lon: Annotated[float, Query(..., ge=-180.0, le=180.0)],
    route_service: Annotated[RouteAssessmentService, Depends(get_route_service)],
    start_time: Annotated[
        datetime | None,
        Query(description="Optional ISO-8601 UTC starting departure time."),
    ] = None,
    window_count: Annotated[int, Query(ge=2, le=12)] = 8,
    interval_hours: Annotated[int, Query(ge=1, le=6)] = 2,
    max_samples: Annotated[int, Query(ge=2, le=8)] = 5,
    min_spacing_km: Annotated[float, Query(ge=1.0, le=100.0)] = 15.0,
) -> RouteDepartureWindowsResponse:
    """Return departure window comparisons with recommendation safeguards."""
    return await route_service.compare_departure_windows(
        origin_lat=origin_lat,
        origin_lon=origin_lon,
        dest_lat=dest_lat,
        dest_lon=dest_lon,
        start_time=start_time,
        window_count=window_count,
        interval_hours=interval_hours,
        max_samples=max_samples,
        min_spacing_km=min_spacing_km,
    )

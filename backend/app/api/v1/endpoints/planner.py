"""Departure planner endpoint combining live hourly forecasts and optional OSRM routing."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import get_geocoding_service, get_weather_service
from app.schemas.community import DeparturePlannerResponse, DepartureWindowOption
from app.schemas.weather import AirQualityReadings, Coordinates, WeatherObservations
from app.services.geocoding_service import GeocodingService
from app.services.risk_engine import evaluate_risk
from app.services.weather_service import WeatherService

router = APIRouter(prefix="/planner", tags=["planner"])


def _to_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


@router.get(
    "/departure",
    response_model=DeparturePlannerResponse,
    summary="Evaluate hourly departure windows using live Open-Meteo forecasts",
)
async def plan_departure(
    origin_lat: Annotated[float, Query(..., ge=-90.0, le=90.0)],
    origin_lon: Annotated[float, Query(..., ge=-180.0, le=180.0)],
    weather_service: Annotated[WeatherService, Depends(get_weather_service)],
    geocoding_service: Annotated[GeocodingService, Depends(get_geocoding_service)],
    dest_lat: Annotated[float | None, Query(ge=-90.0, le=90.0)] = None,
    dest_lon: Annotated[float | None, Query(ge=-180.0, le=180.0)] = None,
    planned_departure: Annotated[datetime | None, Query()] = None,
    forecast_hours: Annotated[int, Query(ge=3, le=48)] = 24,
) -> DeparturePlannerResponse:
    """Rank hourly forecast slots by deterministic winter commute risk."""
    weather_data = await weather_service.get_weather_intelligence(
        latitude=origin_lat,
        longitude=origin_lon,
        forecast_hours=forecast_hours,
    )

    destination: Coordinates | None = None
    route = None
    if dest_lat is not None and dest_lon is not None:
        destination = Coordinates(latitude=dest_lat, longitude=dest_lon)
        route = await geocoding_service.fetch_route(
            origin_lat=origin_lat,
            origin_lon=origin_lon,
            dest_lat=dest_lat,
            dest_lon=dest_lon,
        )

    aq_by_hour = {pt.time: pt for pt in weather_data.hourly_air_quality}
    planned_utc = _to_utc(planned_departure)

    options: list[DepartureWindowOption] = []
    for wx_pt in weather_data.hourly_forecast:
        if planned_utc is not None and wx_pt.time < planned_utc:
            continue
        aq_pt = aq_by_hour.get(wx_pt.time)
        wx_obs = WeatherObservations(
            observation_time=wx_pt.time,
            temperature_c=wx_pt.temperature_c,
            relative_humidity_pct=wx_pt.relative_humidity_pct,
            visibility_m=wx_pt.visibility_m,
            wind_speed_kmh=wx_pt.wind_speed_kmh,
            precipitation_mm=wx_pt.precipitation_mm,
        )
        aq_obs = (
            AirQualityReadings(
                observation_time=aq_pt.time,
                pm2_5=aq_pt.pm2_5,
                pm10=aq_pt.pm10,
                european_aqi=aq_pt.european_aqi,
                us_aqi=aq_pt.us_aqi,
            )
            if aq_pt is not None
            else None
        )
        assessment = evaluate_risk(weather=wx_obs, air_quality=aq_obs)
        vis_sev = next(
            (f.severity for f in assessment.factors if f.hazard_domain == "visibility"),
            None,
        )
        aq_sev = next(
            (f.severity for f in assessment.factors if f.hazard_domain == "air_quality"),
            None,
        )
        options.append(
            DepartureWindowOption(
                time=wx_pt.time,
                risk_score=assessment.score,
                risk_category=assessment.category,
                visibility_m=wx_pt.visibility_m,
                temperature_c=wx_pt.temperature_c,
                precipitation_mm=wx_pt.precipitation_mm,
                wind_speed_kmh=wx_pt.wind_speed_kmh,
                european_aqi=aq_pt.european_aqi if aq_pt is not None else None,
                visibility_severity=vis_sev,
                air_quality_severity=aq_sev,
            )
        )

    scored = [opt for opt in options if opt.risk_score is not None]
    recommended: DepartureWindowOption | None = None
    if scored:
        best = min(scored, key=lambda opt: (opt.risk_score or 100.0, opt.time))
        updated_options: list[DepartureWindowOption] = []
        for opt in options:
            if opt.time == best.time:
                rec = opt.model_copy(update={"is_recommended": True})
                updated_options.append(rec)
                recommended = rec
            else:
                updated_options.append(opt)
        options = updated_options
        explanation = (
            f"Lowest forecasted winter risk is {recommended.risk_score:.1f}/100 "
            f"({recommended.risk_category}) at {recommended.time.isoformat()}. "
            "Verify live road visibility before leaving."
        )
    elif not options:
        explanation = (
            "No hourly forecast entries matched the selected departure horizon. "
            "Try an earlier planned departure time."
        )
    else:
        explanation = (
            "Hourly forecast entries were returned without enough measurements to rank departure "
            "windows."
        )

    return DeparturePlannerResponse(
        origin=Coordinates(latitude=origin_lat, longitude=origin_lon),
        destination=destination,
        planned_departure=planned_utc,
        route=route,
        hourly_options=options,
        recommended_window=recommended,
        explanation=explanation,
        retrieved_at=datetime.now(UTC),
    )

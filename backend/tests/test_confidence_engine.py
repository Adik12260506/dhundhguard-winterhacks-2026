"""Unit tests for the independent data confidence engine."""

from datetime import UTC, datetime, timedelta

from app.schemas.risk import HazardReportSummary
from app.schemas.weather import DataAvailability, SourceInfo
from app.services.confidence_engine import evaluate_confidence

NOW = datetime(2026, 12, 20, 10, 0, tzinfo=UTC)


def _full_availability(*, visibility: bool = True, forecast: bool = True) -> DataAvailability:
    flags = {
        "temperature": True,
        "relative_humidity": True,
        "visibility": visibility,
        "wind_speed": True,
        "precipitation": True,
        "hourly_weather_forecast": forecast,
        "pm2_5": True,
        "pm10": True,
        "european_aqi": True,
        "us_aqi": True,
        "hourly_air_quality_forecast": forecast,
    }
    missing = [k for k, v in flags.items() if not v]
    return DataAvailability(**flags, missing_measurements=missing)


def _sources(
    *,
    weather_age_min: float = 15.0,
    aq_age_min: float = 20.0,
    grid_distance_km: float | None = 3.5,
) -> dict[str, SourceInfo]:
    return {
        "weather": SourceInfo(
            provider="open-meteo-weather",
            endpoint="https://api.open-meteo.com/v1/forecast",
            status="ok",
            observation_time=NOW - timedelta(minutes=weather_age_min),
            retrieved_at=NOW,
            model_grid_distance_km=grid_distance_km,
        ),
        "air_quality": SourceInfo(
            provider="open-meteo-air-quality",
            endpoint="https://air-quality-api.open-meteo.com/v1/air-quality",
            status="ok",
            observation_time=NOW - timedelta(minutes=aq_age_min),
            retrieved_at=NOW,
            model_grid_distance_km=grid_distance_km,
        ),
    }


def test_fresh_complete_data_with_recent_reports_yields_high_confidence() -> None:
    hazards = HazardReportSummary(
        report_count=2,
        max_severity="low",
        most_recent_reported_at=NOW - timedelta(minutes=25),
    )

    result = evaluate_confidence(
        availability=_full_availability(),
        sources=_sources(),
        hazards=hazards,
        now=NOW,
    )

    assert result.score >= 85.0
    assert result.classification == "high"
    assert result.missing_data == []
    assert "never implies that a journey is safe" in result.safety_notice.lower()


def test_missing_visibility_caps_confidence_and_reports_reason() -> None:
    hazards = HazardReportSummary(
        report_count=1,
        max_severity="low",
        most_recent_reported_at=NOW - timedelta(minutes=10),
    )

    result = evaluate_confidence(
        availability=_full_availability(visibility=False),
        sources=_sources(),
        hazards=hazards,
        now=NOW,
    )

    assert "visibility" in result.missing_data
    assert result.classification != "high"
    assert any(
        "missing visibility" in r.lower() or "visibility" in r.lower()
        for r in result.reasons_for_reduced_confidence
    )


def test_stale_observations_degrade_confidence_score() -> None:
    result = evaluate_confidence(
        availability=_full_availability(),
        sources=_sources(weather_age_min=480.0, aq_age_min=480.0),
        now=NOW,
    )

    assert result.score < 70.0
    assert result.classification in ("low", "moderate")
    assert any("480 minutes old" in r for r in result.reasons_for_reduced_confidence)


def test_low_confidence_data_when_multiple_signals_missing_and_far_grid() -> None:
    availability = DataAvailability(
        temperature=True,
        relative_humidity=False,
        visibility=False,
        wind_speed=False,
        precipitation=False,
        hourly_weather_forecast=False,
        pm2_5=False,
        pm10=False,
        european_aqi=False,
        us_aqi=False,
        hourly_air_quality_forecast=False,
        missing_measurements=[
            "relative_humidity",
            "visibility",
            "wind_speed",
            "precipitation",
            "hourly_weather_forecast",
            "pm2_5",
            "pm10",
            "european_aqi",
            "us_aqi",
            "hourly_air_quality_forecast",
        ],
    )
    sources = {
        "weather": SourceInfo(
            provider="open-meteo-weather",
            endpoint="https://api.open-meteo.com/v1/forecast",
            status="ok",
            observation_time=NOW - timedelta(hours=10),
            retrieved_at=NOW,
            model_grid_distance_km=65.0,
        ),
        "air_quality": SourceInfo(
            provider="open-meteo-air-quality",
            endpoint="https://air-quality-api.open-meteo.com/v1/air-quality",
            status="error",
            retrieved_at=NOW,
            error_message="Upstream error",
        ),
    }

    result = evaluate_confidence(availability=availability, sources=sources, now=NOW)

    assert result.score < 35.0
    assert result.classification == "insufficient"
    assert "visibility" in result.missing_data
    assert "community_hazard_reports" in result.missing_data
    assert any("air_quality" in r and "failed" in r for r in result.reasons_for_reduced_confidence)

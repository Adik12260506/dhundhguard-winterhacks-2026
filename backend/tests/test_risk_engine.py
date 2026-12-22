"""Unit tests for the deterministic winter commute risk engine."""

from datetime import UTC, datetime

from app.schemas.risk import HazardReportSummary
from app.schemas.weather import AirQualityReadings, WeatherObservations
from app.services.risk_engine import evaluate_risk


def _factor_map(assessment):
    return {f.hazard_domain: f for f in assessment.factors}


def test_normal_weather_conditions_low_risk() -> None:
    weather = WeatherObservations(
        temperature_c=16.0,
        relative_humidity_pct=50.0,
        visibility_m=12000.0,
        wind_speed_kmh=6.0,
        precipitation_mm=0.0,
    )
    aq = AirQualityReadings(pm2_5=10.0, pm10=18.0, european_aqi=15.0)

    result = evaluate_risk(weather=weather, air_quality=aq)

    assert result.score is not None
    assert result.score < 20.0
    assert result.category == "low"
    assert "not officially certified" in result.disclaimer.lower()


def test_dense_fog_raises_visibility_risk_high() -> None:
    weather = WeatherObservations(
        temperature_c=4.0,
        relative_humidity_pct=98.0,
        visibility_m=120.0,
        wind_speed_kmh=4.0,
        precipitation_mm=0.0,
    )
    aq = AirQualityReadings(pm2_5=12.0, pm10=20.0, european_aqi=18.0)

    result = evaluate_risk(weather=weather, air_quality=aq)
    factors = _factor_map(result)

    assert factors["visibility"].raw_score is not None
    assert factors["visibility"].raw_score >= 85.0
    assert factors["visibility"].severity == "severe"
    assert factors["air_quality"].raw_score is not None
    assert factors["air_quality"].raw_score < 20.0
    assert any("fog" in p.lower() or "low-beam" in p.lower() for p in result.precautions)


def test_missing_visibility_is_never_treated_as_good_visibility() -> None:
    weather = WeatherObservations(
        temperature_c=15.0,
        relative_humidity_pct=50.0,
        visibility_m=None,
        wind_speed_kmh=5.0,
        precipitation_mm=0.0,
    )
    aq = AirQualityReadings(pm2_5=10.0, pm10=18.0, european_aqi=15.0)

    result = evaluate_risk(weather=weather, air_quality=aq)
    factors = _factor_map(result)

    assert factors["visibility"].status == "missing"
    assert factors["visibility"].raw_score is None
    assert factors["visibility"].weighted_contribution is None
    assert "not treated as clear" in factors["visibility"].explanation.lower()
    assert "missing" in result.explanation.lower()
    assert any("visibility data is unavailable" in p.lower() for p in result.precautions)
    assert result.evaluated_factor_coverage < 0.7


def test_poor_aqi_evaluated_separately_from_clear_visibility() -> None:
    weather = WeatherObservations(
        temperature_c=15.0,
        relative_humidity_pct=45.0,
        visibility_m=12000.0,
        wind_speed_kmh=8.0,
        precipitation_mm=0.0,
    )
    aq = AirQualityReadings(pm2_5=190.0, pm10=260.0, european_aqi=120.0)

    result = evaluate_risk(weather=weather, air_quality=aq)
    factors = _factor_map(result)

    assert factors["visibility"].raw_score == 0.0
    assert factors["visibility"].severity == "low"
    assert factors["air_quality"].raw_score is not None
    assert factors["air_quality"].raw_score >= 90.0
    assert factors["air_quality"].severity == "severe"
    assert "separately" in result.explanation.lower()
    assert any("mask" in p.lower() or "recirculation" in p.lower() for p in result.precautions)


def test_community_hazard_reports_contribute_to_risk() -> None:
    weather = WeatherObservations(
        temperature_c=2.0,
        relative_humidity_pct=80.0,
        visibility_m=8000.0,
        wind_speed_kmh=10.0,
        precipitation_mm=0.0,
    )
    hazards = HazardReportSummary(
        report_count=3,
        max_severity="high",
        most_recent_reported_at=datetime(2026, 12, 20, 8, 50, tzinfo=UTC),
    )

    result = evaluate_risk(weather=weather, air_quality=None, hazards=hazards)
    factors = _factor_map(result)

    assert factors["community_hazards"].status == "evaluated"
    assert factors["community_hazards"].raw_score is not None
    assert factors["community_hazards"].raw_score >= 70.0
    assert "unverified" in factors["community_hazards"].name.lower()


def test_no_inputs_returns_insufficient_data() -> None:
    result = evaluate_risk(weather=None, air_quality=None)

    assert result.score is None
    assert result.category == "insufficient_data"
    assert result.evaluated_factor_coverage == 0.0

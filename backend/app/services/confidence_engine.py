"""Independent data confidence engine for DHUNDHGUARD.

Evaluates the quality, completeness, freshness, and spatial proximity of inputs.
Important invariants:
- Completely independent from the winter risk score.
- Missing visibility data reduces confidence and prevents a "high" classification.
- A high confidence score NEVER implies that a journey is safe.
"""

from dataclasses import dataclass, field
from datetime import UTC, datetime

from app.schemas.risk import (
    ConfidenceAssessment,
    ConfidenceCheck,
    ConfidenceClassification,
    HazardReportSummary,
)
from app.schemas.weather import DataAvailability, SourceInfo


@dataclass(frozen=True)
class ConfidenceWeights:
    """Relative weights across confidence dimensions."""

    observation_freshness: float = 0.25
    measurement_completeness: float = 0.35
    spatial_proximity: float = 0.15
    forecast_availability: float = 0.15
    community_report_freshness: float = 0.10


@dataclass(frozen=True)
class ConfidenceThresholds:
    """Thresholds for freshness (minutes), distance (km), and classifications."""

    fresh_minutes: float = 60.0
    aging_minutes: float = 180.0
    stale_minutes: float = 360.0

    grid_close_km: float = 10.0
    grid_moderate_km: float = 25.0
    grid_far_km: float = 50.0

    report_fresh_minutes: float = 120.0
    report_aging_minutes: float = 360.0

    high_min_score: float = 80.0
    moderate_min_score: float = 60.0
    low_min_score: float = 35.0


@dataclass(frozen=True)
class ConfidenceConfig:
    """Configurable weights and thresholds for data confidence scoring."""

    weights: ConfidenceWeights = field(default_factory=ConfidenceWeights)
    thresholds: ConfidenceThresholds = field(default_factory=ConfidenceThresholds)


DEFAULT_CONFIDENCE_CONFIG = ConfidenceConfig()

# Measurement weights inside completeness dimension (sum = 1.0).
# Visibility carries the highest weight because winter fog decisions depend heavily on it.
_COMPLETENESS_WEIGHTS: dict[str, float] = {
    "visibility": 0.35,
    "temperature": 0.15,
    "relative_humidity": 0.10,
    "wind_speed": 0.10,
    "precipitation": 0.10,
    "european_aqi": 0.10,
    "pm2_5": 0.05,
    "pm10": 0.05,
}


def _age_minutes(timestamp: datetime | None, now: datetime) -> float | None:
    if timestamp is None:
        return None
    aware_ts = timestamp if timestamp.tzinfo is not None else timestamp.replace(tzinfo=UTC)
    aware_now = now if now.tzinfo is not None else now.replace(tzinfo=UTC)
    return max(0.0, (aware_now - aware_ts).total_seconds() / 60.0)


def _freshness_score_from_age(age_min: float | None, t: ConfidenceThresholds) -> float:
    if age_min is None:
        return 0.0
    if age_min <= t.fresh_minutes:
        return 100.0
    if age_min <= t.aging_minutes:
        return 70.0
    if age_min <= t.stale_minutes:
        return 35.0
    return 10.0


def _classify(score: float, t: ConfidenceThresholds) -> ConfidenceClassification:
    if score >= t.high_min_score:
        return "high"
    if score >= t.moderate_min_score:
        return "moderate"
    if score >= t.low_min_score:
        return "low"
    return "insufficient"


def evaluate_confidence(
    *,
    availability: DataAvailability,
    sources: dict[str, SourceInfo],
    hazards: HazardReportSummary | None = None,
    now: datetime | None = None,
    config: ConfidenceConfig = DEFAULT_CONFIDENCE_CONFIG,
) -> ConfidenceAssessment:
    """Compute an independent data confidence assessment."""
    reference_now = now or datetime.now(UTC)
    w = config.weights
    t = config.thresholds

    missing_data = list(availability.missing_measurements)
    reasons: list[str] = []
    checks: list[ConfidenceCheck] = []

    weather_source = sources.get("weather")
    aq_source = sources.get("air_quality")

    # 1. Observation freshness
    weather_age = _age_minutes(
        weather_source.observation_time if weather_source else None,
        reference_now,
    )
    aq_age = _age_minutes(
        aq_source.observation_time if aq_source else None,
        reference_now,
    )

    available_ages = [a for a in (weather_age, aq_age) if a is not None]
    if not available_ages:
        freshness_score = 0.0
        freshness_status = "missing"
        freshness_detail = "No observation timestamps available from upstream providers."
        reasons.append("Observation timestamps are missing.")
    else:
        weather_fresh = (
            _freshness_score_from_age(weather_age, t) if weather_age is not None else None
        )
        aq_fresh = _freshness_score_from_age(aq_age, t) if aq_age is not None else None
        # Weather observation freshness dominates road condition confidence.
        if weather_fresh is not None and aq_fresh is not None:
            freshness_score = round(0.7 * weather_fresh + 0.3 * aq_fresh, 1)
        else:
            freshness_score = weather_fresh if weather_fresh is not None else (aq_fresh or 0.0)

        oldest_age = max(available_ages)
        if weather_age is not None and weather_age > t.fresh_minutes:
            reasons.append(f"Weather observation is {weather_age:.0f} minutes old.")
        if aq_age is not None and aq_age > t.fresh_minutes:
            reasons.append(f"Air quality reading is {aq_age:.0f} minutes old.")

        freshness_status = (
            "ok"
            if oldest_age <= t.fresh_minutes
            else ("degraded" if freshness_score >= 35 else "missing")
        )
        parts = []
        if weather_age is not None:
            parts.append(f"weather age={weather_age:.0f} min")
        if aq_age is not None:
            parts.append(f"air_quality age={aq_age:.0f} min")
        freshness_detail = ", ".join(parts)

    checks.append(
        ConfidenceCheck(
            name="Observation Freshness",
            status=freshness_status,
            score=freshness_score,
            weight=w.observation_freshness,
            detail=freshness_detail,
        )
    )

    # 2. Required measurements completeness
    completeness_total = 0.0
    for field_name, field_weight in _COMPLETENESS_WEIGHTS.items():
        if getattr(availability, field_name, False):
            completeness_total += field_weight * 100.0
    completeness_score = round(completeness_total, 1)

    if not availability.visibility:
        reasons.append(
            "Visibility measurement is missing; missing visibility is never treated as good "
            "visibility and caps confidence."
        )
    other_missing = [
        m
        for m in missing_data
        if m not in ("visibility", "hourly_weather_forecast", "hourly_air_quality_forecast")
    ]
    if other_missing:
        reasons.append(f"Missing required readings: {', '.join(other_missing)}.")

    completeness_status = (
        "ok"
        if completeness_score >= 90.0
        else ("degraded" if completeness_score >= 50.0 else "missing")
    )
    checks.append(
        ConfidenceCheck(
            name="Measurement Completeness",
            status=completeness_status,
            score=completeness_score,
            weight=w.measurement_completeness,
            detail=(
                f"{completeness_score:.0f}% weighted completeness across required weather and "
                "air quality fields."
            ),
        )
    )

    # 3. Spatial proximity (model grid cell distance; physical station distance unavailable)
    grid_dist = weather_source.model_grid_distance_km if weather_source else None
    if grid_dist is None:
        spatial_score = 40.0
        spatial_status = "not_available"
        spatial_detail = (
            "Resolved grid distance unavailable; physical ground station distance is not "
            "provided by Open-Meteo."
        )
        reasons.append(
            "Spatial proximity metadata (station or model grid distance) is unavailable."
        )
    elif grid_dist <= t.grid_close_km:
        spatial_score = 90.0
        spatial_status = "ok"
        spatial_detail = (
            f"Resolved Open-Meteo model grid is {grid_dist:.2f} km away (physical station "
            "distance not provided)."
        )
    elif grid_dist <= t.grid_moderate_km:
        spatial_score = 70.0
        spatial_status = "degraded"
        spatial_detail = f"Resolved Open-Meteo model grid is {grid_dist:.2f} km away."
        reasons.append(
            f"Resolved model grid cell is {grid_dist:.1f} km from requested coordinates."
        )
    elif grid_dist <= t.grid_far_km:
        spatial_score = 45.0
        spatial_status = "degraded"
        spatial_detail = f"Resolved Open-Meteo model grid is {grid_dist:.2f} km away."
        reasons.append(f"Large distance ({grid_dist:.1f} km) to resolved model grid cell.")
    else:
        spatial_score = 20.0
        spatial_status = "degraded"
        spatial_detail = f"Resolved Open-Meteo model grid is {grid_dist:.2f} km away."
        reasons.append(f"Very large distance ({grid_dist:.1f} km) to resolved model grid cell.")

    checks.append(
        ConfidenceCheck(
            name="Spatial Proximity",
            status=spatial_status,
            score=spatial_score,
            weight=w.spatial_proximity,
            detail=spatial_detail,
        )
    )

    # 4. Forecast availability
    has_wx_fc = availability.hourly_weather_forecast
    has_aq_fc = availability.hourly_air_quality_forecast
    if has_wx_fc and has_aq_fc:
        forecast_score = 100.0
        forecast_status = "ok"
        forecast_detail = "Hourly weather and air quality forecasts are available."
    elif has_wx_fc or has_aq_fc:
        forecast_score = 60.0
        forecast_status = "degraded"
        forecast_detail = (
            "Only hourly weather forecast is available."
            if has_wx_fc
            else "Only hourly air quality forecast is available."
        )
        reasons.append(forecast_detail)
    else:
        forecast_score = 0.0
        forecast_status = "missing"
        forecast_detail = "No hourly forecast data is available."
        reasons.append("Hourly weather and air quality forecasts are unavailable.")

    checks.append(
        ConfidenceCheck(
            name="Forecast Availability",
            status=forecast_status,
            score=forecast_score,
            weight=w.forecast_availability,
            detail=forecast_detail,
        )
    )

    # 5. Community report freshness
    if hazards is None or hazards.report_count == 0:
        report_score = 35.0
        report_status = "not_available"
        report_detail = "No active community hazard reports available."
        if "community_hazard_reports" not in missing_data:
            missing_data.append("community_hazard_reports")
        reasons.append(
            "No community hazard reports are currently available to corroborate road conditions."
        )
    else:
        report_age = _age_minutes(hazards.most_recent_reported_at, reference_now)
        if report_age is None:
            report_score = 50.0
            report_status = "degraded"
            report_detail = (
                f"{hazards.report_count} report(s) present, but timestamp is unavailable."
            )
            reasons.append("Community hazard report timestamp is missing.")
        elif report_age <= t.report_fresh_minutes:
            report_score = 100.0
            report_status = "ok"
            report_detail = (
                f"{hazards.report_count} report(s); newest is {report_age:.0f} minutes old."
            )
        elif report_age <= t.report_aging_minutes:
            report_score = 65.0
            report_status = "degraded"
            report_detail = (
                f"{hazards.report_count} report(s); newest is {report_age:.0f} minutes old."
            )
            reasons.append(
                f"Most recent community hazard report is {report_age:.0f} minutes old."
            )
        else:
            report_score = 25.0
            report_status = "degraded"
            report_detail = (
                f"{hazards.report_count} report(s); newest is {report_age:.0f} minutes old."
            )
            reasons.append(
                f"Community hazard reports are stale ({report_age:.0f} minutes old)."
            )

    checks.append(
        ConfidenceCheck(
            name="Community Report Freshness",
            status=report_status,
            score=report_score,
            weight=w.community_report_freshness,
            detail=report_detail,
        )
    )

    # Check explicit provider failures
    for source_key, source in sources.items():
        if source.status == "error":
            reasons.append(
                f"Upstream source '{source_key}' failed: {source.error_message or 'unknown error'}."
            )

    total_weight = sum(c.weight for c in checks)
    composite_score = (
        round(sum(c.score * c.weight for c in checks) / total_weight, 1)
        if total_weight > 0
        else 0.0
    )
    classification = _classify(composite_score, t)

    # Never classify confidence as "high" if visibility is missing.
    if not availability.visibility and classification == "high":
        classification = "moderate"

    return ConfidenceAssessment(
        score=composite_score,
        classification=classification,
        checks=checks,
        missing_data=missing_data,
        reasons_for_reduced_confidence=reasons,
    )

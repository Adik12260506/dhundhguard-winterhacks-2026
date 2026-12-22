"""Deterministic, explainable winter commute risk engine.

All thresholds and weights are configurable via dataclasses and are heuristic
decision-support values — not officially certified safety standards.

Important design invariant:
- Visibility (fog/sightline hazard) and air quality (respiratory hazard) are
  evaluated as completely separate hazard domains.
- Missing measurements (especially missing visibility) are never scored as 0
  ("safe" or "good visibility").
"""

from dataclasses import dataclass, field

from app.schemas.risk import (
    HazardReportSummary,
    HazardSeverity,
    RiskAssessment,
    RiskCategory,
    RiskFactor,
)
from app.schemas.weather import AirQualityReadings, WeatherObservations


@dataclass(frozen=True)
class RiskWeights:
    """Relative weights for each hazard domain (re-normalized across available factors)."""

    visibility: float = 0.30
    temperature: float = 0.15
    precipitation: float = 0.15
    wind: float = 0.10
    air_quality: float = 0.15
    community_hazards: float = 0.15


@dataclass(frozen=True)
class RiskThresholds:
    """Heuristic domain breakpoints used to map raw readings onto a 0–100 score."""

    # Visibility in meters (fog/sightline hazard only)
    visibility_dense_fog_m: float = 200.0
    visibility_poor_m: float = 500.0
    visibility_moderate_m: float = 1000.0
    visibility_reduced_m: float = 4000.0
    visibility_clear_m: float = 10000.0

    # Temperature in °C (winter cold / freezing / black-ice risk)
    temp_extreme_cold_c: float = -10.0
    temp_freezing_c: float = 0.0
    temp_near_freezing_c: float = 3.0
    temp_chilly_c: float = 10.0

    # Precipitation in mm per reporting interval
    precip_heavy_mm: float = 5.0
    precip_moderate_mm: float = 1.5
    precip_light_mm: float = 0.2

    # Wind speed at 10 m in km/h
    wind_severe_kmh: float = 60.0
    wind_strong_kmh: float = 40.0
    wind_breezy_kmh: float = 20.0

    # European AQI (EAQI) thresholds — respiratory hazard only
    eaqi_extremely_poor: float = 100.0
    eaqi_very_poor: float = 80.0
    eaqi_poor: float = 60.0
    eaqi_moderate: float = 40.0
    eaqi_fair: float = 20.0

    # PM2.5 fallback thresholds (μg/m³) when EAQI is unavailable
    pm25_severe: float = 150.0
    pm25_poor: float = 75.0
    pm25_moderate: float = 35.0
    pm25_fair: float = 15.0

    # Composite risk category boundaries (0–100)
    category_moderate_min: float = 20.0
    category_elevated_min: float = 40.0
    category_high_min: float = 60.0
    category_severe_min: float = 80.0


@dataclass(frozen=True)
class RiskConfig:
    """Bundle of configurable weights and thresholds for the risk engine."""

    weights: RiskWeights = field(default_factory=RiskWeights)
    thresholds: RiskThresholds = field(default_factory=RiskThresholds)


DEFAULT_RISK_CONFIG = RiskConfig()


def _clamp_score(value: float) -> float:
    return round(max(0.0, min(100.0, value)), 1)


def _linear_map(
    value: float,
    low: float,
    high: float,
    score_low: float,
    score_high: float,
) -> float:
    if high == low:
        return score_high
    ratio = (value - low) / (high - low)
    ratio = max(0.0, min(1.0, ratio))
    return score_low + ratio * (score_high - score_low)


def _severity_from_score(score: float) -> HazardSeverity:
    if score >= 80.0:
        return "severe"
    if score >= 60.0:
        return "high"
    if score >= 40.0:
        return "elevated"
    if score >= 20.0:
        return "moderate"
    return "low"


def _category_from_score(score: float, thresholds: RiskThresholds) -> RiskCategory:
    if score >= thresholds.category_severe_min:
        return "severe"
    if score >= thresholds.category_high_min:
        return "high"
    if score >= thresholds.category_elevated_min:
        return "elevated"
    if score >= thresholds.category_moderate_min:
        return "moderate"
    return "low"


def _score_visibility(visibility_m: float | None, cfg: RiskConfig) -> RiskFactor:
    weight = cfg.weights.visibility
    t = cfg.thresholds

    if visibility_m is None:
        return RiskFactor(
            name="Visibility",
            hazard_domain="visibility",
            status="missing",
            value=None,
            unit="m",
            raw_score=None,
            weight=weight,
            weighted_contribution=None,
            severity=None,
            explanation=(
                "Visibility measurement is missing. Missing visibility is NOT treated as clear "
                "or safe road visibility."
            ),
        )

    if visibility_m <= t.visibility_dense_fog_m:
        raw = 95.0 if visibility_m <= 100.0 else _linear_map(
            visibility_m, 100.0, t.visibility_dense_fog_m, 95.0, 85.0
        )
        msg = f"Dense fog/very low visibility ({visibility_m:.0f} m)."
    elif visibility_m <= t.visibility_poor_m:
        raw = _linear_map(visibility_m, t.visibility_dense_fog_m, t.visibility_poor_m, 85.0, 65.0)
        msg = (
            f"Poor visibility ({visibility_m:.0f} m) significantly limits stopping sight distance."
        )
    elif visibility_m <= t.visibility_moderate_m:
        raw = _linear_map(visibility_m, t.visibility_poor_m, t.visibility_moderate_m, 65.0, 45.0)
        msg = f"Moderate fog/mist visibility ({visibility_m:.0f} m)."
    elif visibility_m <= t.visibility_reduced_m:
        raw = _linear_map(
            visibility_m, t.visibility_moderate_m, t.visibility_reduced_m, 45.0, 20.0
        )
        msg = f"Reduced visibility ({visibility_m:.0f} m)."
    elif visibility_m <= t.visibility_clear_m:
        raw = _linear_map(visibility_m, t.visibility_reduced_m, t.visibility_clear_m, 20.0, 5.0)
        msg = f"Fair visibility ({visibility_m:.0f} m)."
    else:
        raw = 0.0
        msg = f"Clear horizontal visibility ({visibility_m:.0f} m)."

    raw = _clamp_score(raw)
    return RiskFactor(
        name="Visibility",
        hazard_domain="visibility",
        status="evaluated",
        value=round(visibility_m, 1),
        unit="m",
        raw_score=raw,
        weight=weight,
        weighted_contribution=None,
        severity=_severity_from_score(raw),
        explanation=msg,
    )


def _score_temperature(temp_c: float | None, cfg: RiskConfig) -> RiskFactor:
    weight = cfg.weights.temperature
    t = cfg.thresholds

    if temp_c is None:
        return RiskFactor(
            name="Temperature",
            hazard_domain="temperature",
            status="missing",
            unit="°C",
            weight=weight,
            explanation="Temperature observation is unavailable.",
        )

    if temp_c <= t.temp_extreme_cold_c:
        raw = 90.0
        msg = f"Extreme cold ({temp_c:.1f} °C) raises severe icing and exposure risk."
    elif temp_c <= t.temp_freezing_c:
        raw = _linear_map(temp_c, t.temp_extreme_cold_c, t.temp_freezing_c, 90.0, 65.0)
        msg = f"At or below freezing ({temp_c:.1f} °C); black ice is possible on roads."
    elif temp_c <= t.temp_near_freezing_c:
        raw = _linear_map(temp_c, t.temp_freezing_c, t.temp_near_freezing_c, 65.0, 35.0)
        msg = f"Near-freezing temperature ({temp_c:.1f} °C); bridges and shaded roads may freeze."
    elif temp_c <= t.temp_chilly_c:
        raw = _linear_map(temp_c, t.temp_near_freezing_c, t.temp_chilly_c, 35.0, 10.0)
        msg = f"Cold winter temperature ({temp_c:.1f} °C) with low direct freezing risk."
    else:
        raw = 5.0 if temp_c < 15.0 else 0.0
        msg = f"Temperature ({temp_c:.1f} °C) is well above freezing."

    raw = _clamp_score(raw)
    return RiskFactor(
        name="Temperature",
        hazard_domain="temperature",
        status="evaluated",
        value=round(temp_c, 1),
        unit="°C",
        raw_score=raw,
        weight=weight,
        severity=_severity_from_score(raw),
        explanation=msg,
    )


def _score_precipitation(
    precip_mm: float | None,
    temp_c: float | None,
    cfg: RiskConfig,
) -> RiskFactor:
    weight = cfg.weights.precipitation
    t = cfg.thresholds

    if precip_mm is None:
        return RiskFactor(
            name="Precipitation",
            hazard_domain="precipitation",
            status="missing",
            unit="mm",
            weight=weight,
            explanation="Precipitation observation is unavailable.",
        )

    freezing_active = temp_c is not None and temp_c <= t.temp_near_freezing_c
    if precip_mm <= 0.0:
        raw = 0.0
        msg = "No active precipitation reported."
    elif precip_mm <= t.precip_light_mm:
        raw = _linear_map(precip_mm, 0.0, t.precip_light_mm, 10.0, 30.0)
        msg = f"Light precipitation ({precip_mm:.2f} mm)."
    elif precip_mm <= t.precip_moderate_mm:
        raw = _linear_map(precip_mm, t.precip_light_mm, t.precip_moderate_mm, 30.0, 60.0)
        msg = f"Moderate precipitation ({precip_mm:.2f} mm) reduces tire traction."
    elif precip_mm <= t.precip_heavy_mm:
        raw = _linear_map(precip_mm, t.precip_moderate_mm, t.precip_heavy_mm, 60.0, 85.0)
        msg = f"Heavy precipitation ({precip_mm:.2f} mm) significantly increases braking distance."
    else:
        raw = 95.0
        msg = f"Very heavy precipitation ({precip_mm:.2f} mm)."

    if precip_mm > 0.0 and freezing_active:
        raw = min(100.0, raw + 15.0)
        msg += " Near-freezing temperatures amplify ice/slush hazard."

    raw = _clamp_score(raw)
    return RiskFactor(
        name="Precipitation",
        hazard_domain="precipitation",
        status="evaluated",
        value=round(precip_mm, 2),
        unit="mm",
        raw_score=raw,
        weight=weight,
        severity=_severity_from_score(raw),
        explanation=msg,
    )


def _score_wind(wind_kmh: float | None, cfg: RiskConfig) -> RiskFactor:
    weight = cfg.weights.wind
    t = cfg.thresholds

    if wind_kmh is None:
        return RiskFactor(
            name="Wind",
            hazard_domain="wind",
            status="missing",
            unit="km/h",
            weight=weight,
            explanation="Wind speed observation is unavailable.",
        )

    if wind_kmh <= t.wind_breezy_kmh:
        raw = _linear_map(wind_kmh, 0.0, t.wind_breezy_kmh, 0.0, 15.0)
        msg = f"Light to moderate wind ({wind_kmh:.1f} km/h)."
    elif wind_kmh <= t.wind_strong_kmh:
        raw = _linear_map(wind_kmh, t.wind_breezy_kmh, t.wind_strong_kmh, 15.0, 50.0)
        msg = (
            f"Breezy to strong wind ({wind_kmh:.1f} km/h) may affect two-wheelers and "
            "high vehicles."
        )
    elif wind_kmh <= t.wind_severe_kmh:
        raw = _linear_map(wind_kmh, t.wind_strong_kmh, t.wind_severe_kmh, 50.0, 80.0)
        msg = f"Strong crosswind risk ({wind_kmh:.1f} km/h)."
    else:
        raw = 95.0
        msg = f"Severe wind ({wind_kmh:.1f} km/h) poses major vehicle stability and debris hazards."

    raw = _clamp_score(raw)
    return RiskFactor(
        name="Wind",
        hazard_domain="wind",
        status="evaluated",
        value=round(wind_kmh, 1),
        unit="km/h",
        raw_score=raw,
        weight=weight,
        severity=_severity_from_score(raw),
        explanation=msg,
    )


def _score_air_quality(aq: AirQualityReadings | None, cfg: RiskConfig) -> RiskFactor:
    """Evaluate respiratory air quality hazard independently from visibility."""
    weight = cfg.weights.air_quality
    t = cfg.thresholds

    if aq is None or (aq.european_aqi is None and aq.pm2_5 is None):
        return RiskFactor(
            name="Air Quality",
            hazard_domain="air_quality",
            status="missing",
            unit="EAQI",
            weight=weight,
            explanation=(
                "Air quality readings are unavailable. Respiratory hazard is evaluated separately "
                "from visibility."
            ),
        )

    if aq.european_aqi is not None:
        eaqi = aq.european_aqi
        if eaqi <= t.eaqi_fair:
            raw = _linear_map(eaqi, 0.0, t.eaqi_fair, 0.0, 15.0)
            msg = f"Good air quality (European AQI {eaqi:.0f})."
        elif eaqi <= t.eaqi_moderate:
            raw = _linear_map(eaqi, t.eaqi_fair, t.eaqi_moderate, 15.0, 35.0)
            msg = f"Fair air quality (European AQI {eaqi:.0f})."
        elif eaqi <= t.eaqi_poor:
            raw = _linear_map(eaqi, t.eaqi_moderate, t.eaqi_poor, 35.0, 55.0)
            msg = f"Moderate air pollution (European AQI {eaqi:.0f}); respiratory exposure hazard."
        elif eaqi <= t.eaqi_very_poor:
            raw = _linear_map(eaqi, t.eaqi_poor, t.eaqi_very_poor, 55.0, 75.0)
            msg = f"Poor air quality (European AQI {eaqi:.0f}); elevated respiratory hazard."
        elif eaqi <= t.eaqi_extremely_poor:
            raw = _linear_map(eaqi, t.eaqi_very_poor, t.eaqi_extremely_poor, 75.0, 90.0)
            msg = f"Very poor air quality (European AQI {eaqi:.0f}); limit outdoor exposure."
        else:
            raw = 98.0
            msg = (
                f"Extremely poor air quality (European AQI {eaqi:.0f}); severe respiratory hazard."
            )

        msg += " Evaluated independently from road visibility."
        if aq.pm2_5 is not None:
            msg += f" (PM2.5: {aq.pm2_5:.1f} μg/m³)."

        raw = _clamp_score(raw)
        return RiskFactor(
            name="Air Quality",
            hazard_domain="air_quality",
            status="evaluated",
            value=round(eaqi, 1),
            unit="EAQI",
            raw_score=raw,
            weight=weight,
            severity=_severity_from_score(raw),
            explanation=msg,
        )

    # Fallback strictly to PM2.5 when EAQI is absent.
    pm25 = aq.pm2_5
    assert pm25 is not None
    if pm25 <= t.pm25_fair:
        raw = _linear_map(pm25, 0.0, t.pm25_fair, 0.0, 20.0)
        msg = f"Low PM2.5 ({pm25:.1f} μg/m³)."
    elif pm25 <= t.pm25_moderate:
        raw = _linear_map(pm25, t.pm25_fair, t.pm25_moderate, 20.0, 45.0)
        msg = f"Moderate PM2.5 ({pm25:.1f} μg/m³)."
    elif pm25 <= t.pm25_poor:
        raw = _linear_map(pm25, t.pm25_moderate, t.pm25_poor, 45.0, 75.0)
        msg = f"Elevated PM2.5 ({pm25:.1f} μg/m³); respiratory exposure hazard."
    else:
        raw = _linear_map(pm25, t.pm25_poor, t.pm25_severe, 75.0, 98.0)
        msg = f"High PM2.5 ({pm25:.1f} μg/m³); severe respiratory exposure hazard."

    msg += " Evaluated independently from road visibility (EAQI unavailable)."
    raw = _clamp_score(raw)
    return RiskFactor(
        name="Air Quality (PM2.5 fallback)",
        hazard_domain="air_quality",
        status="evaluated",
        value=round(pm25, 1),
        unit="μg/m³",
        raw_score=raw,
        weight=weight,
        severity=_severity_from_score(raw),
        explanation=msg,
    )


def _score_community_hazards(
    hazards: HazardReportSummary | None,
    cfg: RiskConfig,
) -> RiskFactor:
    weight = cfg.weights.community_hazards

    if hazards is None or hazards.report_count == 0:
        return RiskFactor(
            name="Community Road Hazards (Unverified)",
            hazard_domain="community_hazards",
            status="not_available",
            value=None,
            unit="reports",
            weight=weight,
            explanation=(
                "No active community road hazard reports available. Community evidence is tracked "
                "separately from official weather observations, and absence of reports does not "
                "guarantee clear roads."
            ),
        )

    independent_count = (
        hazards.independent_report_count
        if hazards.independent_report_count is not None
        else hazards.report_count
    )
    reliability = (
        hazards.effective_reliability_weight
        if hazards.effective_reliability_weight is not None
        else 0.85
    )

    severity_base = {
        "low": 25.0,
        "moderate": 50.0,
        "high": 75.0,
        "severe": 92.0,
    }.get(hazards.max_severity or "moderate", 50.0)
    corroboration_boost = min(15.0, max(0, hazards.corroborated_count) * 5.0)
    volume_boost = min(10.0, max(0, independent_count - 1) * 4.0)

    # Freshness and corroboration directly scale how heavily community evidence scores.
    raw = _clamp_score((severity_base + corroboration_boost + volume_boost) * max(0.2, reliability))
    # Also scale effective weight by reliability so stale single reports never dominate weather.
    effective_weight = round(weight * max(0.25, reliability), 3)

    category_text = (
        hazards.dominant_category.replace("_", " ")
        if hazards.dominant_category
        else "road hazard"
    )
    corroboration_text = (
        f"{hazards.corroborated_count} corroborated"
        if hazards.corroborated_count > 0
        else "unverified by multiple independent reports"
    )
    if hazards.dominant_category in ("accident", "road_blockage"):
        caveat = "Not officially confirmed as an accident or road closure."
    else:
        caveat = "Tracked separately from official weather observations."

    return RiskFactor(
        name="Community Road Hazards (Unverified)",
        hazard_domain="community_hazards",
        status="evaluated",
        value=float(independent_count),
        unit="reports",
        raw_score=raw,
        weight=effective_weight,
        severity=_severity_from_score(raw),
        explanation=(
            f"{independent_count} active independent report(s) ({corroboration_text}; "
            f"dominant: {category_text}; reliability weight: {reliability:.2f}). {caveat}"
        ),
    )


def _build_precautions(factors: list[RiskFactor], visibility_missing: bool) -> list[str]:
    precautions: list[str] = []

    if visibility_missing:
        precautions.append(
            "Visibility data is unavailable; verify local road visibility directly before "
            "departing and do not assume clear conditions."
        )

    for factor in factors:
        if factor.status != "evaluated" or factor.raw_score is None:
            continue
        if factor.hazard_domain == "visibility" and factor.raw_score >= 40.0:
            precautions.append(
                "Use low-beam headlights or fog lamps, increase following distance, and reduce "
                "speed for limited sightlines."
            )
            if factor.raw_score >= 80.0:
                precautions.append("Consider delaying non-essential travel until dense fog lifts.")
        elif factor.hazard_domain == "temperature" and factor.raw_score >= 35.0:
            precautions.append(
                "Watch for black ice on bridges, flyovers, and shaded stretches; avoid harsh "
                "braking or sudden steering."
            )
        elif factor.hazard_domain == "precipitation" and factor.raw_score >= 30.0:
            precautions.append(
                "Expect wet or slippery pavement; allow extra braking distance and check tire grip."
            )
        elif factor.hazard_domain == "wind" and factor.raw_score >= 40.0:
            precautions.append(
                "Exercise caution with crosswinds, especially on two-wheelers, high-profile "
                "vehicles, and open highways."
            )
        elif factor.hazard_domain == "air_quality" and factor.raw_score >= 55.0:
            precautions.append(
                "Air quality presents a separate respiratory hazard: consider wearing a properly "
                "fitted N95/FFP2 mask outdoors and using cabin air recirculation."
            )
        elif factor.hazard_domain == "community_hazards" and factor.raw_score >= 40.0:
            precautions.append(
                "Active community road hazard reports exist nearby; review route conditions and "
                "remain alert for localized disruptions."
            )

    if not precautions:
        precautions.append(
            "Current evaluated readings show low hazard indicators; continue monitoring changing "
            "winter conditions."
        )
    return precautions


def evaluate_risk(
    *,
    weather: WeatherObservations | None,
    air_quality: AirQualityReadings | None,
    hazards: HazardReportSummary | None = None,
    config: RiskConfig = DEFAULT_RISK_CONFIG,
) -> RiskAssessment:
    """Compute a deterministic, explainable winter commute risk assessment."""
    temp_c = weather.temperature_c if weather is not None else None
    vis_m = weather.visibility_m if weather is not None else None
    precip_mm = weather.precipitation_mm if weather is not None else None
    wind_kmh = weather.wind_speed_kmh if weather is not None else None

    raw_factors = [
        _score_visibility(vis_m, config),
        _score_temperature(temp_c, config),
        _score_precipitation(precip_mm, temp_c, config),
        _score_wind(wind_kmh, config),
        _score_air_quality(air_quality, config),
        _score_community_hazards(hazards, config),
    ]

    total_weight = sum(f.weight for f in raw_factors)
    evaluated_factors = [
        f for f in raw_factors if f.status == "evaluated" and f.raw_score is not None
    ]
    evaluated_weight = sum(f.weight for f in evaluated_factors)
    coverage = round(evaluated_weight / total_weight, 3) if total_weight > 0 else 0.0

    visibility_missing = any(
        f.hazard_domain == "visibility" and f.status != "evaluated" for f in raw_factors
    )

    if evaluated_weight == 0:
        return RiskAssessment(
            score=None,
            category="insufficient_data",
            factors=raw_factors,
            evaluated_factor_coverage=0.0,
            explanation=(
                "Insufficient live weather, air quality, or hazard inputs were available to "
                "compute a risk score."
            ),
            precautions=_build_precautions(raw_factors, visibility_missing=True),
        )

    final_factors: list[RiskFactor] = []
    weighted_sum = 0.0
    for factor in raw_factors:
        if factor.status == "evaluated" and factor.raw_score is not None:
            contribution = round(factor.raw_score * (factor.weight / evaluated_weight), 2)
            weighted_sum += contribution
            final_factors.append(factor.model_copy(update={"weighted_contribution": contribution}))
        else:
            final_factors.append(factor)

    score = _clamp_score(weighted_sum)
    category = _category_from_score(score, config.thresholds)

    top_hazards = sorted(
        (f for f in final_factors if f.status == "evaluated" and (f.raw_score or 0.0) >= 40.0),
        key=lambda f: f.raw_score or 0.0,
        reverse=True,
    )

    parts = [
        f"Composite winter commute risk is {score:.1f}/100 ({category}) based on "
        f"{coverage * 100:.0f}% of configured factor weight."
    ]
    if top_hazards:
        names = ", ".join(f"{h.name} ({h.raw_score:.0f}/100)" for h in top_hazards[:3])
        parts.append(f"Primary elevated factors: {names}.")
    else:
        parts.append("No individual evaluated hazard crossed the elevated threshold (40/100).")

    if visibility_missing:
        parts.append(
            "Visibility data is missing and excluded from the score; do not assume clear roads."
        )

    aq_factor = next((f for f in final_factors if f.hazard_domain == "air_quality"), None)
    vis_factor = next((f for f in final_factors if f.hazard_domain == "visibility"), None)
    if (
        aq_factor is not None
        and aq_factor.status == "evaluated"
        and (aq_factor.raw_score or 0.0) >= 55.0
        and vis_factor is not None
        and vis_factor.status == "evaluated"
        and (vis_factor.raw_score or 0.0) < 40.0
    ):
        parts.append(
            "Poor air quality is flagged as a respiratory exposure hazard separately from "
            "horizontal road visibility."
        )

    return RiskAssessment(
        score=score,
        category=category,
        factors=final_factors,
        evaluated_factor_coverage=coverage,
        explanation=" ".join(parts),
        precautions=_build_precautions(final_factors, visibility_missing=visibility_missing),
    )

"""Schemas for route-based winter travel assessment and departure windows."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.community import RouteSummary
from app.schemas.risk import ConfidenceClassification, HazardSeverity, RiskCategory
from app.schemas.weather import AirQualityReadings, Coordinates, WeatherObservations


class SamplingPolicy(BaseModel):
    """Parameters controlling route weather sampling density."""

    max_samples: int
    min_spacing_km: float
    actual_samples: int


class RouteSamplePoint(BaseModel):
    """Weather, risk, and confidence evaluation at a sampled coordinate along a route."""

    index: int
    label: str
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    distance_from_origin_km: float = Field(..., ge=0.0)
    estimated_arrival_time: datetime
    forecast_time: datetime | None = None
    observation_age_minutes: float | None = None
    data_status: Literal["ok", "partial", "unavailable"]
    cached: bool = False
    weather: WeatherObservations | None = None
    air_quality: AirQualityReadings | None = None
    risk_score: float | None = Field(default=None, ge=0.0, le=100.0)
    risk_category: RiskCategory
    visibility_severity: HazardSeverity | None = None
    air_quality_severity: HazardSeverity | None = None
    confidence_score: float = Field(..., ge=0.0, le=100.0)
    confidence_classification: ConfidenceClassification
    missing_data: list[str] = Field(default_factory=list)
    error_message: str | None = None


class RouteRiskSummary(BaseModel):
    """Aggregated route risk summary with explicit data-completeness safeguards."""

    overall_risk_score: float | None = Field(default=None, ge=0.0, le=100.0)
    overall_risk_category: RiskCategory
    is_complete: bool
    forecast_coverage: float = Field(..., ge=0.0, le=1.0)
    visibility_coverage: float = Field(..., ge=0.0, le=1.0)
    highest_risk_sample: RouteSamplePoint | None = None
    average_confidence_score: float = Field(..., ge=0.0, le=100.0)
    confidence_classification: ConfidenceClassification
    missing_data: list[str] = Field(default_factory=list)
    environmental_indicators: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    estimate_notice: str = Field(
        default=(
            "These results are modeled environmental estimates along sampled route coordinates, "
            "not verified physical road-condition measurements."
        )
    )
    safety_notice: str = Field(
        default=(
            "A route is never labeled safe on the basis of incomplete data. High confidence "
            "reflects data freshness and coverage only, never a guarantee of safe travel."
        )
    )


class RouteAssessmentResponse(BaseModel):
    """Response payload for GET /api/v1/routes/assessment."""

    origin: Coordinates
    destination: Coordinates
    departure_time: datetime
    route: RouteSummary
    sampling_policy: SamplingPolicy
    samples: list[RouteSamplePoint]
    summary: RouteRiskSummary
    nearby_reports_count: int = 0
    retrieved_at: datetime


class RouteDepartureWindow(BaseModel):
    """Route-wide risk and confidence comparison for one upcoming departure window."""

    departure_time: datetime
    estimated_arrival_time: datetime
    risk_score: float | None = Field(default=None, ge=0.0, le=100.0)
    risk_category: RiskCategory
    confidence_score: float = Field(..., ge=0.0, le=100.0)
    confidence_classification: ConfidenceClassification
    forecast_coverage: float = Field(..., ge=0.0, le=1.0)
    visibility_coverage: float = Field(..., ge=0.0, le=1.0)
    min_visibility_m: float | None = None
    max_european_aqi: float | None = None
    highest_risk_section_label: str | None = None
    highest_risk_section_score: float | None = None
    major_risk_changes: list[str] = Field(default_factory=list)
    missing_data: list[str] = Field(default_factory=list)
    is_recommended: bool = False


class RouteDepartureWindowsResponse(BaseModel):
    """Response payload for GET /api/v1/routes/departure-windows."""

    origin: Coordinates
    destination: Coordinates
    route: RouteSummary
    sampling_policy: SamplingPolicy
    windows: list[RouteDepartureWindow]
    recommended_window: RouteDepartureWindow | None = None
    recommendation_supported: bool
    recommendation_explanation: str
    estimate_notice: str = Field(
        default=(
            "Departure window comparisons use modeled hourly weather and air quality forecasts "
            "along sampled coordinates, not verified road-condition measurements."
        )
    )
    retrieved_at: datetime

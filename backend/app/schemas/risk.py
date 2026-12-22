"""Schemas for the deterministic winter risk and data confidence engines."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.weather import (
    AirQualityReadings,
    Coordinates,
    DataAvailability,
    SourceInfo,
    WeatherObservations,
)

HazardSeverity = Literal["low", "moderate", "elevated", "high", "severe"]
RiskCategory = Literal["low", "moderate", "elevated", "high", "severe", "insufficient_data"]
ConfidenceClassification = Literal["high", "moderate", "low", "insufficient"]


class HazardReportSummary(BaseModel):
    """Optional summary of active community-reported road hazards for a location."""

    report_count: int = Field(..., ge=0, description="Number of active hazard reports.")
    max_severity: Literal["low", "moderate", "high", "severe"] | None = Field(
        default=None,
        description="Highest severity among active reports, if any.",
    )
    most_recent_reported_at: datetime | None = Field(
        default=None,
        description="UTC timestamp of the newest active community hazard report.",
    )
    independent_report_count: int | None = Field(
        default=None,
        ge=0,
        description="Number of non-duplicate, non-expired reports.",
    )
    corroborated_count: int = Field(
        default=0,
        ge=0,
        description="Number of reports backed by independent corroboration.",
    )
    effective_reliability_weight: float | None = Field(
        default=None,
        ge=0.0,
        le=1.0,
        description="Freshness and corroboration weight (0–1) applied to community evidence.",
    )
    dominant_category: str | None = Field(
        default=None,
        description="Most severe/frequent active hazard category, if available.",
    )


class RiskFactor(BaseModel):
    """Single evaluated hazard factor contributing to the composite risk score."""

    name: str
    hazard_domain: Literal[
        "visibility",
        "temperature",
        "precipitation",
        "wind",
        "air_quality",
        "community_hazards",
    ]
    status: Literal["evaluated", "missing", "not_available"]
    value: float | None = None
    unit: str | None = None
    raw_score: float | None = Field(default=None, ge=0.0, le=100.0)
    weight: float = Field(..., ge=0.0, le=1.0)
    weighted_contribution: float | None = Field(default=None, ge=0.0, le=100.0)
    severity: HazardSeverity | None = None
    explanation: str


class RiskAssessment(BaseModel):
    """Composite deterministic winter commute risk result."""

    score: float | None = Field(
        default=None,
        ge=0.0,
        le=100.0,
        description="Composite risk score from 0 (lowest) to 100 (highest).",
    )
    category: RiskCategory
    factors: list[RiskFactor]
    evaluated_factor_coverage: float = Field(
        ...,
        ge=0.0,
        le=1.0,
        description="Fraction of total configured weight backed by available observations.",
    )
    explanation: str
    precautions: list[str]
    disclaimer: str = Field(
        default=(
            "This heuristic risk score is for informational decision support only and is not "
            "officially certified by any meteorological, transport, or safety authority."
        )
    )


class ConfidenceCheck(BaseModel):
    """Individual dimension contributing to the independent data confidence score."""

    name: str
    status: Literal["ok", "degraded", "missing", "not_available"]
    score: float = Field(..., ge=0.0, le=100.0)
    weight: float = Field(..., ge=0.0, le=1.0)
    detail: str


class ConfidenceAssessment(BaseModel):
    """Independent evaluation of data quality, completeness, and freshness."""

    score: float = Field(..., ge=0.0, le=100.0)
    classification: ConfidenceClassification
    checks: list[ConfidenceCheck]
    missing_data: list[str]
    reasons_for_reduced_confidence: list[str]
    safety_notice: str = Field(
        default=(
            "Confidence reflects only the completeness, freshness, and spatial proximity of "
            "available inputs. A high confidence score never implies that a journey is safe."
        )
    )


class RiskAssessmentResponse(BaseModel):
    """Unified response payload for GET /api/v1/risk/assessment."""

    coordinates: Coordinates
    risk: RiskAssessment
    confidence: ConfidenceAssessment
    weather: WeatherObservations | None = None
    air_quality: AirQualityReadings | None = None
    observation_timestamp: datetime | None = None
    retrieved_at: datetime
    sources: dict[str, SourceInfo]
    data_availability: DataAvailability

"""Schemas for geocoding, community hazard reports, and departure planning."""

from datetime import UTC, datetime, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.risk import HazardSeverity, RiskCategory
from app.schemas.weather import Coordinates

HazardType = Literal[
    "dense_fog",
    "poor_visibility",
    "road_blockage",
    "accident",
    "waterlogging",
    "other_winter_hazard",
]

ReportSeverity = Literal["low", "moderate", "high", "severe"]
ReportStatus = Literal["unverified", "corroborated", "duplicate", "expired"]

_LEGACY_CATEGORY_MAP: dict[str, HazardType] = {
    "low_visibility": "poor_visibility",
    "road_closure": "road_blockage",
    "black_ice": "other_winter_hazard",
    "other": "other_winter_hazard",
}


class LocationSearchResult(BaseModel):
    """Normalized geocoding result from OpenStreetMap Nominatim."""

    display_name: str
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    place_type: str | None = None
    country_code: str | None = None


class LocationSearchResponse(BaseModel):
    """Response payload for GET /api/v1/locations/search."""

    query: str
    provider: str = "openstreetmap-nominatim"
    results: list[LocationSearchResult]


class HazardReportCreate(BaseModel):
    """Validated payload for POST /api/v1/reports.

    Rejects unknown fields so unnecessary personal information is never stored or exposed.
    """

    model_config = ConfigDict(extra="forbid")

    hazard_type: HazardType
    severity: ReportSeverity = Field(default="moderate")
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    location_label: str = Field(default="", max_length=160)
    description: str = Field(..., min_length=5, max_length=500)
    reported_at: datetime | None = Field(
        default=None,
        description="Optional ISO-8601 UTC observation timestamp (defaults to server UTC now).",
    )

    @field_validator("hazard_type", mode="before")
    @classmethod
    def normalize_category(cls, value: object) -> object:
        if isinstance(value, str):
            key = value.strip().lower()
            return _LEGACY_CATEGORY_MAP.get(key, key)
        return value

    @field_validator("reported_at")
    @classmethod
    def validate_reported_at(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        aware = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
        if aware > datetime.now(UTC) + timedelta(minutes=10):
            raise ValueError("reported_at cannot be more than 10 minutes in the future.")
        return aware


class HazardReportStored(BaseModel):
    """Canonical stored report record inside the persistence layer (no PII)."""

    id: str
    hazard_type: HazardType
    severity: ReportSeverity
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    location_label: str
    description: str
    reported_at: datetime
    expires_at: datetime
    is_duplicate: bool = False
    duplicate_of: str | None = None


class HazardReportRecord(BaseModel):
    """API view of a community hazard report enriched with live reliability metadata."""

    id: str
    hazard_type: HazardType
    severity: ReportSeverity
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    location_label: str
    description: str
    reported_at: datetime
    expires_at: datetime
    distance_km: float | None = None
    age_minutes: float = 0.0
    is_expired: bool = False
    is_duplicate: bool = False
    duplicate_of: str | None = None
    corroboration_count: int = Field(
        default=1,
        ge=0,
        description="Number of independent non-duplicate reports corroborating this hazard.",
    )
    status: ReportStatus = "unverified"
    authority_verified: bool = Field(
        default=False,
        description="Always false for unverified crowd submissions.",
    )
    reliability_weight: float = Field(
        default=0.0,
        ge=0.0,
        le=1.0,
        description="Freshness and corroboration weight used by the risk engine.",
    )
    reliability_notice: str = (
        "Unverified community report — not confirmed by emergency or road authorities."
    )


class HazardReportsListResponse(BaseModel):
    """Paginated response payload for report listing endpoints."""

    reports: list[HazardReportRecord]
    total: int
    limit: int = 50
    offset: int = 0
    has_more: bool = False
    storage: str = "sqlite"
    note: str = (
        "Community reports are unverified crowd submissions kept separate from official weather "
        "observations."
    )


class HazardReportsSummaryResponse(BaseModel):
    """Response payload for GET /api/v1/reports/summary."""

    total_in_scope: int
    active_independent_count: int
    corroborated_count: int
    unverified_count: int
    duplicate_count: int
    expired_count: int
    by_category: dict[str, int]
    by_status: dict[str, int]
    average_age_minutes: float | None = None
    most_recent_reported_at: datetime | None = None
    effective_reliability_weight: float = Field(default=0.0, ge=0.0, le=1.0)
    radius_km: float | None = None
    storage: str = "sqlite"
    notice: str = (
        "Community summaries reflect unverified reports only and must not be interpreted as "
        "officially confirmed accidents or road closures."
    )


class RouteSummary(BaseModel):
    """Route overview returned by OSRM when origin and destination are supplied."""

    provider: str = "osrm"
    status: Literal["ok", "no_route", "unavailable"]
    distance_km: float | None = None
    duration_minutes: float | None = None
    cached: bool = False
    geometry: list[list[float]] = Field(
        default_factory=list,
        description="Polyline coordinates as [latitude, longitude] pairs for Leaflet rendering.",
    )
    error_message: str | None = None


class DepartureWindowOption(BaseModel):
    """Risk evaluation for a single hourly departure candidate."""

    time: datetime
    risk_score: float | None = None
    risk_category: RiskCategory
    visibility_m: float | None = None
    temperature_c: float | None = None
    precipitation_mm: float | None = None
    wind_speed_kmh: float | None = None
    european_aqi: float | None = None
    visibility_severity: HazardSeverity | None = None
    air_quality_severity: HazardSeverity | None = None
    is_recommended: bool = False


class DeparturePlannerResponse(BaseModel):
    """Response payload for GET /api/v1/planner/departure."""

    origin: Coordinates
    destination: Coordinates | None = None
    planned_departure: datetime | None = None
    route: RouteSummary | None = None
    hourly_options: list[DepartureWindowOption]
    recommended_window: DepartureWindowOption | None = None
    explanation: str
    retrieved_at: datetime

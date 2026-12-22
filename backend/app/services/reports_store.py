"""Community hazard reporting service with reliability, dedup, and expiration logic."""

import re
import uuid
from datetime import UTC, datetime, timedelta

from app.core.geo import haversine_km
from app.repositories.reports_repository import ReportsRepository, SQLiteReportsRepository
from app.schemas.community import (
    HazardReportCreate,
    HazardReportRecord,
    HazardReportsListResponse,
    HazardReportsSummaryResponse,
    HazardReportStored,
    HazardType,
    ReportStatus,
)
from app.schemas.risk import HazardReportSummary

_SEVERITY_RANK = {"low": 1, "moderate": 2, "high": 3, "severe": 4}

# Category-specific TTL windows in minutes.
CATEGORY_TTL_MINUTES: dict[HazardType, int] = {
    "accident": 180,
    "road_blockage": 360,
    "dense_fog": 240,
    "poor_visibility": 240,
    "waterlogging": 480,
    "other_winter_hazard": 360,
}

_DUPLICATE_RADIUS_KM = 1.0
_DUPLICATE_WINDOW_MINUTES = 30.0
_DUPLICATE_SIMILARITY_THRESHOLD = 0.75

_CORROBORATION_RADIUS_KM = 3.0
_CORROBORATION_WINDOW_MINUTES = 90.0


def _normalize_tokens(text: str) -> set[str]:
    cleaned = re.sub(r"[^a-z0-9\s]", " ", text.lower())
    return {tok for tok in cleaned.split() if len(tok) > 1}


def _description_similarity(a: str, b: str) -> float:
    norm_a = " ".join(a.lower().split())
    norm_b = " ".join(b.lower().split())
    if norm_a == norm_b:
        return 1.0
    toks_a = _normalize_tokens(a)
    toks_b = _normalize_tokens(b)
    if not toks_a or not toks_b:
        return 0.0
    return len(toks_a & toks_b) / len(toks_a | toks_b)


def _recency_decay(age_minutes: float, ttl_minutes: float) -> float:
    if age_minutes >= ttl_minutes:
        return 0.0
    if age_minutes <= 30.0:
        return 1.0
    remaining_ratio = max(0.0, (ttl_minutes - age_minutes) / max(1.0, ttl_minutes - 30.0))
    return round(0.2 + 0.8 * remaining_ratio, 3)


def _corroboration_multiplier(corroboration_count: int) -> float:
    if corroboration_count >= 3:
        return 1.35
    if corroboration_count == 2:
        return 1.2
    return 1.0


def _reliability_notice(hazard_type: HazardType, status: ReportStatus) -> str:
    if status == "expired":
        return "Expired report — retained for history only and excluded from active risk."
    if status == "duplicate":
        return "Detected as a likely duplicate report; excluded from independent corroboration."
    if hazard_type == "accident":
        prefix = (
            "Corroborated by multiple unverified reports"
            if status == "corroborated"
            else "Unverified community report"
        )
        return f"{prefix} — not a confirmed accident."
    if hazard_type == "road_blockage":
        prefix = (
            "Corroborated by multiple unverified reports"
            if status == "corroborated"
            else "Unverified community report"
        )
        return f"{prefix} — not a confirmed road closure."
    if status == "corroborated":
        return "Corroborated by multiple independent reports (unverified by authorities)."
    return "Unverified community report — not confirmed by authorities."


class ReportsStore:
    """Reliability-aware community hazard reporting service over a ReportsRepository."""

    def __init__(
        self,
        db_path_or_repo: str | ReportsRepository = "./data/dhundhguard_reports.db",
    ) -> None:
        if isinstance(db_path_or_repo, ReportsRepository):
            self._repo: ReportsRepository = db_path_or_repo
        else:
            self._repo = SQLiteReportsRepository(db_path_or_repo)

    @property
    def backend_name(self) -> str:
        return self._repo.backend_name

    def _enrich_records(
        self,
        stored_records: list[HazardReportStored],
        *,
        now: datetime | None = None,
        latitude: float | None = None,
        longitude: float | None = None,
    ) -> list[HazardReportRecord]:
        reference_now = now or datetime.now(UTC)

        # Active non-duplicate pool used for independent corroboration counts.
        independent_active = [
            rec
            for rec in stored_records
            if not rec.is_duplicate and rec.expires_at > reference_now
        ]

        enriched: list[HazardReportRecord] = []
        for rec in stored_records:
            age_min = round(max(0.0, (reference_now - rec.reported_at).total_seconds() / 60.0), 1)
            is_expired = reference_now >= rec.expires_at
            ttl_min = max(1.0, (rec.expires_at - rec.reported_at).total_seconds() / 60.0)

            dist_km: float | None = None
            if latitude is not None and longitude is not None:
                dist_km = haversine_km(latitude, longitude, rec.latitude, rec.longitude)

            if is_expired:
                status: ReportStatus = "expired"
                corroboration_count = 0
                weight = 0.0
            elif rec.is_duplicate:
                status = "duplicate"
                corroboration_count = 0
                weight = 0.0
            else:
                # Count distinct independent active reports of the same category nearby & timely.
                corroboration_count = 0
                for other in independent_active:
                    if other.hazard_type != rec.hazard_type:
                        continue
                    time_diff = abs((other.reported_at - rec.reported_at).total_seconds()) / 60.0
                    if time_diff > _CORROBORATION_WINDOW_MINUTES:
                        continue
                    pair_dist = haversine_km(
                        rec.latitude, rec.longitude, other.latitude, other.longitude
                    )
                    if pair_dist <= _CORROBORATION_RADIUS_KM:
                        corroboration_count += 1
                corroboration_count = max(1, corroboration_count)
                status = "corroborated" if corroboration_count >= 2 else "unverified"
                raw_weight = _recency_decay(age_min, ttl_min) * _corroboration_multiplier(
                    corroboration_count
                )
                weight = round(min(1.0, raw_weight), 3)

            enriched.append(
                HazardReportRecord(
                    id=rec.id,
                    hazard_type=rec.hazard_type,
                    severity=rec.severity,
                    latitude=rec.latitude,
                    longitude=rec.longitude,
                    location_label=rec.location_label,
                    description=rec.description,
                    reported_at=rec.reported_at,
                    expires_at=rec.expires_at,
                    distance_km=dist_km,
                    age_minutes=age_min,
                    is_expired=is_expired,
                    is_duplicate=rec.is_duplicate,
                    duplicate_of=rec.duplicate_of,
                    corroboration_count=corroboration_count,
                    status=status,
                    authority_verified=False,
                    reliability_weight=weight,
                    reliability_notice=_reliability_notice(rec.hazard_type, status),
                )
            )
        return enriched

    def create_report(
        self,
        payload: HazardReportCreate,
        *,
        now: datetime | None = None,
    ) -> HazardReportRecord:
        """Validate, detect duplicates, persist, and return an enriched report record."""
        reference_now = now or datetime.now(UTC)
        reported_at = payload.reported_at or reference_now
        ttl_minutes = CATEGORY_TTL_MINUTES.get(payload.hazard_type, 360)
        expires_at = reported_at + timedelta(minutes=ttl_minutes)
        location_label = (
            payload.location_label.strip()
            or f"Coordinates ({payload.latitude:.4f}, {payload.longitude:.4f})"
        )

        # Duplicate detection against active non-duplicate reports.
        existing = self._repo.list_all(limit=500)
        duplicate_of: str | None = None
        for candidate in existing:
            if candidate.is_duplicate or candidate.expires_at <= reference_now:
                continue
            if candidate.hazard_type != payload.hazard_type:
                continue
            time_diff = abs((reported_at - candidate.reported_at).total_seconds()) / 60.0
            if time_diff > _DUPLICATE_WINDOW_MINUTES:
                continue
            dist = haversine_km(
                payload.latitude, payload.longitude, candidate.latitude, candidate.longitude
            )
            if dist > _DUPLICATE_RADIUS_KM:
                continue
            if (
                _description_similarity(payload.description, candidate.description)
                >= _DUPLICATE_SIMILARITY_THRESHOLD
            ):
                duplicate_of = candidate.id
                break

        stored = HazardReportStored(
            id=str(uuid.uuid4()),
            hazard_type=payload.hazard_type,
            severity=payload.severity,
            latitude=payload.latitude,
            longitude=payload.longitude,
            location_label=location_label,
            description=payload.description.strip(),
            reported_at=reported_at,
            expires_at=expires_at,
            is_duplicate=duplicate_of is not None,
            duplicate_of=duplicate_of,
        )
        saved = self._repo.save(stored)
        all_after = [saved, *existing]
        enriched = self._enrich_records(all_after, now=reference_now)
        return next(item for item in enriched if item.id == saved.id)

    def get_report(
        self,
        report_id: str,
        *,
        now: datetime | None = None,
    ) -> HazardReportRecord | None:
        """Retrieve a single report with live reliability metadata, or None."""
        stored = self._repo.get_by_id(report_id)
        if stored is None:
            return None
        pool = self._repo.list_all(limit=500)
        if not any(item.id == stored.id for item in pool):
            pool.append(stored)
        enriched = self._enrich_records(pool, now=now)
        return next((item for item in enriched if item.id == report_id), None)

    def list_reports_paginated(
        self,
        *,
        latitude: float | None = None,
        longitude: float | None = None,
        radius_km: float = 50.0,
        category: HazardType | None = None,
        include_expired: bool = False,
        include_duplicates: bool = True,
        limit: int = 20,
        offset: int = 0,
        now: datetime | None = None,
    ) -> HazardReportsListResponse:
        """Query reports with geographic filtering, category filter, and pagination."""
        reference_now = now or datetime.now(UTC)
        stored = self._repo.list_all(limit=500)
        enriched = self._enrich_records(
            stored, now=reference_now, latitude=latitude, longitude=longitude
        )

        filtered: list[HazardReportRecord] = []
        for item in enriched:
            if not include_expired and item.is_expired:
                continue
            if not include_duplicates and item.is_duplicate:
                continue
            if category is not None and item.hazard_type != category:
                continue
            if latitude is not None and longitude is not None:
                if item.distance_km is None or item.distance_km > radius_km:
                    continue
            filtered.append(item)

        total = len(filtered)
        page = filtered[offset : offset + limit]
        return HazardReportsListResponse(
            reports=page,
            total=total,
            limit=limit,
            offset=offset,
            has_more=(offset + len(page)) < total,
            storage=self._repo.backend_name,
        )

    def list_reports(
        self,
        *,
        latitude: float | None = None,
        longitude: float | None = None,
        radius_km: float = 25.0,
        max_age_hours: float = 24.0,
        limit: int = 100,
    ) -> list[HazardReportRecord]:
        """Convenience wrapper returning active filtered reports newest-first."""
        reference_now = datetime.now(UTC)
        cutoff = reference_now - timedelta(hours=max_age_hours)
        page = self.list_reports_paginated(
            latitude=latitude,
            longitude=longitude,
            radius_km=radius_km,
            include_expired=False,
            include_duplicates=True,
            limit=limit,
            offset=0,
            now=reference_now,
        )
        return [r for r in page.reports if r.reported_at >= cutoff]

    def get_summary(
        self,
        *,
        latitude: float | None = None,
        longitude: float | None = None,
        radius_km: float = 25.0,
        now: datetime | None = None,
    ) -> HazardReportsSummaryResponse:
        """Compute aggregate category, status, freshness, and reliability counts."""
        reference_now = now or datetime.now(UTC)
        stored = self._repo.list_all(limit=500)
        enriched = self._enrich_records(
            stored, now=reference_now, latitude=latitude, longitude=longitude
        )

        in_scope = [
            item
            for item in enriched
            if latitude is None
            or longitude is None
            or (item.distance_km is not None and item.distance_km <= radius_km)
        ]

        by_category: dict[str, int] = {}
        by_status: dict[str, int] = {
            "unverified": 0,
            "corroborated": 0,
            "duplicate": 0,
            "expired": 0,
        }
        active_independent: list[HazardReportRecord] = []

        for item in in_scope:
            by_status[item.status] = by_status.get(item.status, 0) + 1
            if not item.is_expired and not item.is_duplicate:
                by_category[item.hazard_type] = by_category.get(item.hazard_type, 0) + 1
                active_independent.append(item)

        avg_age = (
            round(sum(r.age_minutes for r in active_independent) / len(active_independent), 1)
            if active_independent
            else None
        )
        newest_ts = (
            max(r.reported_at for r in active_independent) if active_independent else None
        )
        effective_weight = (
            round(max(r.reliability_weight for r in active_independent), 3)
            if active_independent
            else 0.0
        )

        return HazardReportsSummaryResponse(
            total_in_scope=len(in_scope),
            active_independent_count=len(active_independent),
            corroborated_count=by_status["corroborated"],
            unverified_count=by_status["unverified"],
            duplicate_count=by_status["duplicate"],
            expired_count=by_status["expired"],
            by_category=by_category,
            by_status=by_status,
            average_age_minutes=avg_age,
            most_recent_reported_at=newest_ts,
            effective_reliability_weight=effective_weight,
            radius_km=radius_km if (latitude is not None and longitude is not None) else None,
            storage=self._repo.backend_name,
        )

    def summarize_nearby(
        self,
        *,
        latitude: float,
        longitude: float,
        radius_km: float = 25.0,
        max_age_hours: float = 12.0,
        now: datetime | None = None,
    ) -> HazardReportSummary | None:
        """Return freshness- and corroboration-aware summary for the risk engine."""
        reference_now = now or datetime.now(UTC)
        cutoff = reference_now - timedelta(hours=max_age_hours)
        page = self.list_reports_paginated(
            latitude=latitude,
            longitude=longitude,
            radius_km=radius_km,
            include_expired=False,
            include_duplicates=False,
            limit=200,
            offset=0,
            now=reference_now,
        )
        active = [r for r in page.reports if r.reported_at >= cutoff and r.reliability_weight > 0.0]
        if not active:
            return None

        top_report = max(
            active,
            key=lambda r: (_SEVERITY_RANK.get(r.severity, 0) * r.reliability_weight, r.reported_at),
        )
        newest_ts = max(r.reported_at for r in active)
        corroborated_count = sum(1 for r in active if r.status == "corroborated")
        effective_weight = round(max(r.reliability_weight for r in active), 3)

        return HazardReportSummary(
            report_count=len(active),
            independent_report_count=len(active),
            corroborated_count=corroborated_count,
            max_severity=top_report.severity,
            most_recent_reported_at=newest_ts,
            effective_reliability_weight=effective_weight,
            dominant_category=top_report.hazard_type,
        )

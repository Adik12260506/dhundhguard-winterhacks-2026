"""Community road hazard report endpoints backed by the repository abstraction."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.dependencies import get_reports_store
from app.core.exceptions import AppError
from app.schemas.community import (
    HazardReportCreate,
    HazardReportRecord,
    HazardReportsListResponse,
    HazardReportsSummaryResponse,
    HazardType,
)
from app.services.reports_store import ReportsStore

router = APIRouter(prefix="/reports", tags=["reports"])


@router.post(
    "",
    response_model=HazardReportRecord,
    status_code=status.HTTP_201_CREATED,
    summary="Submit a community road hazard report",
)
async def create_hazard_report(
    payload: HazardReportCreate,
    reports_store: Annotated[ReportsStore, Depends(get_reports_store)],
) -> HazardReportRecord:
    """Validate, detect duplicates, persist, and return an unverified hazard report."""
    return reports_store.create_report(payload)


@router.get(
    "",
    response_model=HazardReportsListResponse,
    summary="List recent community-reported road hazards",
)
async def list_hazard_reports(
    reports_store: Annotated[ReportsStore, Depends(get_reports_store)],
    latitude: Annotated[float | None, Query(ge=-90.0, le=90.0)] = None,
    longitude: Annotated[float | None, Query(ge=-180.0, le=180.0)] = None,
    radius_km: Annotated[float, Query(gt=0.0, le=200.0)] = 50.0,
    category: Annotated[HazardType | None, Query()] = None,
    include_expired: Annotated[bool, Query()] = False,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> HazardReportsListResponse:
    """Return paginated reports with optional geographic and category filters."""
    return reports_store.list_reports_paginated(
        latitude=latitude,
        longitude=longitude,
        radius_km=radius_km,
        category=category,
        include_expired=include_expired,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/nearby",
    response_model=HazardReportsListResponse,
    summary="Retrieve nearby community hazard reports with pagination",
)
async def list_nearby_hazard_reports(
    latitude: Annotated[float, Query(..., ge=-90.0, le=90.0)],
    longitude: Annotated[float, Query(..., ge=-180.0, le=180.0)],
    reports_store: Annotated[ReportsStore, Depends(get_reports_store)],
    radius_km: Annotated[float, Query(gt=0.0, le=200.0)] = 25.0,
    category: Annotated[HazardType | None, Query()] = None,
    include_expired: Annotated[bool, Query()] = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> HazardReportsListResponse:
    """Filter reports geographically around a coordinate with pagination metadata."""
    return reports_store.list_reports_paginated(
        latitude=latitude,
        longitude=longitude,
        radius_km=radius_km,
        category=category,
        include_expired=include_expired,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/summary",
    response_model=HazardReportsSummaryResponse,
    summary="Summarize active, corroborated, duplicate, and expired hazard reports",
)
async def summarize_hazard_reports(
    reports_store: Annotated[ReportsStore, Depends(get_reports_store)],
    latitude: Annotated[float | None, Query(ge=-90.0, le=90.0)] = None,
    longitude: Annotated[float | None, Query(ge=-180.0, le=180.0)] = None,
    radius_km: Annotated[float, Query(gt=0.0, le=200.0)] = 25.0,
) -> HazardReportsSummaryResponse:
    """Return aggregate category and reliability status counts."""
    return reports_store.get_summary(
        latitude=latitude,
        longitude=longitude,
        radius_km=radius_km,
    )


@router.get(
    "/{report_id}",
    response_model=HazardReportRecord,
    summary="Retrieve a single community hazard report by ID",
)
async def get_hazard_report(
    report_id: str,
    reports_store: Annotated[ReportsStore, Depends(get_reports_store)],
) -> HazardReportRecord:
    """Fetch a single report with live age, expiration, and corroboration status."""
    record = reports_store.get_report(report_id)
    if record is None:
        raise AppError(
            f"Community hazard report '{report_id}' was not found.",
            status_code=404,
            code="report_not_found",
        )
    return record

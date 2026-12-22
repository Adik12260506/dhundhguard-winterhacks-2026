"""Shared FastAPI dependencies."""

from functools import lru_cache

from app.core.config import get_settings
from app.repositories.reports_repository import (
    DynamoDBReportsRepository,
    ReportsRepository,
    SQLiteReportsRepository,
)
from app.services.geocoding_service import GeocodingService
from app.services.reports_store import ReportsStore
from app.services.route_service import RouteAssessmentService
from app.services.weather_service import WeatherService, build_weather_service


@lru_cache(maxsize=1)
def get_weather_service() -> WeatherService:
    """Return a cached singleton WeatherService so TTL caches persist across requests."""
    return build_weather_service(get_settings())


@lru_cache(maxsize=1)
def get_geocoding_service() -> GeocodingService:
    """Return a cached singleton GeocodingService for Nominatim and OSRM."""
    settings = get_settings()
    return GeocodingService(
        nominatim_base_url=settings.nominatim_base_url,
        osrm_base_url=settings.osrm_base_url,
        timeout_seconds=settings.http_timeout_seconds,
    )


@lru_cache(maxsize=1)
def get_reports_store() -> ReportsStore:
    """Return a cached singleton ReportsStore backed by SQLite or DynamoDB."""
    settings = get_settings()
    repository: ReportsRepository
    if settings.reports_backend == "dynamodb":
        repository = DynamoDBReportsRepository(
            table_name=f"{settings.dynamodb_table_prefix}-hazard-reports",
            region_name=settings.aws_region,
        )
    else:
        repository = SQLiteReportsRepository(db_path=settings.reports_db_path)
    return ReportsStore(repository)


@lru_cache(maxsize=1)
def get_route_service() -> RouteAssessmentService:
    """Return a cached singleton RouteAssessmentService sharing upstream caches."""
    settings = get_settings()
    return RouteAssessmentService(
        geocoding_service=get_geocoding_service(),
        weather_service=get_weather_service(),
        reports_store=get_reports_store(),
        reports_radius_km=settings.reports_radius_km,
        reports_max_age_hours=settings.reports_max_age_hours,
    )

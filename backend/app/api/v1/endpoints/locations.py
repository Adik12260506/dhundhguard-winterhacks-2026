"""Location search endpoint backed by OpenStreetMap Nominatim."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import get_geocoding_service
from app.schemas.community import LocationSearchResponse
from app.services.geocoding_service import GeocodingService

router = APIRouter(prefix="/locations", tags=["locations"])


@router.get(
    "/search",
    response_model=LocationSearchResponse,
    summary="Search places using OpenStreetMap Nominatim",
)
async def search_locations(
    q: Annotated[
        str,
        Query(..., min_length=2, max_length=120, description="Place name to search."),
    ],
    geocoding_service: Annotated[GeocodingService, Depends(get_geocoding_service)],
    limit: Annotated[int, Query(ge=1, le=10)] = 6,
) -> LocationSearchResponse:
    """Return matching WGS84 locations from Nominatim."""
    results = await geocoding_service.search_locations(q.strip(), limit=limit)
    return LocationSearchResponse(query=q.strip(), results=results)

"""OpenStreetMap Nominatim geocoding and OSRM routing clients with caching."""

import logging

import httpx
from pydantic import BaseModel, Field, ValidationError

from app.core.cache import TTLCache
from app.core.exceptions import AppError
from app.schemas.community import LocationSearchResult, RouteSummary

logger = logging.getLogger(__name__)

DEFAULT_USER_AGENT = "DHUNDHGUARD/0.1 (Winter Commute Safety Intelligence Hackathon)"


class _RawNominatimItem(BaseModel):
    display_name: str
    lat: str
    lon: str
    type: str | None = None
    address: dict[str, str] = Field(default_factory=dict)


class GeocodingService:
    """Fetches real place suggestions from OpenStreetMap Nominatim and routes from OSRM."""

    def __init__(
        self,
        *,
        nominatim_base_url: str,
        osrm_base_url: str,
        timeout_seconds: float = 10.0,
        route_cache_ttl_seconds: int = 600,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self._nominatim_url = f"{nominatim_base_url.rstrip('/')}/search"
        self._osrm_base_url = osrm_base_url.rstrip("/")
        self._timeout = httpx.Timeout(timeout_seconds)
        self._external_client = http_client
        self._route_cache: TTLCache[RouteSummary] = TTLCache(
            ttl_seconds=route_cache_ttl_seconds,
            max_entries=128,
        )

    async def _get(self, url: str, params: dict[str, str | int]) -> httpx.Response:
        headers = {"User-Agent": DEFAULT_USER_AGENT, "Accept": "application/json"}
        if self._external_client is not None:
            return await self._external_client.get(
                url, params=params, headers=headers, timeout=self._timeout
            )
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            return await client.get(url, params=params, headers=headers)

    async def search_locations(self, query: str, limit: int = 6) -> list[LocationSearchResult]:
        """Query OpenStreetMap Nominatim for matching places."""
        try:
            response = await self._get(
                self._nominatim_url,
                {
                    "q": query,
                    "format": "jsonv2",
                    "addressdetails": 1,
                    "limit": limit,
                },
            )
        except httpx.TimeoutException as exc:
            raise AppError(
                "Location search timed out contacting OpenStreetMap Nominatim.",
                status_code=504,
                code="geocoding_timeout",
            ) from exc
        except httpx.HTTPError as exc:
            raise AppError(
                f"Unable to reach geocoding provider: {exc}",
                status_code=503,
                code="geocoding_unavailable",
            ) from exc

        if response.status_code >= 400:
            raise AppError(
                f"Geocoding provider returned HTTP {response.status_code}.",
                status_code=502,
                code="geocoding_error",
            )

        try:
            raw_items = response.json()
            if not isinstance(raw_items, list):
                raise ValueError("Expected list response from Nominatim")
            results: list[LocationSearchResult] = []
            for item in raw_items:
                parsed = _RawNominatimItem.model_validate(item)
                results.append(
                    LocationSearchResult(
                        display_name=parsed.display_name,
                        latitude=float(parsed.lat),
                        longitude=float(parsed.lon),
                        place_type=parsed.type,
                        country_code=parsed.address.get("country_code"),
                    )
                )
            return results
        except (ValueError, ValidationError) as exc:
            raise AppError(
                f"Geocoding provider returned invalid data: {exc}",
                status_code=502,
                code="geocoding_invalid_response",
            ) from exc

    async def fetch_route(
        self,
        *,
        origin_lat: float,
        origin_lon: float,
        dest_lat: float,
        dest_lon: float,
    ) -> RouteSummary:
        """Fetch driving route geometry and duration from OSRM with TTL caching.

        Never fabricates distance or geometry when OSRM fails.
        """
        cache_key = f"route:{origin_lat:.4f},{origin_lon:.4f}->{dest_lat:.4f},{dest_lon:.4f}"
        cached = self._route_cache.get(cache_key)
        if cached is not None:
            return cached.value.model_copy(update={"cached": True})

        url = (
            f"{self._osrm_base_url}/route/v1/driving/"
            f"{origin_lon},{origin_lat};{dest_lon},{dest_lat}"
        )
        try:
            response = await self._get(
                url,
                {"overview": "simplified", "geometries": "geojson"},
            )
            if response.status_code == 400:
                return RouteSummary(
                    status="no_route",
                    error_message="OSRM could not process these coordinates into a valid route.",
                )
            if response.status_code >= 400:
                return RouteSummary(
                    status="unavailable",
                    error_message=f"OSRM returned HTTP {response.status_code}.",
                )
            payload = response.json()
            if not isinstance(payload, dict):
                return RouteSummary(
                    status="unavailable",
                    error_message="OSRM returned an invalid JSON payload.",
                )
            if payload.get("code") == "NoRoute" or not payload.get("routes"):
                return RouteSummary(
                    status="no_route",
                    error_message="OSRM found no drivable route between these coordinates.",
                )
            first = payload["routes"][0]
            coords = first.get("geometry", {}).get("coordinates", [])
            # GeoJSON is [lon, lat]; Leaflet expects [lat, lon].
            lat_lon_points = [
                [float(pt[1]), float(pt[0])]
                for pt in coords
                if isinstance(pt, list) and len(pt) >= 2
            ]
            if len(lat_lon_points) < 2:
                return RouteSummary(
                    status="no_route",
                    error_message="OSRM returned insufficient route geometry.",
                )
            summary = RouteSummary(
                status="ok",
                distance_km=round(float(first["distance"]) / 1000.0, 2),
                duration_minutes=round(float(first["duration"]) / 60.0, 1),
                cached=False,
                geometry=lat_lon_points,
            )
            self._route_cache.set(cache_key, summary)
            return summary
        except httpx.TimeoutException:
            return RouteSummary(
                status="unavailable",
                error_message="Routing request timed out contacting OSRM.",
            )
        except Exception as exc:  # noqa: BLE001 — degrade gracefully without fabricating route
            logger.warning("OSRM route lookup failed: %s", exc)
            return RouteSummary(
                status="unavailable",
                error_message=f"Routing service unavailable ({exc}).",
            )

    async def fetch_route_or_raise(
        self,
        *,
        origin_lat: float,
        origin_lon: float,
        dest_lat: float,
        dest_lon: float,
    ) -> RouteSummary:
        """Fetch a valid OSRM route or raise a structured AppError."""
        route = await self.fetch_route(
            origin_lat=origin_lat,
            origin_lon=origin_lon,
            dest_lat=dest_lat,
            dest_lon=dest_lon,
        )
        if route.status == "ok":
            return route
        if route.status == "no_route":
            raise AppError(
                route.error_message or "No drivable route found between origin and destination.",
                status_code=404,
                code="route_not_found",
            )
        is_timeout = bool(route.error_message and "timed out" in route.error_message.lower())
        raise AppError(
            route.error_message or "Routing service is currently unavailable.",
            status_code=504 if is_timeout else 503,
            code="routing_timeout" if is_timeout else "routing_unavailable",
        )

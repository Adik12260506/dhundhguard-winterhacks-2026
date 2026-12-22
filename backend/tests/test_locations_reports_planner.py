"""Tests for locations search, community hazard reports, and departure planner endpoints."""

from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from app.api.dependencies import get_geocoding_service, get_reports_store, get_weather_service
from app.core.config import Settings
from app.main import create_app
from app.schemas.weather import (
    Coordinates,
    DataAvailability,
    HourlyAirQualityPoint,
    HourlyWeatherPoint,
    SourceInfo,
    WeatherIntelligenceResponse,
    WeatherObservations,
)
from app.services.geocoding_service import GeocodingService
from app.services.reports_store import ReportsStore


class _StubWeather:
    async def get_weather_intelligence(
        self,
        *,
        latitude: float,
        longitude: float,
        forecast_hours: int | None = None,
    ) -> WeatherIntelligenceResponse:
        base = datetime(2026, 12, 20, 10, 0, tzinfo=UTC)
        hours = [
            HourlyWeatherPoint(
                time=base,
                temperature_c=1.0,
                relative_humidity_pct=96.0,
                visibility_m=140.0,
                wind_speed_kmh=6.0,
                precipitation_mm=0.0,
            ),
            HourlyWeatherPoint(
                time=base + timedelta(hours=1),
                temperature_c=5.0,
                relative_humidity_pct=70.0,
                visibility_m=6000.0,
                wind_speed_kmh=8.0,
                precipitation_mm=0.0,
            ),
        ]
        aq_hours = [
            HourlyAirQualityPoint(time=base, pm2_5=45.0, pm10=65.0, european_aqi=55.0),
            HourlyAirQualityPoint(
                time=base + timedelta(hours=1), pm2_5=20.0, pm10=35.0, european_aqi=28.0
            ),
        ]
        return WeatherIntelligenceResponse(
            coordinates=Coordinates(latitude=latitude, longitude=longitude),
            weather=WeatherObservations(
                observation_time=base,
                temperature_c=1.0,
                relative_humidity_pct=96.0,
                visibility_m=140.0,
                wind_speed_kmh=6.0,
                precipitation_mm=0.0,
            ),
            hourly_forecast=hours,
            hourly_air_quality=aq_hours,
            observation_timestamp=base,
            retrieved_at=base,
            sources={
                "weather": SourceInfo(
                    provider="open-meteo-weather",
                    endpoint="https://weather.test/v1/forecast",
                    status="ok",
                    observation_time=base,
                    retrieved_at=base,
                )
            },
            data_availability=DataAvailability(
                temperature=True,
                relative_humidity=True,
                visibility=True,
                wind_speed=True,
                precipitation=True,
                hourly_weather_forecast=True,
                pm2_5=True,
                pm10=True,
                european_aqi=True,
                us_aqi=False,
                hourly_air_quality_forecast=True,
                missing_measurements=["us_aqi"],
            ),
        )


def _mock_geocoding_handler(request: httpx.Request) -> httpx.Response:
    if "search" in request.url.path:
        return httpx.Response(
            200,
            json=[
                {
                    "display_name": "New Delhi, India",
                    "lat": "28.6139",
                    "lon": "77.2090",
                    "type": "administrative",
                    "address": {"country_code": "in"},
                }
            ],
        )
    return httpx.Response(
        200,
        json={
            "routes": [
                {
                    "distance": 12450.0,
                    "duration": 1380.0,
                    "geometry": {
                        "coordinates": [[77.2090, 28.6139], [77.2500, 28.5800]]
                    },
                }
            ]
        },
    )


def test_location_search_and_reports_and_planner(tmp_path: Path) -> None:
    store = ReportsStore(str(tmp_path / "reports.db"))
    app = create_app(settings=Settings(_env_file=None, app_env="test", log_level="WARNING"))
    app.dependency_overrides[get_reports_store] = lambda: store
    app.dependency_overrides[get_weather_service] = lambda: _StubWeather()
    http_client = httpx.AsyncClient(transport=httpx.MockTransport(_mock_geocoding_handler))
    app.dependency_overrides[get_geocoding_service] = lambda: GeocodingService(
        nominatim_base_url="https://nominatim.test",
        osrm_base_url="https://osrm.test",
        http_client=http_client,
    )

    with TestClient(app) as client:
        # 1. Geocoding search
        loc_resp = client.get("/api/v1/locations/search?q=Delhi")
        assert loc_resp.status_code == 200
        assert loc_resp.json()["results"][0]["latitude"] == 28.6139

        # 2. Submit community report & verify persistence
        create_resp = client.post(
            "/api/v1/reports",
            json={
                "hazard_type": "dense_fog",
                "severity": "high",
                "latitude": 28.614,
                "longitude": 77.209,
                "location_label": "India Gate Circle",
                "description": "Visibility under 100m near outer circle.",
            },
        )
        assert create_resp.status_code == 201
        created = create_resp.json()
        assert created["hazard_type"] == "dense_fog"

        list_resp = client.get("/api/v1/reports?latitude=28.6139&longitude=77.209&radius_km=5")
        assert list_resp.status_code == 200
        assert list_resp.json()["total"] == 1

        # 3. Departure planner picks the later clearer hour and returns OSRM route
        plan_resp = client.get(
            "/api/v1/planner/departure"
            "?origin_lat=28.6139&origin_lon=77.2090&dest_lat=28.5800&dest_lon=77.2500"
        )
        assert plan_resp.status_code == 200
        plan = plan_resp.json()
        assert plan["route"]["status"] == "ok"
        assert plan["route"]["distance_km"] == 12.45
        assert plan["route"]["geometry"] == [[28.6139, 77.209], [28.58, 77.25]]
        assert plan["recommended_window"]["visibility_m"] == 6000.0
        assert plan["recommended_window"]["is_recommended"] is True

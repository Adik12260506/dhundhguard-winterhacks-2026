"""Tests for route sampling, GET /api/v1/routes/assessment, and /departure-windows."""

from datetime import UTC, datetime, timedelta

import httpx
from fastapi.testclient import TestClient

from app.api.dependencies import get_route_service
from app.core.config import Settings
from app.core.exceptions import AppError
from app.core.geo import sample_route_coordinates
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
from app.services.route_service import RouteAssessmentService


class _FakeWeatherService:
    def __init__(
        self,
        *,
        missing_visibility: bool = False,
        fail_weather: bool = False,
        varying_fog: bool = False,
        base_time: datetime | None = None,
    ) -> None:
        self.missing_visibility = missing_visibility
        self.fail_weather = fail_weather
        self.varying_fog = varying_fog
        self.base_time = base_time or datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
        self.call_count = 0

    async def get_weather_intelligence(
        self,
        *,
        latitude: float,
        longitude: float,
        forecast_hours: int | None = None,
    ) -> WeatherIntelligenceResponse:
        self.call_count += 1
        if self.fail_weather:
            raise AppError(
                "Upstream weather unavailable.",
                status_code=503,
                code="upstream_unavailable",
            )

        hours: list[HourlyWeatherPoint] = []
        aq_hours: list[HourlyAirQualityPoint] = []
        for offset in range(48):
            ts = self.base_time + timedelta(hours=offset)
            # Waypoint around lat ~30.1 gets dense fog during early hours when varying_fog=True
            is_fog_zone = self.varying_fog and (29.5 <= latitude <= 30.2) and offset < 3
            if self.missing_visibility:
                vis = None
            elif is_fog_zone:
                vis = 140.0
            elif self.varying_fog and offset < 2:
                vis = 400.0
            else:
                vis = 9000.0

            hours.append(
                HourlyWeatherPoint(
                    time=ts,
                    temperature_c=2.0 if offset < 3 else 10.0,
                    relative_humidity_pct=96.0 if is_fog_zone else 55.0,
                    visibility_m=vis,
                    wind_speed_kmh=6.0,
                    precipitation_mm=0.0,
                )
            )
            aq_hours.append(
                HourlyAirQualityPoint(
                    time=ts,
                    pm2_5=85.0 if offset < 2 else 18.0,
                    pm10=120.0 if offset < 2 else 28.0,
                    european_aqi=88.0 if offset < 2 else 22.0,
                    us_aqi=165.0 if offset < 2 else 55.0,
                )
            )

        return WeatherIntelligenceResponse(
            coordinates=Coordinates(latitude=latitude, longitude=longitude),
            weather=WeatherObservations(
                observation_time=self.base_time,
                temperature_c=hours[0].temperature_c,
                relative_humidity_pct=hours[0].relative_humidity_pct,
                visibility_m=hours[0].visibility_m,
                wind_speed_kmh=hours[0].wind_speed_kmh,
                precipitation_mm=hours[0].precipitation_mm,
            ),
            hourly_forecast=hours,
            hourly_air_quality=aq_hours,
            observation_timestamp=self.base_time,
            retrieved_at=self.base_time,
            sources={
                "weather": SourceInfo(
                    provider="open-meteo-weather",
                    endpoint="https://weather.test/v1/forecast",
                    status="ok",
                    observation_time=self.base_time,
                    retrieved_at=self.base_time,
                    model_grid_distance_km=4.5,
                ),
                "air_quality": SourceInfo(
                    provider="open-meteo-air-quality",
                    endpoint="https://aq.test/v1/air-quality",
                    status="ok",
                    observation_time=self.base_time,
                    retrieved_at=self.base_time,
                    model_grid_distance_km=3.0,
                ),
            },
            data_availability=DataAvailability(
                temperature=True,
                relative_humidity=True,
                visibility=not self.missing_visibility,
                wind_speed=True,
                precipitation=True,
                hourly_weather_forecast=True,
                pm2_5=True,
                pm10=True,
                european_aqi=True,
                us_aqi=True,
                hourly_air_quality_forecast=True,
                missing_measurements=["visibility"] if self.missing_visibility else [],
            ),
        )


def _osrm_ok_handler(counter: dict[str, int]):
    def handler(request: httpx.Request) -> httpx.Response:
        counter["calls"] += 1
        return httpx.Response(
            200,
            json={
                "code": "Ok",
                "routes": [
                    {
                        "distance": 240000.0,
                        "duration": 14400.0,
                        "geometry": {
                            "coordinates": [
                                [77.2090, 28.6139],
                                [76.9800, 29.3900],
                                [76.9000, 29.9500],
                                [76.7794, 30.7333],
                            ]
                        },
                    }
                ],
            },
        )

    return handler


def _build_client(
    *,
    osrm_handler,
    weather_service: _FakeWeatherService,
) -> TestClient:
    http_client = httpx.AsyncClient(transport=httpx.MockTransport(osrm_handler))
    geocoding = GeocodingService(
        nominatim_base_url="https://nominatim.test",
        osrm_base_url="https://osrm.test",
        http_client=http_client,
    )
    route_svc = RouteAssessmentService(
        geocoding_service=geocoding,
        weather_service=weather_service,  # type: ignore[arg-type]
        reports_store=ReportsStore(":memory:"),
    )
    app = create_app(settings=Settings(_env_file=None, app_env="test", log_level="WARNING"))
    app.dependency_overrides[get_route_service] = lambda: route_svc
    return TestClient(app)


def test_sample_route_coordinates_respects_bounds_and_short_routes() -> None:
    short_geom = [[28.6139, 77.2090], [28.6300, 77.2200]]
    short_samples = sample_route_coordinates(short_geom, max_samples=6, min_spacing_km=15.0)
    assert len(short_samples) == 2
    assert short_samples[0].label == "Origin"
    assert short_samples[-1].label == "Destination"

    long_geom = [[28.6139, 77.2090], [29.6000, 77.0000], [30.7333, 76.7794]]
    long_samples = sample_route_coordinates(long_geom, max_samples=5, min_spacing_km=15.0)
    assert len(long_samples) == 5
    assert long_samples[0].distance_from_origin_km == 0.0
    assert long_samples[-1].distance_from_origin_km > 200.0


def test_valid_route_assessment_and_departure_windows_use_cache() -> None:
    counter = {"calls": 0}
    base_time = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    weather_svc = _FakeWeatherService(varying_fog=True, base_time=base_time)

    with _build_client(
        osrm_handler=_osrm_ok_handler(counter),
        weather_service=weather_svc,
    ) as client:
        assess_resp = client.get(
            "/api/v1/routes/assessment",
            params={
                "origin_lat": 28.6139,
                "origin_lon": 77.2090,
                "dest_lat": 30.7333,
                "dest_lon": 76.7794,
                "departure_time": base_time.isoformat(),
                "max_samples": 5,
            },
        )
        assert assess_resp.status_code == 200
        body = assess_resp.json()
        assert body["route"]["distance_km"] == 240.0
        assert body["sampling_policy"]["actual_samples"] == 5
        assert body["summary"]["is_complete"] is True
        assert body["summary"]["highest_risk_sample"] is not None
        assert (
            "not verified physical road-condition measurements"
            in body["summary"]["estimate_notice"].lower()
        )
        assert counter["calls"] == 1

        # Calling departure windows reuses the cached OSRM route (no duplicate OSRM call).
        win_resp = client.get(
            "/api/v1/routes/departure-windows",
            params={
                "origin_lat": 28.6139,
                "origin_lon": 77.2090,
                "dest_lat": 30.7333,
                "dest_lon": 76.7794,
                "start_time": base_time.isoformat(),
                "window_count": 5,
                "interval_hours": 2,
                "max_samples": 5,
            },
        )
        assert win_resp.status_code == 200
        win_body = win_resp.json()
        assert counter["calls"] == 1
        assert win_body["recommendation_supported"] is True
        assert win_body["recommended_window"] is not None
        # Later window clears fog and AQI so it should beat the earliest window.
        assert (
            win_body["recommended_window"]["departure_time"]
            != win_body["windows"][0]["departure_time"]
        )
        assert any(len(w["major_risk_changes"]) > 0 for w in win_body["windows"][1:])


def test_missing_visibility_prevents_safe_label_and_recommendation() -> None:
    counter = {"calls": 0}
    weather_svc = _FakeWeatherService(missing_visibility=True)

    with _build_client(
        osrm_handler=_osrm_ok_handler(counter),
        weather_service=weather_svc,
    ) as client:
        assess_resp = client.get(
            "/api/v1/routes/assessment"
            "?origin_lat=28.6139&origin_lon=77.2090&dest_lat=30.7333&dest_lon=76.7794"
        )
        assert assess_resp.status_code == 200
        body = assess_resp.json()
        assert body["summary"]["is_complete"] is False
        assert body["summary"]["overall_risk_category"] == "insufficient_data"
        assert body["summary"]["visibility_coverage"] == 0.0
        assert any("must not be labeled safe" in w.lower() for w in body["summary"]["warnings"])

        win_resp = client.get(
            "/api/v1/routes/departure-windows"
            "?origin_lat=28.6139&origin_lon=77.2090&dest_lat=30.7333&dest_lon=76.7794"
        )
        assert win_resp.status_code == 200
        win_body = win_resp.json()
        assert win_body["recommendation_supported"] is False
        assert win_body["recommended_window"] is None
        assert (
            "no reliable departure recommendation"
            in win_body["recommendation_explanation"].lower()
        )


def test_weather_failure_along_route_returns_incomplete_no_recommendation() -> None:
    counter = {"calls": 0}
    weather_svc = _FakeWeatherService(fail_weather=True)

    with _build_client(
        osrm_handler=_osrm_ok_handler(counter),
        weather_service=weather_svc,
    ) as client:
        resp = client.get(
            "/api/v1/routes/assessment"
            "?origin_lat=28.6139&origin_lon=77.2090&dest_lat=30.7333&dest_lon=76.7794"
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["summary"]["forecast_coverage"] == 0.0
        assert body["summary"]["overall_risk_category"] == "insufficient_data"
        assert all(s["data_status"] == "unavailable" for s in body["samples"])


def test_invalid_route_no_route_found_returns_404() -> None:
    def no_route_handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"code": "NoRoute", "routes": []})

    with _build_client(
        osrm_handler=no_route_handler,
        weather_service=_FakeWeatherService(),
    ) as client:
        resp = client.get(
            "/api/v1/routes/assessment"
            "?origin_lat=28.6139&origin_lon=77.2090&dest_lat=0.0&dest_lon=0.0"
        )
        assert resp.status_code == 404
        assert resp.json()["error"]["code"] == "route_not_found"


def test_osrm_timeout_returns_504() -> None:
    def timeout_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)

    with _build_client(
        osrm_handler=timeout_handler,
        weather_service=_FakeWeatherService(),
    ) as client:
        resp = client.get(
            "/api/v1/routes/departure-windows"
            "?origin_lat=28.6139&origin_lon=77.2090&dest_lat=30.7333&dest_lon=76.7794"
        )
        assert resp.status_code == 504
        assert resp.json()["error"]["code"] == "routing_timeout"

"""Endpoint tests for GET /api/v1/weather and GET /api/v1/risk/assessment."""

from datetime import UTC, datetime

from fastapi.testclient import TestClient

from app.api.dependencies import get_reports_store, get_weather_service
from app.core.config import Settings
from app.core.exceptions import AppError
from app.main import create_app
from app.schemas.weather import (
    AirQualityReadings,
    Coordinates,
    DataAvailability,
    HourlyAirQualityPoint,
    HourlyWeatherPoint,
    SourceInfo,
    WeatherIntelligenceResponse,
    WeatherObservations,
)
from app.services.reports_store import ReportsStore


class _StubWeatherService:
    def __init__(
        self,
        response: WeatherIntelligenceResponse | None = None,
        error: Exception | None = None,
    ):
        self._response = response
        self._error = error

    async def get_weather_intelligence(
        self,
        *,
        latitude: float,
        longitude: float,
        forecast_hours: int | None = None,
    ):
        if self._error is not None:
            raise self._error
        assert self._response is not None
        return self._response.model_copy(
            update={"coordinates": Coordinates(latitude=latitude, longitude=longitude)}
        )


def _sample_response(
    *,
    visibility_m: float | None = 150.0,
    eaqi: float = 95.0,
) -> WeatherIntelligenceResponse:
    now = datetime.now(UTC)
    return WeatherIntelligenceResponse(
        coordinates=Coordinates(latitude=28.6139, longitude=77.2090),
        weather=WeatherObservations(
            observation_time=now,
            temperature_c=2.5,
            relative_humidity_pct=96.0,
            visibility_m=visibility_m,
            wind_speed_kmh=5.0,
            precipitation_mm=0.0,
        ),
        hourly_forecast=[
            HourlyWeatherPoint(
                time=now,
                temperature_c=2.5,
                relative_humidity_pct=96.0,
                visibility_m=visibility_m,
                wind_speed_kmh=5.0,
                precipitation_mm=0.0,
            )
        ],
        air_quality=AirQualityReadings(
            observation_time=now,
            pm2_5=110.0,
            pm10=160.0,
            european_aqi=eaqi,
            us_aqi=195.0,
        ),
        hourly_air_quality=[
            HourlyAirQualityPoint(
                time=now,
                pm2_5=110.0,
                pm10=160.0,
                european_aqi=eaqi,
                us_aqi=195.0,
            )
        ],
        observation_timestamp=now,
        retrieved_at=now,
        sources={
            "weather": SourceInfo(
                provider="open-meteo-weather",
                endpoint="https://api.open-meteo.com/v1/forecast",
                status="ok",
                observation_time=now,
                retrieved_at=now,
                model_grid_distance_km=4.2,
            ),
            "air_quality": SourceInfo(
                provider="open-meteo-air-quality",
                endpoint="https://air-quality-api.open-meteo.com/v1/air-quality",
                status="ok",
                observation_time=now,
                retrieved_at=now,
                model_grid_distance_km=2.0,
            ),
        },
        data_availability=DataAvailability(
            temperature=True,
            relative_humidity=True,
            visibility=visibility_m is not None,
            wind_speed=True,
            precipitation=True,
            hourly_weather_forecast=True,
            pm2_5=True,
            pm10=True,
            european_aqi=True,
            us_aqi=True,
            hourly_air_quality_forecast=True,
            missing_measurements=[] if visibility_m is not None else ["visibility"],
        ),
    )


def _make_client(stub: _StubWeatherService) -> TestClient:
    app = create_app(settings=Settings(_env_file=None, app_env="test", log_level="WARNING"))
    app.dependency_overrides[get_weather_service] = lambda: stub
    app.dependency_overrides[get_reports_store] = lambda: ReportsStore(":memory:")
    return TestClient(app)


def test_weather_endpoint_returns_expected_contract() -> None:
    with _make_client(_StubWeatherService(response=_sample_response())) as client:
        response = client.get("/api/v1/weather?latitude=28.6139&longitude=77.2090")

    assert response.status_code == 200
    body = response.json()
    assert body["coordinates"] == {"latitude": 28.6139, "longitude": 77.2090}
    assert body["weather"]["visibility_m"] == 150.0
    assert body["air_quality"]["european_aqi"] == 95.0
    assert body["observation_timestamp"] is not None
    assert body["sources"]["weather"]["provider"] == "open-meteo-weather"
    assert body["data_availability"]["visibility"] is True


def test_risk_assessment_endpoint_returns_risk_and_independent_confidence() -> None:
    with _make_client(_StubWeatherService(response=_sample_response())) as client:
        response = client.get("/api/v1/risk/assessment?latitude=28.6139&longitude=77.2090")

    assert response.status_code == 200
    body = response.json()
    assert 0 <= body["risk"]["score"] <= 100
    assert body["risk"]["category"] in ("moderate", "elevated", "high", "severe")
    assert 0 <= body["confidence"]["score"] <= 100
    assert "never implies that a journey is safe" in body["confidence"]["safety_notice"].lower()
    assert "not officially certified" in body["risk"]["disclaimer"].lower()


def test_invalid_coordinates_return_422_error_envelope() -> None:
    with _make_client(_StubWeatherService(response=_sample_response())) as client:
        wx_resp = client.get("/api/v1/weather?latitude=120&longitude=77.2")
        risk_resp = client.get("/api/v1/risk/assessment?latitude=28.6&longitude=-200")

    assert wx_resp.status_code == 422
    assert wx_resp.json()["error"]["code"] == "validation_error"
    assert risk_resp.status_code == 422
    assert risk_resp.json()["error"]["code"] == "validation_error"


def test_upstream_timeout_returns_504_error_envelope() -> None:
    err = AppError(
        "Unable to retrieve live weather or air quality data from Open-Meteo.",
        status_code=504,
        code="upstream_timeout",
    )
    with _make_client(_StubWeatherService(error=err)) as client:
        response = client.get("/api/v1/weather?latitude=28.6139&longitude=77.2090")

    assert response.status_code == 504
    assert response.json()["error"]["code"] == "upstream_timeout"

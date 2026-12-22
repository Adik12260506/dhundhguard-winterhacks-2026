"""Comprehensive tests for community hazard reporting, reliability, and persistence."""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.api.dependencies import get_reports_store
from app.core.config import Settings
from app.core.exceptions import AppError
from app.main import create_app
from app.repositories.reports_repository import (
    DynamoDBReportsRepository,
    ReportsRepository,
    SQLiteReportsRepository,
)
from app.schemas.community import HazardReportCreate, HazardReportStored
from app.schemas.weather import WeatherObservations
from app.services.reports_store import ReportsStore
from app.services.risk_engine import evaluate_risk


class _FailingRepo(ReportsRepository):
    @property
    def backend_name(self) -> str:
        return "failing"

    def save(self, record: HazardReportStored) -> HazardReportStored:
        raise AppError("Database offline.", status_code=503, code="database_unavailable")

    def get_by_id(self, report_id: str) -> HazardReportStored | None:
        raise AppError("Database offline.", status_code=503, code="database_unavailable")

    def list_all(self, *, limit: int = 500) -> list[HazardReportStored]:
        raise AppError("Database offline.", status_code=503, code="database_unavailable")

    def delete_expired(self, *, now: datetime) -> int:
        raise AppError("Database offline.", status_code=503, code="database_unavailable")


class _FakeDynamoTable:
    def __init__(self) -> None:
        self.items: dict[str, dict[str, Any]] = {}

    def put_item(self, *, Item: dict[str, Any]) -> None:  # noqa: N803
        self.items[str(Item["id"])] = Item

    def get_item(self, *, Key: dict[str, Any]) -> dict[str, Any]:  # noqa: N803
        item = self.items.get(str(Key["id"]))
        return {"Item": item} if item else {}

    def scan(self, *, Limit: int = 500) -> dict[str, Any]:  # noqa: N803
        return {"Items": list(self.items.values())[:Limit]}


class _FakeDynamoResource:
    def __init__(self) -> None:
        self.table = _FakeDynamoTable()

    def Table(self, _: str) -> _FakeDynamoTable:  # noqa: N802
        return self.table


def _make_client(store: ReportsStore) -> TestClient:
    app = create_app(settings=Settings(_env_file=None, app_env="test", log_level="WARNING"))
    app.dependency_overrides[get_reports_store] = lambda: store
    return TestClient(app)


def test_submission_retrieval_and_pii_rejection(tmp_path: Path) -> None:
    store = ReportsStore(SQLiteReportsRepository(str(tmp_path / "reports.db")))

    with _make_client(store) as client:
        # Reject unknown personal info fields
        pii_resp = client.post(
            "/api/v1/reports",
            json={
                "hazard_type": "accident",
                "severity": "high",
                "latitude": 28.6139,
                "longitude": 77.2090,
                "description": "Two vehicles stopped in left lane.",
                "email": "user@example.com",
            },
        )
        assert pii_resp.status_code == 422

        # Valid submission
        create_resp = client.post(
            "/api/v1/reports",
            json={
                "hazard_type": "accident",
                "severity": "high",
                "latitude": 28.6139,
                "longitude": 77.2090,
                "location_label": "Ring Road",
                "description": "Two vehicles stopped in left lane.",
            },
        )
        assert create_resp.status_code == 201
        created = create_resp.json()
        assert created["status"] == "unverified"
        assert created["authority_verified"] is False
        assert "not a confirmed accident" in created["reliability_notice"].lower()

        # Retrieve by ID
        get_resp = client.get(f"/api/v1/reports/{created['id']}")
        assert get_resp.status_code == 200
        assert get_resp.json()["id"] == created["id"]

        # Unknown ID -> 404
        missing_resp = client.get("/api/v1/reports/does-not-exist")
        assert missing_resp.status_code == 404
        assert missing_resp.json()["error"]["code"] == "report_not_found"


def test_invalid_coordinates_and_future_timestamp_rejected(tmp_path: Path) -> None:
    store = ReportsStore(SQLiteReportsRepository(str(tmp_path / "reports.db")))
    future_ts = (datetime.now(UTC) + timedelta(hours=3)).isoformat()

    with _make_client(store) as client:
        bad_coords = client.post(
            "/api/v1/reports",
            json={
                "hazard_type": "dense_fog",
                "latitude": 120.0,
                "longitude": 77.2,
                "description": "Heavy fog across highway.",
            },
        )
        assert bad_coords.status_code == 422

        bad_time = client.post(
            "/api/v1/reports",
            json={
                "hazard_type": "dense_fog",
                "latitude": 28.6,
                "longitude": 77.2,
                "description": "Heavy fog across highway.",
                "reported_at": future_ts,
            },
        )
        assert bad_time.status_code == 422


def test_duplicate_detection_and_independent_corroboration(tmp_path: Path) -> None:
    store = ReportsStore(SQLiteReportsRepository(str(tmp_path / "reports.db")))
    now = datetime.now(UTC)

    with _make_client(store) as client:
        first = client.post(
            "/api/v1/reports",
            json={
                "hazard_type": "road_blockage",
                "severity": "high",
                "latitude": 28.6139,
                "longitude": 77.2090,
                "description": "Fallen tree blocking both northbound lanes.",
                "reported_at": (now - timedelta(minutes=10)).isoformat(),
            },
        ).json()
        assert first["status"] == "unverified"
        assert "not a confirmed road closure" in first["reliability_notice"].lower()

        # Duplicate report (very close, same description & category)
        dup = client.post(
            "/api/v1/reports",
            json={
                "hazard_type": "road_blockage",
                "severity": "high",
                "latitude": 28.6142,
                "longitude": 77.2091,
                "description": "Fallen tree blocking both northbound lanes.",
                "reported_at": (now - timedelta(minutes=5)).isoformat(),
            },
        ).json()
        assert dup["is_duplicate"] is True
        assert dup["duplicate_of"] == first["id"]
        assert dup["status"] == "duplicate"
        assert dup["reliability_weight"] == 0.0

        # Distinct independent corroborating report (~1.5 km away, different wording)
        corrob = client.post(
            "/api/v1/reports",
            json={
                "hazard_type": "road_blockage",
                "severity": "high",
                "latitude": 28.6270,
                "longitude": 77.2110,
                "description": "Traffic completely halted near metro pillar due to debris.",
                "reported_at": (now - timedelta(minutes=2)).isoformat(),
            },
        ).json()
        assert corrob["is_duplicate"] is False
        assert corrob["status"] == "corroborated"
        assert corrob["corroboration_count"] == 2
        assert corrob["authority_verified"] is False
        assert "not a confirmed road closure" in corrob["reliability_notice"].lower()

        summary = client.get(
            "/api/v1/reports/summary?latitude=28.6139&longitude=77.2090&radius_km=10"
        ).json()
        assert summary["active_independent_count"] == 2
        assert summary["corroborated_count"] == 2
        assert summary["duplicate_count"] == 1


def test_expired_reports_excluded_from_nearby_and_risk_summary(tmp_path: Path) -> None:
    store = ReportsStore(SQLiteReportsRepository(str(tmp_path / "reports.db")))
    old_ts = datetime.now(UTC) - timedelta(hours=10)

    with _make_client(store) as client:
        old_rep = client.post(
            "/api/v1/reports",
            json={
                "hazard_type": "dense_fog",
                "severity": "severe",
                "latitude": 28.6139,
                "longitude": 77.2090,
                "description": "Old dense fog observation from last night.",
                "reported_at": old_ts.isoformat(),
            },
        ).json()
        assert old_rep["is_expired"] is True
        assert old_rep["status"] == "expired"
        assert old_rep["reliability_weight"] == 0.0

        active_nearby = client.get(
            "/api/v1/reports/nearby?latitude=28.6139&longitude=77.2090&radius_km=10"
        ).json()
        assert active_nearby["total"] == 0

        with_expired = client.get(
            "/api/v1/reports/nearby"
            "?latitude=28.6139&longitude=77.2090&radius_km=10&include_expired=true"
        ).json()
        assert with_expired["total"] == 1

        assert (
            store.summarize_nearby(latitude=28.6139, longitude=77.2090, radius_km=10.0)
            is None
        )


def test_pagination_and_geographic_filtering(tmp_path: Path) -> None:
    store = ReportsStore(SQLiteReportsRepository(str(tmp_path / "reports.db")))
    now = datetime.now(UTC)

    with _make_client(store) as client:
        # 3 nearby reports in Delhi + 1 distant report in Mumbai
        for idx in range(3):
            client.post(
                "/api/v1/reports",
                json={
                    "hazard_type": "waterlogging",
                    "severity": "moderate",
                    "latitude": 28.61 + idx * 0.01,
                    "longitude": 77.20,
                    "description": f"Waterlogging patch number {idx} near underpass.",
                    "reported_at": (now - timedelta(minutes=idx * 10)).isoformat(),
                },
            )
        client.post(
            "/api/v1/reports",
            json={
                "hazard_type": "waterlogging",
                "severity": "high",
                "latitude": 19.0760,
                "longitude": 72.8777,
                "description": "Heavy waterlogging in Mumbai suburb.",
            },
        )

        page1 = client.get(
            "/api/v1/reports/nearby?latitude=28.6139&longitude=77.2090&radius_km=15&limit=2&offset=0"
        ).json()
        assert page1["total"] == 3
        assert len(page1["reports"]) == 2
        assert page1["has_more"] is True

        page2 = client.get(
            "/api/v1/reports/nearby?latitude=28.6139&longitude=77.2090&radius_km=15&limit=2&offset=2"
        ).json()
        assert page2["total"] == 3
        assert len(page2["reports"]) == 1
        assert page2["has_more"] is False


def test_database_failure_returns_503_error_envelope() -> None:
    store = ReportsStore(_FailingRepo())

    with _make_client(store) as client:
        resp = client.get("/api/v1/reports/summary")
        assert resp.status_code == 503
        assert resp.json()["error"]["code"] == "database_unavailable"


def test_persistence_across_application_restart(tmp_path: Path) -> None:
    db_file = str(tmp_path / "persistent_restart.db")

    # Instance 1 writes a report and shuts down cleanly.
    store_1 = ReportsStore(SQLiteReportsRepository(db_file))
    with _make_client(store_1) as client_1:
        created = client_1.post(
            "/api/v1/reports",
            json={
                "hazard_type": "poor_visibility",
                "severity": "high",
                "latitude": 30.7333,
                "longitude": 76.7794,
                "location_label": "Sector 17",
                "description": "Thick haze reducing road visibility sharply.",
            },
        ).json()
        report_id = created["id"]

    # Instance 2 simulates a complete server restart opening the same database file.
    store_2 = ReportsStore(SQLiteReportsRepository(db_file))
    with _make_client(store_2) as client_2:
        fetched = client_2.get(f"/api/v1/reports/{report_id}")
        assert fetched.status_code == 200
        assert fetched.json()["description"] == "Thick haze reducing road visibility sharply."
        assert fetched.json()["hazard_type"] == "poor_visibility"


def test_dynamodb_repository_contract() -> None:
    fake_resource = _FakeDynamoResource()
    repo = DynamoDBReportsRepository(
        table_name="dhundhguard-test-hazard-reports",
        region_name="ap-south-1",
        dynamodb_resource=fake_resource,
    )
    store = ReportsStore(repo)
    assert store.backend_name == "dynamodb"

    with _make_client(store) as client:
        created = client.post(
            "/api/v1/reports",
            json={
                "hazard_type": "other_winter_hazard",
                "severity": "moderate",
                "latitude": 32.2432,
                "longitude": 77.1892,
                "description": "Slippery frost layer on mountain curve.",
            },
        )
        assert created.status_code == 201
        rid = created.json()["id"]
        assert client.get(f"/api/v1/reports/{rid}").status_code == 200


def test_risk_engine_weights_recent_corroborated_reports_above_stale_unverified(
    tmp_path: Path,
) -> None:
    now = datetime.now(UTC)
    store_fresh = ReportsStore(SQLiteReportsRepository(str(tmp_path / "fresh.db")))
    store_stale = ReportsStore(SQLiteReportsRepository(str(tmp_path / "stale.db")))

    # Fresh corroborated high-severity accident reports
    store_fresh.create_report(
        HazardReportCreate(
            hazard_type="accident",
            severity="high",
            latitude=28.6139,
            longitude=77.2090,
            description="Crash blocking right lane near flyover.",
            reported_at=now - timedelta(minutes=5),
        ),
        now=now,
    )
    store_fresh.create_report(
        HazardReportCreate(
            hazard_type="accident",
            severity="high",
            latitude=28.6200,
            longitude=77.2100,
            description="Emergency vehicles responding near junction.",
            reported_at=now - timedelta(minutes=3),
        ),
        now=now,
    )

    # Older single unverified report (still within 3h accident TTL, lower freshness weight)
    store_stale.create_report(
        HazardReportCreate(
            hazard_type="accident",
            severity="high",
            latitude=28.6139,
            longitude=77.2090,
            description="Crash blocking right lane near flyover.",
            reported_at=now - timedelta(minutes=165),
        ),
        now=now,
    )

    wx = WeatherObservations(
        temperature_c=10.0,
        relative_humidity_pct=60.0,
        visibility_m=8000.0,
        wind_speed_kmh=8.0,
        precipitation_mm=0.0,
    )
    fresh_summary = store_fresh.summarize_nearby(latitude=28.6139, longitude=77.2090, now=now)
    stale_summary = store_stale.summarize_nearby(latitude=28.6139, longitude=77.2090, now=now)

    fresh_risk = evaluate_risk(weather=wx, air_quality=None, hazards=fresh_summary)
    stale_risk = evaluate_risk(weather=wx, air_quality=None, hazards=stale_summary)

    fresh_factor = next(f for f in fresh_risk.factors if f.hazard_domain == "community_hazards")
    stale_factor = next(f for f in stale_risk.factors if f.hazard_domain == "community_hazards")

    assert fresh_factor.raw_score is not None and stale_factor.raw_score is not None
    assert fresh_factor.raw_score > stale_factor.raw_score
    assert fresh_factor.weight > stale_factor.weight
    assert "not officially confirmed" in fresh_factor.explanation.lower()

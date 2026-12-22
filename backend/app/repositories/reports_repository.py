"""Database abstraction layer for community hazard reports (SQLite & DynamoDB)."""

import logging
import sqlite3
from abc import ABC, abstractmethod
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

from app.core.exceptions import AppError
from app.schemas.community import HazardReportStored

logger = logging.getLogger(__name__)


def _parse_iso_utc(raw: str) -> datetime:
    parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    return parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed.astimezone(UTC)


class ReportsRepository(ABC):
    """Abstract persistence contract for community road hazard reports."""

    @property
    @abstractmethod
    def backend_name(self) -> str:
        """Identifier describing the active storage backend."""

    @abstractmethod
    def save(self, record: HazardReportStored) -> HazardReportStored:
        """Persist a new hazard report."""

    @abstractmethod
    def get_by_id(self, report_id: str) -> HazardReportStored | None:
        """Fetch a single report by ID, or None if not found."""

    @abstractmethod
    def list_all(self, *, limit: int = 500) -> list[HazardReportStored]:
        """Return recent stored reports ordered newest-first."""

    @abstractmethod
    def delete_expired(self, *, now: datetime) -> int:
        """Delete reports whose expires_at timestamp is at or before `now`. Return count."""


class SQLiteReportsRepository(ReportsRepository):
    """Local persistent SQLite repository for development and testing."""

    def __init__(self, db_path: str = "./data/dhundhguard_reports.db") -> None:
        self._db_path = db_path
        self._memory_conn: sqlite3.Connection | None = None
        try:
            if db_path == ":memory:":
                self._memory_conn = sqlite3.connect(":memory:", check_same_thread=False)
                self._memory_conn.row_factory = sqlite3.Row
            else:
                Path(db_path).parent.mkdir(parents=True, exist_ok=True)
            self._init_schema()
        except sqlite3.Error as exc:
            logger.exception("Failed to initialize SQLite reports database: %s", exc)
            raise AppError(
                "Community reports database could not be initialized.",
                status_code=503,
                code="database_unavailable",
            ) from exc

    @property
    def backend_name(self) -> str:
        return "sqlite"

    def _connect(self) -> sqlite3.Connection:
        if self._memory_conn is not None:
            return self._memory_conn
        conn = sqlite3.connect(self._db_path, timeout=5.0)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS hazard_reports (
                    id TEXT PRIMARY KEY,
                    hazard_type TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    latitude REAL NOT NULL,
                    longitude REAL NOT NULL,
                    location_label TEXT NOT NULL,
                    description TEXT NOT NULL,
                    reported_at TEXT NOT NULL,
                    expires_at TEXT,
                    is_duplicate INTEGER NOT NULL DEFAULT 0,
                    duplicate_of TEXT
                )
                """
            )
            # Lightweight schema migration for databases created in earlier milestones.
            existing_cols = {
                row["name"] for row in conn.execute("PRAGMA table_info(hazard_reports)").fetchall()
            }
            if "expires_at" not in existing_cols:
                conn.execute("ALTER TABLE hazard_reports ADD COLUMN expires_at TEXT")
            if "is_duplicate" not in existing_cols:
                conn.execute(
                    "ALTER TABLE hazard_reports ADD COLUMN is_duplicate INTEGER NOT NULL DEFAULT 0"
                )
            if "duplicate_of" not in existing_cols:
                conn.execute("ALTER TABLE hazard_reports ADD COLUMN duplicate_of TEXT")
            conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_hazard_reports_reported_at
                ON hazard_reports (reported_at DESC)
                """
            )

    def _row_to_stored(self, row: sqlite3.Row) -> HazardReportStored:
        reported_at = _parse_iso_utc(row["reported_at"])
        raw_expires = row["expires_at"]
        expires_at = _parse_iso_utc(raw_expires) if raw_expires else reported_at
        raw_type = row["hazard_type"]
        # Map legacy stored categories seamlessly.
        legacy_map = {
            "low_visibility": "poor_visibility",
            "road_closure": "road_blockage",
            "black_ice": "other_winter_hazard",
            "other": "other_winter_hazard",
        }
        return HazardReportStored(
            id=row["id"],
            hazard_type=legacy_map.get(raw_type, raw_type),
            severity=row["severity"],
            latitude=row["latitude"],
            longitude=row["longitude"],
            location_label=row["location_label"],
            description=row["description"],
            reported_at=reported_at,
            expires_at=expires_at,
            is_duplicate=bool(row["is_duplicate"]),
            duplicate_of=row["duplicate_of"],
        )

    def save(self, record: HazardReportStored) -> HazardReportStored:
        try:
            with self._connect() as conn:
                conn.execute(
                    """
                    INSERT INTO hazard_reports (
                        id, hazard_type, severity, latitude, longitude,
                        location_label, description, reported_at, expires_at,
                        is_duplicate, duplicate_of
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        record.id,
                        record.hazard_type,
                        record.severity,
                        record.latitude,
                        record.longitude,
                        record.location_label,
                        record.description,
                        record.reported_at.isoformat(),
                        record.expires_at.isoformat(),
                        int(record.is_duplicate),
                        record.duplicate_of,
                    ),
                )
            return record
        except sqlite3.Error as exc:
            logger.exception("SQLite save failed: %s", exc)
            raise AppError(
                "Unable to persist community hazard report.",
                status_code=503,
                code="database_unavailable",
            ) from exc

    def get_by_id(self, report_id: str) -> HazardReportStored | None:
        try:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT * FROM hazard_reports WHERE id = ?",
                    (report_id,),
                ).fetchone()
            return self._row_to_stored(row) if row is not None else None
        except sqlite3.Error as exc:
            logger.exception("SQLite get_by_id failed: %s", exc)
            raise AppError(
                "Unable to retrieve community hazard report.",
                status_code=503,
                code="database_unavailable",
            ) from exc

    def list_all(self, *, limit: int = 500) -> list[HazardReportStored]:
        try:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT * FROM hazard_reports ORDER BY reported_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [self._row_to_stored(row) for row in rows]
        except sqlite3.Error as exc:
            logger.exception("SQLite list_all failed: %s", exc)
            raise AppError(
                "Unable to query community hazard reports.",
                status_code=503,
                code="database_unavailable",
            ) from exc

    def delete_expired(self, *, now: datetime) -> int:
        try:
            cutoff = now.astimezone(UTC).isoformat()
            with self._connect() as conn:
                cursor = conn.execute(
                    "DELETE FROM hazard_reports WHERE expires_at IS NOT NULL AND expires_at <= ?",
                    (cutoff,),
                )
                return int(cursor.rowcount or 0)
        except sqlite3.Error as exc:
            logger.exception("SQLite delete_expired failed: %s", exc)
            raise AppError(
                "Unable to delete expired community hazard reports.",
                status_code=503,
                code="database_unavailable",
            ) from exc


class DynamoDBReportsRepository(ReportsRepository):
    """Production AWS DynamoDB repository (lazily imports boto3)."""

    def __init__(
        self,
        *,
        table_name: str,
        region_name: str,
        dynamodb_resource: Any = None,
    ) -> None:
        self._table_name = table_name
        self._region_name = region_name
        if dynamodb_resource is not None:
            self._table = dynamodb_resource.Table(table_name)
        else:
            try:
                import boto3  # type: ignore[import-not-found]
            except ImportError as exc:
                raise AppError(
                    "boto3 is required when REPORTS_BACKEND=dynamodb.",
                    status_code=503,
                    code="database_unavailable",
                ) from exc
            resource = boto3.resource("dynamodb", region_name=region_name)
            self._table = resource.Table(table_name)

    @property
    def backend_name(self) -> str:
        return "dynamodb"

    def _to_item(self, record: HazardReportStored) -> dict[str, Any]:
        return {
            "id": record.id,
            "hazard_type": record.hazard_type,
            "severity": record.severity,
            "latitude": Decimal(str(record.latitude)),
            "longitude": Decimal(str(record.longitude)),
            "location_label": record.location_label,
            "description": record.description,
            "reported_at": record.reported_at.isoformat(),
            "expires_at": record.expires_at.isoformat(),
            "expires_at_epoch": int(record.expires_at.timestamp()),
            "is_duplicate": record.is_duplicate,
            "duplicate_of": record.duplicate_of,
        }

    def _from_item(self, item: dict[str, Any]) -> HazardReportStored:
        return HazardReportStored(
            id=str(item["id"]),
            hazard_type=item["hazard_type"],
            severity=item["severity"],
            latitude=float(item["latitude"]),
            longitude=float(item["longitude"]),
            location_label=str(item["location_label"]),
            description=str(item["description"]),
            reported_at=_parse_iso_utc(str(item["reported_at"])),
            expires_at=_parse_iso_utc(str(item["expires_at"])),
            is_duplicate=bool(item.get("is_duplicate", False)),
            duplicate_of=item.get("duplicate_of"),
        )

    def save(self, record: HazardReportStored) -> HazardReportStored:
        try:
            self._table.put_item(Item=self._to_item(record))
            return record
        except Exception as exc:  # noqa: BLE001 — normalize botocore/network errors
            logger.exception("DynamoDB put_item failed: %s", exc)
            raise AppError(
                "Unable to persist community hazard report to DynamoDB.",
                status_code=503,
                code="database_unavailable",
            ) from exc

    def get_by_id(self, report_id: str) -> HazardReportStored | None:
        try:
            resp = self._table.get_item(Key={"id": report_id})
            item = resp.get("Item")
            return self._from_item(item) if item else None
        except Exception as exc:  # noqa: BLE001
            logger.exception("DynamoDB get_item failed: %s", exc)
            raise AppError(
                "Unable to retrieve community hazard report from DynamoDB.",
                status_code=503,
                code="database_unavailable",
            ) from exc

    def list_all(self, *, limit: int = 500) -> list[HazardReportStored]:
        try:
            resp = self._table.scan(Limit=limit)
            items = resp.get("Items", [])
            records = [self._from_item(item) for item in items]
            records.sort(key=lambda r: r.reported_at, reverse=True)
            return records[:limit]
        except Exception as exc:  # noqa: BLE001
            logger.exception("DynamoDB scan failed: %s", exc)
            raise AppError(
                "Unable to query community hazard reports from DynamoDB.",
                status_code=503,
                code="database_unavailable",
            ) from exc

    def delete_expired(self, *, now: datetime) -> int:
        """Delete expired items whose expires_at timestamp is at or before `now`."""
        try:
            cutoff = now.astimezone(UTC)
            resp = self._table.scan()
            items = resp.get("Items", [])
            deleted = 0
            for item in items:
                raw_expires = item.get("expires_at")
                if not raw_expires:
                    continue
                if _parse_iso_utc(str(raw_expires)) <= cutoff:
                    self._table.delete_item(Key={"id": str(item["id"])})
                    deleted += 1
            return deleted
        except Exception as exc:  # noqa: BLE001
            logger.exception("DynamoDB expired cleanup failed: %s", exc)
            raise AppError(
                "Unable to delete expired community hazard reports from DynamoDB.",
                status_code=503,
                code="database_unavailable",
            ) from exc

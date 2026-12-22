"""AWS Lambda handler invoked by EventBridge to purge expired community reports."""

import logging
from datetime import UTC, datetime
from typing import Any

from app.api.dependencies import get_reports_store
from app.core.config import get_settings
from app.core.logging import configure_logging
from app.repositories.reports_repository import (
    DynamoDBReportsRepository,
    ReportsRepository,
    SQLiteReportsRepository,
)

logger = logging.getLogger(__name__)


def run_cleanup(
    repository: ReportsRepository,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Delete expired hazard reports from the given repository and return summary."""
    reference_now = now or datetime.now(UTC)
    deleted_count = repository.delete_expired(now=reference_now)
    summary = {
        "status": "ok",
        "backend": repository.backend_name,
        "deleted_count": deleted_count,
        "executed_at": reference_now.isoformat(),
    }
    logger.info("Expired report cleanup completed: %s", summary)
    return summary


def handler(event: dict[str, Any] | None = None, context: Any = None) -> dict[str, Any]:
    """AWS Lambda entrypoint scheduled by Amazon EventBridge."""
    settings = get_settings()
    configure_logging(log_level=settings.log_level, log_format="json")

    logger.info("Starting expired report cleanup (event_source=%s)", (event or {}).get("source"))

    if settings.reports_backend == "dynamodb":
        repository: ReportsRepository = DynamoDBReportsRepository(
            table_name=f"{settings.dynamodb_table_prefix}-hazard-reports",
            region_name=settings.aws_region,
        )
    else:
        # Fallback for local/manual invocations using SQLite.
        get_reports_store()
        repository = SQLiteReportsRepository(db_path=settings.reports_db_path)

    return run_cleanup(repository)

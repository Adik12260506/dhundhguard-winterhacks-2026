"""Tests for AWS Lambda Mangum adapter, EventBridge cleanup, and IaC YAML validity."""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import yaml

from app.api.dependencies import get_reports_store
from app.lambda_cleanup import run_cleanup
from app.lambda_handler import handler as api_lambda_handler
from app.main import app as fastapi_app
from app.repositories.reports_repository import (
    DynamoDBReportsRepository,
    SQLiteReportsRepository,
)
from app.schemas.community import HazardReportStored
from app.services.reports_store import ReportsStore


class _FakeDynamoTable:
    def __init__(self) -> None:
        self.items: dict[str, dict[str, Any]] = {}

    def put_item(self, *, Item: dict[str, Any]) -> None:  # noqa: N803
        self.items[str(Item["id"])] = Item

    def get_item(self, *, Key: dict[str, Any]) -> dict[str, Any]:  # noqa: N803
        item = self.items.get(str(Key["id"]))
        return {"Item": item} if item else {}

    def scan(self, *, Limit: int | None = None) -> dict[str, Any]:  # noqa: N803
        vals = list(self.items.values())
        return {"Items": vals[:Limit] if Limit is not None else vals}

    def delete_item(self, *, Key: dict[str, Any]) -> None:  # noqa: N803
        self.items.pop(str(Key["id"]), None)


class _FakeDynamoResource:
    def __init__(self) -> None:
        self.table = _FakeDynamoTable()

    def Table(self, _: str) -> _FakeDynamoTable:  # noqa: N802
        return self.table


def _apigw_v2_event(
    *,
    method: str,
    path: str,
    query_string: str = "",
    body: dict[str, Any] | None = None,
    origin: str = "http://localhost:5173",
) -> dict[str, Any]:
    return {
        "version": "2.0",
        "routeKey": f"{method} {path}",
        "rawPath": path,
        "rawQueryString": query_string,
        "headers": {
            "host": "example.execute-api.ap-south-1.amazonaws.com",
            "content-type": "application/json",
            "origin": origin,
        },
        "requestContext": {
            "accountId": "123456789012",
            "apiId": "testapi",
            "domainName": "example.execute-api.ap-south-1.amazonaws.com",
            "http": {
                "method": method,
                "path": path,
                "protocol": "HTTP/1.1",
                "sourceIp": "127.0.0.1",
                "userAgent": "pytest",
            },
            "requestId": "lambda-req-1",
            "routeKey": f"{method} {path}",
            "stage": "$default",
            "time": "22/Dec/2026:05:00:00 +0000",
            "timeEpoch": 1797915600000,
        },
        "body": json.dumps(body) if body is not None else None,
        "isBase64Encoded": False,
    }


def test_mangum_handler_serves_health_endpoint() -> None:
    response = api_lambda_handler(_apigw_v2_event(method="GET", path="/api/v1/health"), {})

    assert response["statusCode"] == 200
    body = json.loads(response["body"])
    assert body["status"] == "ok"
    assert body["version"] == "0.1.0"
    headers_lower = {k.lower(): v for k, v in response["headers"].items()}
    assert "x-request-id" in headers_lower


def test_mangum_handler_persists_and_reads_via_dynamodb_repo() -> None:
    fake_resource = _FakeDynamoResource()
    repo = DynamoDBReportsRepository(
        table_name="dhundhguard-test-hazard-reports",
        region_name="ap-south-1",
        dynamodb_resource=fake_resource,
    )
    store = ReportsStore(repo)
    fastapi_app.dependency_overrides[get_reports_store] = lambda: store

    try:
        create_event = _apigw_v2_event(
            method="POST",
            path="/api/v1/reports",
            body={
                "hazard_type": "dense_fog",
                "severity": "high",
                "latitude": 28.6139,
                "longitude": 77.2090,
                "location_label": "NH-48",
                "description": "Dense fog observed near toll plaza.",
            },
        )
        create_resp = api_lambda_handler(create_event, {})
        assert create_resp["statusCode"] == 201
        created = json.loads(create_resp["body"])
        assert created["hazard_type"] == "dense_fog"
        assert created["authority_verified"] is False

        list_event = _apigw_v2_event(
            method="GET",
            path="/api/v1/reports/nearby",
            query_string="latitude=28.6139&longitude=77.2090&radius_km=10",
        )
        list_resp = api_lambda_handler(list_event, {})
        assert list_resp["statusCode"] == 200
        listed = json.loads(list_resp["body"])
        assert listed["total"] == 1
        assert listed["storage"] == "dynamodb"
    finally:
        fastapi_app.dependency_overrides.pop(get_reports_store, None)


def test_cleanup_deletes_only_expired_reports_sqlite_and_dynamodb(tmp_path: Path) -> None:
    now = datetime.now(UTC)
    expired_item = HazardReportStored(
        id="expired-1",
        hazard_type="dense_fog",
        severity="high",
        latitude=28.6,
        longitude=77.2,
        location_label="Old Spot",
        description="Expired fog report from yesterday.",
        reported_at=now - timedelta(hours=10),
        expires_at=now - timedelta(hours=6),
    )
    active_item = HazardReportStored(
        id="active-1",
        hazard_type="dense_fog",
        severity="high",
        latitude=28.6,
        longitude=77.2,
        location_label="Current Spot",
        description="Active fog report.",
        reported_at=now - timedelta(minutes=15),
        expires_at=now + timedelta(hours=3),
    )

    # SQLite cleanup
    sqlite_repo = SQLiteReportsRepository(str(tmp_path / "cleanup.db"))
    sqlite_repo.save(expired_item)
    sqlite_repo.save(active_item)
    sqlite_result = run_cleanup(sqlite_repo, now=now)
    assert sqlite_result["deleted_count"] == 1
    assert sqlite_repo.get_by_id("expired-1") is None
    assert sqlite_repo.get_by_id("active-1") is not None

    # DynamoDB cleanup
    fake_resource = _FakeDynamoResource()
    ddb_repo = DynamoDBReportsRepository(
        table_name="dhundhguard-test-hazard-reports",
        region_name="ap-south-1",
        dynamodb_resource=fake_resource,
    )
    ddb_repo.save(expired_item)
    ddb_repo.save(active_item)
    ddb_result = run_cleanup(ddb_repo, now=now)
    assert ddb_result["deleted_count"] == 1
    assert ddb_repo.get_by_id("expired-1") is None
    assert ddb_repo.get_by_id("active-1") is not None


def test_sam_template_and_amplify_yaml_parse_cleanly() -> None:
    root = Path(__file__).resolve().parents[2]

    class _CfnLoader(yaml.SafeLoader):
        pass

    for tag in ("!Sub", "!Ref", "!GetAtt", "!If", "!Equals", "!Join"):
        _CfnLoader.add_constructor(tag, lambda loader, node: loader.construct_scalar(node)
        if isinstance(node, yaml.ScalarNode)
        else loader.construct_sequence(node))

    sam_doc = yaml.load((root / "infrastructure" / "template.yaml").read_text(), Loader=_CfnLoader)
    assert sam_doc["Transform"] == "AWS::Serverless-2016-10-31"
    for resource_name in (
        "HazardReportsTable",
        "HttpApi",
        "ApiFunction",
        "CleanupFunction",
        "ApiFunctionLogGroup",
        "CleanupFunctionLogGroup",
    ):
        assert resource_name in sam_doc["Resources"]

    assert sam_doc["Resources"]["ApiFunction"]["Properties"]["Handler"] == (
        "app.lambda_handler.handler"
    )
    assert sam_doc["Resources"]["CleanupFunction"]["Properties"]["Handler"] == (
        "app.lambda_cleanup.handler"
    )
    for fn_name in ("ApiFunction", "CleanupFunction"):
        assert sam_doc["Resources"][fn_name]["Metadata"]["BuildMethod"] == "makefile"

    makefile_text = (root / "backend" / "Makefile").read_text()
    assert "build-ApiFunction:" in makefile_text
    assert "build-CleanupFunction:" in makefile_text
    assert "requirements-lambda.txt" in makefile_text

    lambda_reqs = (root / "backend" / "requirements-lambda.txt").read_text()
    for pkg in ("fastapi", "pydantic", "pydantic-settings", "httpx", "mangum", "boto3"):
        assert pkg in lambda_reqs

    amplify_doc = yaml.safe_load((root / "amplify.yml").read_text())
    assert amplify_doc["applications"][0]["appRoot"] == "frontend"

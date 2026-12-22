# DHUNDHGUARD API Contract

Base path: `/api/v1`

Content type: `application/json`

Correlation header: Every response includes `X-Request-ID`. If the client supplies `X-Request-ID`, the backend echoes it back; otherwise it generates a UUID v4.

---

## Standard Error Envelope

All error responses (`4xx` and `5xx`) use this structure:

```json
{
  "error": {
    "code": "http_404",
    "message": "Not Found",
    "details": null,
    "request_id": "550e8400-e29b-41d4-a716-446655440000"
  }
}
```

| Field | Type | Description |
|---|---|---|
| `error.code` | `string` | Machine-readable error code (e.g. `http_404`, `validation_error`, `upstream_unavailable`, `upstream_timeout`). |
| `error.message` | `string` | Human-readable explanation of the error. |
| `error.details` | `any \| null` | Optional structured context (e.g., validation errors or per-provider failure details). |
| `error.request_id` | `string \| null` | Matches the `X-Request-ID` response header. |

---

## Implemented Endpoints

### `GET /api/v1/health`

Returns running backend service status, version, environment, and UTC timestamp.

#### Response `200 OK`
```json
{
  "status": "ok",
  "service": "DHUNDHGUARD API",
  "version": "0.1.0",
  "environment": "development",
  "timestamp": "2026-12-20T09:00:00.123456+00:00"
}
```

---

### `GET /api/v1/weather`

Retrieves live weather observations, hourly forecasts, and air quality readings from the Open-Meteo Weather and Air Quality APIs.

#### Query Parameters

| Parameter | Type | Constraints | Default | Description |
|---|---|---|---|---|
| `latitude` | `number` | `-90..90` | required | WGS84 latitude in decimal degrees. |
| `longitude` | `number` | `-180..180` | required | WGS84 longitude in decimal degrees. |
| `forecast_hours` | `integer` | `1..72` | `24` | Number of hourly forecast points to retrieve. |

#### Response `200 OK`
Returns `coordinates`, `weather`, `hourly_forecast`, `air_quality`, `hourly_air_quality`, `observation_timestamp`, `retrieved_at`, `sources` (with `provider`, `endpoint`, `status`, `observation_time`, `retrieved_at`, `cached`, `resolved_coordinates`, `model_grid_distance_km`, `error_message`), and `data_availability` (explicit per-measurement booleans plus `missing_measurements`).

#### Partial & Upstream Failure Semantics
- If **one** Open-Meteo provider fails, returns `200 OK` with real data from the healthy provider, `null` measurements for the failed provider, `status: "error"` in `sources`, and missing flags in `data_availability`.
- If **both** providers fail, returns `504` (`upstream_timeout`) if both timed out, or `503` (`upstream_unavailable`). No fabricated fallback values are ever returned.

---

### `GET /api/v1/risk/assessment`

Fetches live weather and air quality data (reusing the TTL cache), calculates an explainable heuristic winter commute risk assessment (0–100), and computes an **independent** data confidence assessment.

#### Query Parameters

| Parameter | Type | Constraints | Default | Description |
|---|---|---|---|---|
| `latitude` | `number` | `-90..90` | required | WGS84 latitude in decimal degrees. |
| `longitude` | `number` | `-180..180` | required | WGS84 longitude in decimal degrees. |
| `forecast_hours` | `integer` | `1..72` | `24` | Number of hourly forecast points to retrieve. |
| `hazard_count` | `integer` | `0..500` | `0` | Optional count of active community hazard reports. |
| `max_hazard_severity` | `string` | `low \| moderate \| high \| severe` | `null` | Optional highest severity among active reports. |
| `hazard_reported_at` | `datetime` | ISO-8601 UTC | `null` | Optional timestamp of the newest active report. |

#### Key Guarantees
- Visibility and air quality are scored as **separate hazard domains**.
- Missing visibility is never scored as `0` ("good visibility") and prevents a `high` confidence classification.
- `risk.disclaimer` explicitly states the heuristic score is **not officially certified**.
- `confidence.safety_notice` explicitly states that a high confidence score **never implies that a journey is safe**.

---

### `GET /api/v1/routes/assessment`

Generates an OSRM route between `origin` and `destination`, samples bounded coordinates along the polyline (`max_samples`, `min_spacing_km`), evaluates Open-Meteo weather/air quality forecasts at each checkpoint ETA, and returns a route-level risk summary with coverage and confidence safeguards.

- Never labels a route safe on incomplete data (`overall_risk_category: "insufficient_data"` when coverage or visibility coverage falls below 50%).
- Explicitly states results are modeled environmental estimates, not verified physical road-condition measurements.
- Returns `404` (`route_not_found`) when no drivable route exists, `504` (`routing_timeout`) on OSRM timeout, and `503` (`routing_unavailable`) on routing outages.

### `GET /api/v1/routes/departure-windows`

Reuses cached OSRM route geometry and hourly forecasts across sampled coordinates to compare upcoming departure windows (`start_time`, `window_count`, `interval_hours`).

- Returns `major_risk_changes`, `forecast_coverage`, `visibility_coverage`, `confidence_score`, and `recommendation_supported`.
- Only sets `recommended_window` when coverage (`≥75%`), visibility coverage (`≥75%`), and confidence (`≥55`) thresholds are satisfied; otherwise returns `recommendation_supported: false` with an explicit explanation.

---

### Community Hazard Reporting Endpoints

Backed by `ReportsRepository` (`SQLiteReportsRepository` for local development, `DynamoDBReportsRepository` when `REPORTS_BACKEND=dynamodb`). Accepts no personal information (`extra="forbid"`).

- **`POST /api/v1/reports`** (`201 Created`): Submit a report (`dense_fog`, `poor_visibility`, `road_blockage`, `accident`, `waterlogging`, `other_winter_hazard`). Performs duplicate detection, sets category TTL expiration, and returns `status` (`unverified`, `corroborated`, `duplicate`, `expired`), `reliability_weight`, `authority_verified: false`, and `reliability_notice`.
- **`GET /api/v1/reports/nearby`**: Geographic radius filtering (`latitude`, `longitude`, `radius_km`, `category`, `include_expired`) with pagination (`limit`, `offset`, `total`, `has_more`).
- **`GET /api/v1/reports/summary`**: Counts by category and reliability status, average age, and effective reliability weight.
- **`GET /api/v1/reports/{report_id}`**: Retrieve a single report with live age/expiration/corroboration metadata (`404 report_not_found` if absent).
- **`GET /api/v1/reports`**: Paginated list endpoint (optional geo/category filters).

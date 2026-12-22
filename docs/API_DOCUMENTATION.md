# DHUNDHGUARD API Documentation

Base URL (local): `http://127.0.0.1:8000`
Base prefix: `/api/v1`
Content type: `application/json`

Every response includes `X-Request-ID`. All error responses (`4xx`/`5xx`) use the uniform envelope:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Request validation failed",
    "details": null,
    "request_id": "550e8400-e29b-41d4-a716-446655440000"
  }
}
```

Interactive OpenAPI docs are available locally at `GET /docs` and `GET /openapi.json`.

---

## 1. `GET /api/v1/health`
- **Purpose:** Service liveness and version check (exempt from rate limiting).
- **Parameters:** None.
- **Example Request:** `GET /api/v1/health`
- **Example Response (`200 OK`):**
```json
{
  "status": "ok",
  "service": "DHUNDHGUARD API",
  "version": "0.1.0",
  "environment": "development",
  "timestamp": "2026-12-22T05:15:00.000000Z"
}
```

---

## 2. `GET /api/v1/weather`
- **Purpose:** Live Open-Meteo weather observations, hourly forecasts, and air quality readings with caching and explicit availability flags.
- **Parameters:**
  - `latitude` *(required, number, `-90..90`)*
  - `longitude` *(required, number, `-180..180`)*
  - `forecast_hours` *(optional, integer, `1..72`, default `24`)*
- **Example Request:** `GET /api/v1/weather?latitude=28.6139&longitude=77.2090&forecast_hours=3`
- **Example Response (`200 OK`):**
```json
{
  "coordinates": { "latitude": 28.6139, "longitude": 77.209 },
  "weather": {
    "observation_time": "2026-12-22T05:00:00Z",
    "temperature_c": 18.7,
    "relative_humidity_pct": 62.0,
    "visibility_m": 3260.0,
    "wind_speed_kmh": 5.4,
    "precipitation_mm": 0.0,
    "units": {
      "temperature_c": "°C",
      "relative_humidity_pct": "%",
      "visibility_m": "m",
      "wind_speed_kmh": "km/h",
      "precipitation_mm": "mm"
    }
  },
  "hourly_forecast": [],
  "air_quality": {
    "observation_time": "2026-12-22T05:00:00Z",
    "pm2_5": 200.2,
    "pm10": 215.0,
    "european_aqi": 124.0,
    "us_aqi": 250.0,
    "units": { "pm2_5": "μg/m³", "pm10": "μg/m³", "european_aqi": "EAQI", "us_aqi": "USAQI" }
  },
  "hourly_air_quality": [],
  "observation_timestamp": "2026-12-22T05:00:00Z",
  "retrieved_at": "2026-12-22T05:05:00Z",
  "sources": { "weather": { "status": "ok", "cached": false, "model_grid_distance_km": 4.7 } },
  "data_availability": { "visibility": true, "missing_measurements": [] }
}
```
- **Errors:** `422 validation_error`, `503 upstream_unavailable`, `504 upstream_timeout`.

---

## 3. `GET /api/v1/risk/assessment`
- **Purpose:** Computes deterministic winter risk (0–100) and independent data confidence (0–100), automatically incorporating active nearby community reports when no explicit override is supplied.
- **Parameters:** `latitude` *(required)*, `longitude` *(required)*, `forecast_hours` *(optional, `1..72`)*, `hazard_count` *(optional, `0..500`)*, `max_hazard_severity` *(optional)*, `hazard_reported_at` *(optional, ISO-8601 UTC)*.
- **Example Request:** `GET /api/v1/risk/assessment?latitude=28.6139&longitude=77.2090`
- **Example Response (`200 OK`):**
```json
{
  "coordinates": { "latitude": 28.6139, "longitude": 77.209 },
  "risk": {
    "score": 26.8,
    "category": "moderate",
    "evaluated_factor_coverage": 0.85,
    "explanation": "Composite winter commute risk is 26.8/100 (moderate)...",
    "precautions": ["..."],
    "disclaimer": "This heuristic risk score is for informational decision support only and is not officially certified..."
  },
  "confidence": {
    "score": 92.0,
    "classification": "high",
    "missing_data": ["community_hazard_reports"],
    "reasons_for_reduced_confidence": ["No community hazard reports are currently available..."],
    "safety_notice": "A high confidence score never implies that a journey is safe."
  }
}
```

---

## 4. `GET /api/v1/locations/search`
- **Purpose:** Geocodes place names using OpenStreetMap Nominatim.
- **Parameters:** `q` *(required, 2–120 chars)*, `limit` *(optional, `1..10`, default `6`)*.
- **Example Request:** `GET /api/v1/locations/search?q=New%20Delhi&limit=2`
- **Example Response (`200 OK`):**
```json
{
  "query": "New Delhi",
  "provider": "openstreetmap-nominatim",
  "results": [
    {
      "display_name": "New Delhi, Delhi, India",
      "latitude": 28.6138954,
      "longitude": 77.2090057,
      "place_type": "city",
      "country_code": "in"
    }
  ]
}
```

---

## 5. `GET /api/v1/routes/assessment`
- **Purpose:** Generates an OSRM route, samples bounded checkpoints along the polyline, fetches cached Open-Meteo forecasts at each checkpoint ETA, and returns a coverage-aware summary.
- **Parameters:** `origin_lat`, `origin_lon`, `dest_lat`, `dest_lon` *(all required)*, `departure_time` *(optional ISO-8601 UTC)*, `max_samples` *(optional `2..8`, default `5`)*, `min_spacing_km` *(optional `1..100`, default `15.0`)*.
- **Example Request:** `GET /api/v1/routes/assessment?origin_lat=28.6139&origin_lon=77.2090&dest_lat=30.7333&dest_lon=76.7794&max_samples=4`
- **Example Response (`200 OK`):**
```json
{
  "route": { "provider": "osrm", "status": "ok", "distance_km": 268.35, "duration_minutes": 201.6, "cached": false },
  "sampling_policy": { "max_samples": 4, "min_spacing_km": 15.0, "actual_samples": 4 },
  "summary": {
    "overall_risk_score": 24.5,
    "overall_risk_category": "moderate",
    "is_complete": true,
    "forecast_coverage": 1.0,
    "visibility_coverage": 1.0,
    "average_confidence_score": 92.0,
    "confidence_classification": "high"
  }
}
```
- **Errors:** `404 route_not_found`, `503 routing_unavailable`, `504 routing_timeout`.

---

## 6. `GET /api/v1/routes/departure-windows`
- **Purpose:** Compares multiple route-wide departure windows reusing cached OSRM geometry and hourly forecasts.
- **Parameters:** `origin_lat`, `origin_lon`, `dest_lat`, `dest_lon` *(required)*, `start_time` *(optional ISO-8601 UTC)*, `window_count` *(optional `2..12`, default `8`)*, `interval_hours` *(optional `1..6`, default `2`)*, `max_samples` *(optional `2..8`)*, `min_spacing_km` *(optional `1..100`)*.
- **Example Request:** `GET /api/v1/routes/departure-windows?origin_lat=28.6139&origin_lon=77.2090&dest_lat=30.7333&dest_lon=76.7794&window_count=4&interval_hours=2`
- **Example Response (`200 OK`):**
```json
{
  "route": { "cached": true, "distance_km": 268.35, "duration_minutes": 201.6 },
  "recommendation_supported": true,
  "recommended_window": { "departure_time": "2026-12-22T08:00:00Z", "risk_score": 21.0, "is_recommended": true },
  "recommendation_explanation": "Potentially lower-risk window: ...",
  "windows": []
}
```

---

## 7. `GET /api/v1/planner/departure`
- **Purpose:** Evaluates origin-based hourly forecast slots with an optional OSRM route lookup.
- **Parameters:** `origin_lat`, `origin_lon` *(required)*, `dest_lat`, `dest_lon`, `planned_departure`, `forecast_hours` *(optional `3..48`, default `24`)*.
- **Example Request:** `GET /api/v1/planner/departure?origin_lat=30.7333&origin_lon=76.7794&dest_lat=30.6942&dest_lon=76.8606&forecast_hours=6`
- **Example Response (`200 OK`):** Returns `origin`, `destination`, `route`, `hourly_options`, `recommended_window`, `explanation`, and `retrieved_at`.

---

## 8. `POST /api/v1/reports`
- **Purpose:** Validates and persists an anonymous community hazard report (`extra="forbid"` rejects PII).
- **Body Parameters:** `hazard_type` *(`dense_fog | poor_visibility | road_blockage | accident | waterlogging | other_winter_hazard`)*, `severity` *(`low | moderate | high | severe`)*, `latitude`, `longitude`, `location_label` *(optional)*, `description` *(5–500 chars)*, `reported_at` *(optional ISO-8601 UTC, not >10 min in future)*.
- **Example Request:**
```json
{
  "hazard_type": "dense_fog",
  "severity": "high",
  "latitude": 28.6139,
  "longitude": 77.2090,
  "location_label": "India Gate",
  "description": "Thick winter fog patch."
}
```
- **Example Response (`201 Created`):** Returns `id`, `status` (`unverified | corroborated | duplicate | expired`), `authority_verified: false`, `corroboration_count`, `reliability_weight`, `expires_at`, and `reliability_notice`.

---

## 9. `GET /api/v1/reports`
- **Purpose:** Lists community reports with optional geographic filtering, category filter, and pagination.
- **Parameters:** `latitude`, `longitude`, `radius_km` *(default `50`)*, `category`, `include_expired` *(default `false`)*, `limit` *(`1..200`, default `50`)*, `offset` *(default `0`)*.

---

## 10. `GET /api/v1/reports/nearby`
- **Purpose:** Radius-filtered, paginated community reports for map markers and local intelligence.
- **Parameters:** `latitude`, `longitude` *(required)*, `radius_km` *(default `25`)*, `category`, `include_expired` *(default `false`)*, `limit` *(`1..100`, default `20`)*, `offset` *(default `0`)*.

---

## 11. `GET /api/v1/reports/summary`
- **Purpose:** Returns category counts, status counts (`unverified`, `corroborated`, `duplicate`, `expired`), average age, and effective reliability weight.
- **Parameters:** `latitude`, `longitude`, `radius_km` *(optional, default `25`)*.

---

## 12. `GET /api/v1/reports/{report_id}`
- **Purpose:** Retrieves a single report enriched with live age, expiration, and corroboration status.
- **Parameters:** `report_id` *(path string)*.
- **Errors:** `404 report_not_found`.

# DHUNDHGUARD

**Confidence-Aware Winter Commute Safety Intelligence**

> *See the fog. Understand the risk. Make a better travel decision.*

![Hackathon](https://img.shields.io/badge/WINTERHACKS-2026-0891b2?style=flat-square)
![Event](https://img.shields.io/badge/WeMakeDevs%20%C3%97-AWS%20Builder%20Center-1e293b?style=flat-square)
![Frontend](https://img.shields.io/badge/Frontend-React%20%7C%20TypeScript%20%7C%20Vite-0ea5e9?style=flat-square)
![Backend](https://img.shields.io/badge/Backend-FastAPI%20%7C%20Python%203.12-0284c7?style=flat-square)
![AWS IaC](https://img.shields.io/badge/AWS%20SAM-Ready%20(Not%20Yet%20Deployed)-f59e0b?style=flat-square)

---

## Table of Contents

1. [Hackathon Information](#hackathon-information)
2. [Project Overview](#project-overview)
3. [Problem Statement](#problem-statement)
4. [Our Solution](#our-solution)
5. [Key Features](#key-features)
6. [Innovation: Risk vs. Confidence](#innovation-risk-vs-confidence)
7. [Technology Stack](#technology-stack)
8. [System Architecture](#system-architecture)
9. [Project Structure](#project-structure)
10. [Local Setup](#local-setup)
11. [Environment Variables](#environment-variables)
12. [API Documentation](#api-documentation)
13. [AWS Deployment](#aws-deployment)
14. [Testing](#testing)
15. [Privacy and Security](#privacy-and-security)
16. [Limitations](#limitations)
17. [Team](#team)
18. [Future Scope](#future-scope)
19. [License](#license)
20. [Acknowledgements](#acknowledgements)

---

## Hackathon Information

- **Event:** WINTERHACKS 2026
- **Hosts / Collaboration:** WeMakeDevs × AWS Builder Center
- **Team Name:** Crack head

---

## Project Overview

**DHUNDHGUARD** is a full-stack winter commute decision-support platform that combines live weather observations, air quality readings, route-level environmental sampling, departure-window comparison, optional on-device camera haze analysis (**FogVision**), optional one-shot GPS awareness (**LiveSense**), and reliability-aware community hazard reporting — fused transparently through **SafeRoute Fusion**.

Every module distinguishes between **what is measured**, **what is inferred heuristically**, **what is unverified**, and **what is missing** — never silently treating missing data as safe or substituting fabricated fallback values.

---

## Problem Statement

Winter travelers across fog-prone regions face compounding challenges:

- **Poor winter visibility:** Radiation fog and mist can drop sightlines rapidly across highway stretches.
- **Fog vs. air pollution confusion:** Many consumer weather tools conflate particulate smog (a respiratory hazard) with horizontal fog visibility (a road sightline hazard).
- **Lack of localized hazard information:** Road blockages, waterlogging, accidents, and localized fog pockets often go unreported or become cluttered by stale duplicates.
- **Uncertainty in environmental observations:** Gridded model forecasts can be stale, miss measurements, or fail mid-trip — yet most apps present incomplete inputs as confident answers.
- **Difficulty choosing departure times:** Commuters need to compare route-level conditions across upcoming hours before stepping onto the road.

---

## Our Solution

DHUNDHGUARD separates concerns into modular, verifiable layers:

1. **Real Open-Data Backend (FastAPI):** Fetches live Open-Meteo weather and air quality, OpenStreetMap Nominatim geocoding, and OSRM routing with timeouts, exponential retries, strict Pydantic validation, TTL caching, and rate limiting.
2. **Two Independent Analytical Engines:**
   - **Winter Risk Engine (0–100):** Scores visibility, temperature, precipitation, wind, air quality, and community evidence separately using configurable weights and thresholds.
   - **Data Confidence Engine (0–100):** Scores observation freshness, measurement completeness, resolved model grid proximity, forecast availability, and community report freshness.
3. **Browser-Local Multimodal Evidence:**
   - **FogVision** runs local pixel statistics in `<canvas>` — images never leave the device.
   - **LiveSense** acquires one-shot GPS coordinates with accuracy radius — never tracked continuously or persisted to the database.
4. **SafeRoute Fusion:** Deterministically combines all available sources into separate **Environmental Risk** and **Evidence Confidence** outputs, explicitly flagging conflicts, missing fields, and inconclusive camera frames.
5. **AWS Serverless Ready:** Includes a Mangum Lambda adapter, EventBridge scheduled cleanup Lambda, least-privilege SAM template, and Amplify Hosting config ready for deployment once AWS credentials are configured.

---

## Key Features

| Feature | Status | Functionality & Key Limitations |
|---|---|---|
| **Live Weather Intelligence** | Implemented | Retrieves temperature, humidity, visibility, wind, precipitation, and hourly forecasts from Open-Meteo Weather, plus PM2.5, PM10, European AQI, and US AQI from Open-Meteo Air Quality. Returns explicit `data_availability` flags and never fabricates failed requests. |
| **Winter Risk Assessment** | Implemented | Deterministic 0–100 heuristic score with separate domain cards (`visibility`, `temperature`, `precipitation`, `wind`, `air_quality`, `community_hazards`). Not officially certified; poor AQI never alters the visibility score. |
| **Data Confidence Engine** | Implemented | Independent 0–100 quality score evaluating freshness, completeness (visibility weighted highest), resolved model grid distance, forecasts, and report freshness. Missing visibility caps confidence below `high`. |
| **Smart Departure Planner** | Implemented | Compares upcoming departure windows using cached OSRM geometry and hourly forecasts (`GET /api/v1/routes/departure-windows`). Recommends a window only when forecast coverage ≥ 75%, visibility coverage ≥ 75%, and confidence ≥ 55. |
| **Route Environmental Assessment** | Implemented | Generates OSRM routes, samples bounded checkpoints (`max_samples`, `min_spacing_km`), evaluates weather at each checkpoint ETA, and emphasizes the highest-risk section (`0.6 × max + 0.4 × avg`). Never labels incomplete routes safe. |
| **Community Hazard Reporting** | Implemented | Anonymous submissions (no PII allowed via `extra="forbid"`) across 6 categories (`dense_fog`, `poor_visibility`, `road_blockage`, `accident`, `waterlogging`, `other_winter_hazard`), with TTL expiration, duplicate detection, corroboration counts, pagination, and SQLite/DynamoDB repository abstraction. Unverified reports are never shown as confirmed incidents. |
| **Interactive Map** | Implemented | Leaflet + OpenStreetMap map with click-to-select coordinates, route polylines, color-coded route risk checkpoint markers, GPS accuracy circle, and 6 distinct SVG category markers for hazard reports. |
| **FogVision Camera Analysis** | Implemented *(browser hardware check pending)* | Explicit opt-in `getUserMedia()` camera capture (rear-camera preferred, front/rear switch when supported), immediate track cleanup, local brightness/contrast/edge/blur analysis, inconclusive guards for dark/overexposed/blurry frames. Heuristic only — cannot measure visibility in metres. |
| **LiveSense GPS** | Implemented *(browser hardware check pending)* | Explicit one-shot `getCurrentPosition()`, passive permission status display, accuracy in metres, coarse-GPS warnings, manual coordinate fallback, in-memory only (not saved to DB or `localStorage`). |
| **SafeRoute Fusion** | Implemented | Combines weather, air quality, camera summary, GPS quality, and community reports into separate Environmental Risk and Evidence Confidence outputs with conflict detection and expandable *"Why this result?"* rules breakdown. Rule-based — no black-box AI. |

---

## Innovation: Risk vs. Confidence

Most travel apps collapse everything into one opaque rating. DHUNDHGUARD separates two fundamentally different questions:

- **Environmental Risk ("How hazardous do the available signals look?")**
  - Evaluates road visibility (fog), freezing/precipitation, wind, air quality (separate respiratory hazard), and active independent community hazards.
- **Evidence Confidence ("How much should you trust the current input data?")**
  - Evaluates observation freshness, missing measurements (especially missing visibility), distance to Open-Meteo's resolved model grid cell, forecast coverage, GPS accuracy, camera image suitability, and cross-source agreement or conflict.

| Scenario | DHUNDHGUARD Behavior |
|---|---|
| Missing official visibility | Marked `unavailable` (never `0` / clear); confidence capped below `high`; route cannot be labeled safe. |
| High AQI + clear visibility | Air quality triggers respiratory precautions without mislabeling visibility as dense fog. |
| Blurry/dark/overexposed camera frame | Marked `inconclusive` and excluded as fog evidence. |
| Clear weather vs. hazy camera image | Flags `conflict`, applies confidence penalty, and **never** lets the camera heuristic silently override official weather. |
| Duplicate or expired community reports | Excluded from active risk and corroboration counts. |
| High confidence score | Explicitly warns: *high confidence measures evidence quality, never a guarantee of safe travel.* |

---

## Technology Stack

**Frontend**
- React 18, TypeScript (strict), Vite 6
- Tailwind CSS 3, Framer Motion, Lucide React
- React Router 6, Leaflet (OpenStreetMap tiles)
- Vitest, React Testing Library, jsdom

**Backend**
- Python 3.12, FastAPI, Pydantic v2, `pydantic-settings`
- HTTPX (timeouts + retries), Uvicorn, Mangum (AWS Lambda adapter)
- SQLite (stdlib, local persistent dev) & `boto3` (AWS DynamoDB production adapter)
- Ruff, Pytest, `pytest-asyncio`

**External Integrations**
- Open-Meteo Weather API & Open-Meteo Air Quality API
- OpenStreetMap Nominatim (geocoding)
- OSRM Routing API (driving route geometry, distance, duration)

**AWS Infrastructure (Authored via SAM / Amplify — Not Yet Deployed)**
- AWS Amplify (`amplify.yml`)
- Amazon API Gateway HTTP API v2 (throttling + CORS)
- AWS Lambda (`arm64`, Python 3.12 — API & EventBridge Cleanup functions)
- Amazon DynamoDB (`PAY_PER_REQUEST`, GSI, TTL, SSE)
- Amazon EventBridge (`rate(6 hours)` expired report cleanup schedule)
- Amazon CloudWatch Logs (14-day retention)
- Optional Amazon SNS topic (disabled by default via `EnableSnsAlerts=false`)

---

## System Architecture

```mermaid
flowchart LR
    User["Commuter Browser (Desktop / Mobile)"] --> Frontend["React + Vite + TS Frontend"]

    subgraph ClientLocal["On-Device Browser Modules (No Uploads)"]
        FogVision["FogVision Canvas Analyzer"]
        LiveSense["LiveSense One-Shot GPS"]
        Fusion["SafeRoute Fusion Engine"]
    end

    User --> FogVision
    User --> LiveSense
    FogVision --> Fusion
    LiveSense --> Fusion
    Frontend --> Fusion

    Frontend -->|"HTTPS / JSON (/api/v1)"| APIGW["API Gateway HTTP API (AWS SAM)"]
    APIGW --> Backend["FastAPI Backend (Uvicorn local / Lambda + Mangum)"]

    Backend --> WeatherSvc["WeatherService (TTLCache + Retries)"]
    WeatherSvc --> OMW["Open-Meteo Weather API"]
    WeatherSvc --> OMAQ["Open-Meteo Air Quality API"]

    Backend --> GeoSvc["GeocodingService (TTLCache)"]
    GeoSvc --> OSM["OpenStreetMap Nominatim"]
    GeoSvc --> OSRM["OSRM Routing API"]

    Backend --> Risk["Risk Engine"]
    Backend --> Conf["Confidence Engine"]
    Backend --> RouteSvc["RouteAssessmentService"]
    Backend --> RepSvc["ReportsStore (TTL, Dedup, Corroboration)"]

    RepSvc --> Repo["ReportsRepository Abstraction"]
    Repo --> SQLite["SQLite (Local Dev)"]
    Repo --> DDB["Amazon DynamoDB (AWS Prod)"]

    EB["EventBridge (rate: 6 hours)"] --> Cleanup["Cleanup Lambda"]
    Cleanup --> DDB
```

---

## Project Structure

```text
Dhundguard/
├── amplify.yml                     # AWS Amplify Hosting build spec (appRoot: frontend)
├── .env.example                    # Root reference environment variables
├── .gitignore                      # Git ignore rules (secrets, venv, node_modules, DBs)
├── README.md
├── backend/
│   ├── .env.example
│   ├── pyproject.toml              # Project metadata, ruff, pytest, aws/dev extras
│   ├── requirements.txt            # Local runtime dependencies
│   ├── requirements-lambda.txt     # Lambda runtime dependencies (includes mangum, boto3)
│   ├── app/
│   │   ├── main.py                 # FastAPI app factory, CORS, middleware, error handlers
│   │   ├── lambda_handler.py       # Mangum ASGI adapter for AWS Lambda
│   │   ├── lambda_cleanup.py       # EventBridge expired-report cleanup Lambda
│   │   ├── api/
│   │   │   ├── dependencies.py     # Singleton DI providers (weather, geocoding, reports, routes)
│   │   │   └── v1/
│   │   │       ├── router.py
│   │   │       └── endpoints/      # health, weather, risk, locations, routes, planner, reports
│   │   ├── core/                   # config, logging, exceptions, middleware, cache, geo
│   │   ├── repositories/           # ReportsRepository ABC (SQLite & DynamoDB)
│   │   ├── schemas/                # Pydantic v2 request/response contracts
│   │   └── services/               # open_meteo_client, weather, risk, confidence, geocoding, route, reports
│   └── tests/                      # 46 automated pytest tests
├── frontend/
│   ├── .env.example
│   ├── package.json
│   ├── vite.config.ts              # Code splitting manualChunks configuration
│   ├── vitest.config.ts
│   ├── tailwind.config.js
│   └── src/
│       ├── App.tsx                 # Lazy-loaded React Router routes
│       ├── config/env.ts
│       ├── context/DhundhguardContext.tsx
│       ├── services/               # apiClient, healthService, dhundhguardService
│       ├── types/api.ts
│       ├── utils/                  # logger, formatters, fogVisionAnalysis, safeRouteFusion
│       ├── components/             # AppLayout, ErrorBoundary, OnboardingBanner, LocationSelector,
│       │                           # LiveSensePanel, FogVisionPanel, LeafletMap, DepartureComparisonChart
│       ├── pages/                  # Landing, Dashboard, SafeRouteFusion, RiskDetails,
│       │                           # DeparturePlanner, Reports, Map, SystemStatus, NotFound
│       └── test/                   # 33 automated Vitest tests (10 files)
├── infrastructure/
│   ├── template.yaml               # AWS SAM template (HTTP API, Lambda, DynamoDB, EventBridge)
│   ├── deploy.sh                   # Pre-flight + validate + build + deploy helper script
│   └── README.md
└── docs/
    ├── ARCHITECTURE.md
    ├── API_CONTRACT.md
    ├── API_DOCUMENTATION.md
    ├── DEPLOYMENT.md
    ├── DEVELOPMENT.md
    ├── PRIVACY.md
    ├── TESTING.md
    ├── RELEASE_CHECKLIST.md
    └── DEMO_SCRIPT.md
```

---

## Local Setup

### Prerequisites
- **Python:** 3.11+ (tested with Python 3.12 via `uv`)
- **Node.js:** 20+ and **npm** 10+ (tested with Node v20.18.0)

### 1. Clone the Repository
```bash
git clone https://github.com/<your-username>/dhundhguard-winterhacks-2026.git
cd dhundhguard-winterhacks-2026
```

### 2. Configure Environment Variables
```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

### 3. Install & Start Backend
```bash
cd backend
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -e ".[dev]"
.venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```
- Health endpoint: `http://127.0.0.1:8000/api/v1/health`
- Interactive OpenAPI docs: `http://127.0.0.1:8000/docs`

### 4. Install & Start Frontend (in a second terminal)
```bash
cd frontend
npm install
npm run dev
```
- Local UI: `http://127.0.0.1:5173/`

> **Note:** On machines where `uv` or `node` are installed under `~/.local`, add them to `PATH` first:
> `export PATH="$HOME/.local/bin:$HOME/.local/node-v20.18.0-darwin-arm64/bin:$PATH"`

---

## Environment Variables

### Backend (`backend/.env`)

| Variable | Default | Description |
|---|---|---|
| `APP_NAME` | `"DHUNDHGUARD API"` | Service display name returned by `/health`. |
| `APP_VERSION` | `0.1.0` | API version string. |
| `APP_ENV` | `development` | `development`, `staging`, `production`, or `test`. |
| `DEBUG` | `false` | FastAPI debug toggle. |
| `HOST` / `PORT` | `127.0.0.1` / `8000` | Local Uvicorn binding. |
| `LOG_LEVEL` / `LOG_FORMAT` | `INFO` / `console` | Log verbosity and format (`console` or `json`). |
| `CORS_ORIGINS` | `http://127.0.0.1:5173,http://localhost:5173` | Comma-separated allowed browser origins. |
| `OPEN_METEO_WEATHER_BASE_URL` | `https://api.open-meteo.com/v1` | Weather API base URL (no key required). |
| `OPEN_METEO_AIR_QUALITY_BASE_URL` | `https://air-quality-api.open-meteo.com/v1` | Air quality API base URL (no key required). |
| `OSRM_BASE_URL` | `https://router.project-osrm.org` | OSRM routing server base URL. |
| `NOMINATIM_BASE_URL` | `https://nominatim.openstreetmap.org` | Nominatim geocoding base URL. |
| `HTTP_TIMEOUT_SECONDS` | `10.0` | Upstream HTTP request timeout. |
| `HTTP_MAX_RETRIES` | `2` | Retries on transient timeouts/network/`429`/`5xx`. |
| `HTTP_RETRY_BACKOFF_SECONDS` | `0.25` | Exponential backoff base delay. |
| `WEATHER_CACHE_TTL_SECONDS` | `300` | In-memory weather/AQ cache TTL. |
| `WEATHER_CACHE_MAX_ENTRIES` | `256` | Max entries per weather/AQ cache. |
| `DEFAULT_FORECAST_HOURS` | `24` | Default hourly forecast horizon. |
| `AWS_REGION` | `ap-south-1` | AWS region for DynamoDB. |
| `DYNAMODB_TABLE_PREFIX` | `dhundhguard-dev` | Table prefix (`<prefix>-hazard-reports`). |
| `REPORTS_BACKEND` | `sqlite` | `sqlite` (local) or `dynamodb` (AWS). |
| `REPORTS_DB_PATH` | `./data/dhundhguard_reports.db` | Local SQLite database file path. |
| `REPORTS_RADIUS_KM` | `25.0` | Default radius for risk integration. |
| `REPORTS_MAX_AGE_HOURS` | `12.0` | Max report age considered by risk engine. |
| `RATE_LIMIT_PER_MINUTE` | `120` | Per-client IP limit (`0` disables). |

### Frontend (`frontend/.env`)

| Variable | Default | Description |
|---|---|---|
| `VITE_APP_NAME` | `DHUNDHGUARD` | UI brand title. |
| `VITE_API_BASE_URL` | `http://127.0.0.1:8000` | Backend base URL (no trailing slash). |
| `VITE_API_TIMEOUT_MS` | `8000` | Client request timeout. |
| `VITE_LOG_LEVEL` | `info` | Client console logger threshold. |

*Never place AWS credentials or private keys in `frontend/.env`.*

---

## API Documentation

Complete endpoint reference with sample requests and responses is in [docs/API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md).

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/health` | Service status, version, environment, UTC timestamp |
| `GET` | `/api/v1/weather` | Live Open-Meteo weather, visibility, hourly forecasts & air quality |
| `GET` | `/api/v1/risk/assessment` | Winter risk score + independent data confidence |
| `GET` | `/api/v1/locations/search` | OpenStreetMap Nominatim place search |
| `GET` | `/api/v1/routes/assessment` | Sampled OSRM route environmental risk & coverage summary |
| `GET` | `/api/v1/routes/departure-windows` | Multi-window departure comparison with coverage safeguards |
| `GET` | `/api/v1/planner/departure` | Hourly departure ranking + optional OSRM route |
| `POST` | `/api/v1/reports` | Submit validated, no-PII community hazard report |
| `GET` | `/api/v1/reports` | Paginated hazard report list |
| `GET` | `/api/v1/reports/nearby` | Radius-filtered, paginated hazard reports |
| `GET` | `/api/v1/reports/summary` | Category & reliability status counts |
| `GET` | `/api/v1/reports/{report_id}` | Single report with live age, expiration, & corroboration |

---

## AWS Deployment

Deployment artifacts are ready in [infrastructure/template.yaml](infrastructure/template.yaml), [infrastructure/deploy.sh](infrastructure/deploy.sh), and [amplify.yml](amplify.yml). Full step-by-step instructions, post-deploy verification, and teardown steps live in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

> **Note:** AWS infrastructure has **not yet been deployed** in this workspace because `aws` CLI, `sam` CLI, `docker`, and AWS credentials are not configured here.

---

## Testing

See [docs/TESTING.md](docs/TESTING.md) for the complete test matrix and commands.

```bash
# Backend lint + tests (46 tests)
cd backend && .venv/bin/ruff check app tests && .venv/bin/pytest -v

# Frontend typecheck + tests (33 tests) + production build
cd frontend && npm run typecheck && npm test && npm run build
```

---

## Privacy and Security

Full details live in [docs/PRIVACY.md](docs/PRIVACY.md). Key guarantees implemented in code:

- **Camera (FogVision):** Requested only on button click; tracks stopped on capture/close/unmount; processed strictly locally via HTML `<canvas>`; never uploaded or saved.
- **Location (LiveSense):** One-shot `getCurrentPosition()` only on button click (no `watchPosition`); never persisted to `localStorage` or the database.
- **Community Reports:** Strict `extra="forbid"` schema rejects unknown/PII fields (names, emails, phones).
- **API & Infrastructure Security:** Restrictive CORS, unified error envelopes (no raw stack traces leaked), per-client rate limiting (`429`), API Gateway throttling (`10 req/s`, burst `20`), and least-privilege IAM scoped to `HazardReportsTable`.

---

## Limitations

1. **Environmental estimates, not certified safety ratings:** Risk scores are transparent heuristic indexes and must not replace official meteorological or traffic advisories.
2. **Weather model grid data:** Open-Meteo supplies numerical weather model grid cells, not physical roadside weather stations.
3. **Camera haze heuristic:** FogVision cannot scientifically validate fog or measure visibility in metres; glare, night lighting, rain droplets, and dirty windshields can distort results.
4. **GPS accuracy variance:** Browser geolocation accuracy varies widely indoors or over IP/Wi-Fi fallback; coarse fixes are flagged explicitly.
5. **Unverified community reports:** Crowd submissions are unverified and may contain errors; duplicates/expired entries are filtered, not fact-checked by authorities.
6. **Public API rate limits:** Open-Meteo, Nominatim, and the public OSRM server enforce fair-use policies; production scale should use dedicated endpoints.
7. **Deployment & hardware checks pending:** AWS deployment and physical browser webcam/GPS checks remain pending outside this headless environment.
8. **Dependency audit note:** `npm audit --omit=dev` flags 2 advisories (`1 moderate, 1 high`) in `react-router` / `react-router-dom` `6.x` (resolved in breaking `7.18.8+`). Low exposure in this client-side-only SPA (no SSR hydration or external redirects), deferred to avoid regressions during hackathon submission.

---

## Team

- **Team Name:** Crack head

---

## Future Scope

- Dedicated computer vision / calibrated fog estimation models with opt-in anonymized field evaluation.
- Integration with physical regional weather stations and highway visibility sensors.
- Richer multi-user trust weighting and moderation tools for community corroboration.
- Regional language localization for commuters across fog-prone corridors.
- Alternative multi-route comparison and live detour suggestions.

---

## License

No `LICENSE` file is currently present in this repository. Add a chosen open-source license file before public redistribution if desired.

---

## Acknowledgements

- **WeMakeDevs** & **AWS Builder Center** for hosting **WINTERHACKS 2026**.
- Open-data services powering live intelligence: **Open-Meteo**, **OpenStreetMap / Nominatim**, and **OSRM**.

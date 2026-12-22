# DHUNDHGUARD Architecture

## Overview

DHUNDHGUARD combines live open-data environmental APIs, two independent deterministic analytical engines, browser-local camera/GPS intelligence, and reliability-aware community reporting behind a serverless-ready AWS architecture.

## Runtime Architecture

```mermaid
flowchart LR
    User["Commuter Browser"] --> React["React 18 + Vite + TS (Code Split)"]

    subgraph BrowserLocal["Client-Only Modules (Zero Uploads)"]
        FogVision["FogVision (Canvas Pixel Analysis)"]
        LiveSense["LiveSense (One-Shot GPS)"]
        Fusion["SafeRoute Fusion (Rule Engine)"]
    end

    User --> FogVision
    User --> LiveSense
    FogVision --> Fusion
    LiveSense --> Fusion
    React --> Fusion

    React -->|"REST / JSON (/api/v1)"| API["FastAPI (Uvicorn / AWS Lambda + Mangum)"]
    API --> WeatherSvc["WeatherService (TTLCache + Retries)"]
    WeatherSvc --> OMW["Open-Meteo Weather"]
    WeatherSvc --> OMAQ["Open-Meteo Air Quality"]
    API --> GeoSvc["GeocodingService (TTLCache)"]
    GeoSvc --> OSM["OpenStreetMap Nominatim"]
    GeoSvc --> OSRM["OSRM Routing"]
    API --> Engines["Risk + Confidence + Route Services"]
    API --> RepSvc["ReportsStore (TTL, Dedup, Corroboration)"]
    RepSvc --> Repo["ReportsRepository ABC"]
    Repo --> SQLite["SQLite (Local Dev)"]
    Repo --> DDB["Amazon DynamoDB (AWS Prod)"]
```

## Implemented Layers

### Frontend (`frontend/`)
- **Routing & Code Splitting:** React Router 6 with `React.lazy()` + `<Suspense>` across `/`, `/dashboard`, `/fusion`, `/risk`, `/planner`, `/reports`, `/map`, and `/status`. Vendor chunks split into `vendor-react`, `vendor-leaflet`, and `vendor-motion`.
- **State Management:** `DhundhguardContext` stores selected location, live weather/risk/confidence, nearby reports, route assessments, and in-memory-only `fogVisionResult` / GPS fixes (never written to `localStorage`).
- **API Layer:** `apiClient.ts` handles timeouts, `AbortSignal`, latency tracking, `X-Request-ID`, and structured `ApiError` envelope parsing.
- **On-Device Modules:**
  - `fogVisionAnalysis.ts` + `FogVisionPanel.tsx`: brightness, 16×16 local contrast, Sobel edges, Laplacian sharpness, inconclusive guards (dark/overexposed/blurry), max 256 px analysis canvas.
  - `LiveSensePanel.tsx`: one-shot `getCurrentPosition()`, accuracy radius & warnings, passive permission check, manual fallback.
  - `safeRouteFusion.ts` + `SafeRouteFusionPage.tsx`: rule-based 5-source fusion outputting separate Environmental Risk and Evidence Confidence plus conflict detection.

### Backend (`backend/`)
- **Core Middleware:** `CORSMiddleware`, `RequestContextMiddleware` (`X-Request-ID` + structured request logging), and `RateLimitMiddleware` (sliding-window per-IP `429`, bypassing `/api/v1/health`).
- **Error Handling:** Global handlers return uniform `{ error: { code, message, details, request_id } }` envelopes (using `jsonable_encoder` for Pydantic validation errors).
- **Persistence Abstraction:** `ReportsRepository` ABC implemented by `SQLiteReportsRepository` (local dev with restart persistence + schema migration) and `DynamoDBReportsRepository` (lazy `boto3` import, TTL `expires_at_epoch`).
- **AWS Entrypoints:** `app/lambda_handler.py` (`Mangum(app, lifespan="off")`) and `app/lambda_cleanup.py` (EventBridge scheduled expired-report purge).

### Infrastructure (`infrastructure/`)
- `infrastructure/template.yaml`: AWS SAM template defining HTTP API Gateway v2, Graviton Python 3.12 Lambdas, DynamoDB on-demand table + GSI + TTL + SSE, EventBridge schedule (`rate(6 hours)`), CloudWatch Log Groups (14-day retention), and optional SNS topic (disabled by default).
- `amplify.yml`: AWS Amplify Hosting build spec targeting `frontend/` → `dist`.

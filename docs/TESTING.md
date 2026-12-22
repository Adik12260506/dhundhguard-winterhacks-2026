# DHUNDHGUARD Testing Guide

## Commands

### Backend (Python + Pytest + Ruff)
```bash
cd backend
.venv/bin/ruff check app tests
.venv/bin/pytest -v
```

### Frontend (TypeScript + Vitest + Vite)
```bash
cd frontend
npm run typecheck    # runs tsc -b --noEmit across all referenced tsconfigs
npm test             # runs Vitest suite once
npm run build        # produces code-split production bundle in dist/
```

## Automated Test Suites

### Backend (`backend/tests/` — 46 tests)
| File | Coverage |
|---|---|
| `test_health.py` | `GET /api/v1/health`, `X-Request-ID`, CORS allow/reject |
| `test_error_handling.py` | Uniform JSON error envelopes (`404`, `AppError`) |
| `test_security_rate_limit.py` | Sliding-window rate limiter (`429`, `Retry-After`, health bypass) |
| `test_weather_service.py` | Open-Meteo normal/fog/missing visibility, retries, timeouts, partial failures, caching |
| `test_risk_engine.py` | Normal, dense fog, missing visibility, separate AQI vs. visibility, community weighting |
| `test_confidence_engine.py` | Fresh complete, missing visibility cap, stale observations, low-confidence data |
| `test_weather_risk_endpoints.py` | `/weather`, `/risk/assessment`, `422` invalid coords, `504` timeout |
| `test_locations_reports_planner.py` | Nominatim search, report creation/list, OSRM departure planner |
| `test_routes_assessment.py` | Route sampling bounds, OSRM cache reuse, missing visibility safeguards, `404`/`504` |
| `test_community_reports.py` | PII rejection, invalid coords/future timestamps, dedup, corroboration, expiry, pagination, `503` DB error, restart persistence, DynamoDB contract |
| `test_lambda_deployment.py` | Mangum API Gateway v2 invocation (health + DynamoDB reports), EventBridge expired cleanup, SAM & Amplify YAML validity |

### Frontend (`frontend/src/test/` — 33 tests across 10 files)
| File | Coverage |
|---|---|
| `apiClient.test.ts` | Success metadata, FastAPI error envelope parsing, network errors |
| `SystemStatusPage.test.tsx` | Connected health details, error state, retry |
| `UserJourney.test.tsx` | Landing → Dashboard empty state → Search → Live metrics → Risk Details → Error/Retry |
| `DeparturePlannerPage.test.tsx` | Route workflow, chart, recommendation, inadequate-coverage warning |
| `ReportsPage.test.tsx` | Report submission, unconfirmed caveat, map category marker props |
| `fogVisionAnalysis.test.ts` | Dimensions/size validation, low-haze, veiled haze, dark/overexposed/blurry inconclusive guards |
| `FogVisionPanel.test.tsx` | Explicit opt-in, capture stops tracks, local analysis, retake, denied/unavailable/error, cleanup on close/unmount |
| `LiveSense.test.tsx` | Explicit one-shot options, exact coord forwarding, no `localStorage` persistence, coarse accuracy warning, errors + manual fallback |
| `safeRouteFusion.test.ts` | Conflicts, missing visibility, blurry exclusion, stale/expired/coarse degradation, API failure fallback, agreement |
| `SafeRouteFusionPage.test.tsx` | Dashboard cards, 5 sources, never-safe notice, expandable *"Why this result?"* |

## Mock vs. Live Testing Boundary
- **Automated unit/component tests** mock external HTTP (`httpx.MockTransport`), `getUserMedia`, `navigator.geolocation`, and Leaflet SVG rendering strictly inside test files.
- **Live integration smoke checks** have been executed locally against real Open-Meteo, OpenStreetMap Nominatim, OSRM, and real Uvicorn restarts on SQLite.
- **Not automated in this headless environment:** Live AWS deployment verification (awaiting AWS CLI/SAM credentials) and physical browser webcam/GPS permission prompts.

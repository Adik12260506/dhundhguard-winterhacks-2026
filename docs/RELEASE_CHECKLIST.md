# DHUNDHGUARD — Release Audit Checklist

## Code & Integration
- [x] Every frontend API call maps to a live FastAPI `/api/v1/*` route (11/11 matched).
- [x] Every React Router `<Link>`/`<NavLink>` maps to a registered route (`/`, `/dashboard`, `/fusion`, `/risk`, `/planner`, `/reports`, `/map`, `/status`).
- [x] Backend `ruff check app tests` passes cleanly.
- [x] Backend `pytest` suite passes (46 tests).
- [x] Frontend `npm run typecheck` (`tsc -b --noEmit`) passes cleanly.
- [x] Frontend `vitest run` suite passes (33 tests across 10 files).
- [x] Frontend production build (`npm run build`) completes with code splitting (`index` chunk ~32 kB, zero >500 kB warnings).

## Environment & Git Hygiene
- [x] `.gitignore` excludes `node_modules/`, `.venv/`, `.env` / `.env.*`, `!.env.example`, `__pycache__/`, `*.py[cod]`, `.pytest_cache/`, `.ruff_cache/`, `backend/data/`, `*.db`, `frontend/dist/`, `*.tsbuildinfo`, `.aws-sam/`.
- [x] `.env.example` files exist at root, `backend/.env.example`, and `frontend/.env.example`.
- [x] Zero `.env`, `.pem`, `.key`, or `.db` files exist inside the repository tree.
- [x] Git repository initialized and pushed to `https://github.com/Adik12260506/dhundhguard-winterhacks-2026` (`main`, commit `b491381`).
- [x] Lambda packaging configured in `infrastructure/template.yaml` (`Metadata: BuildMethod: makefile`) and `backend/Makefile` to install directly from `backend/requirements-lambda.txt` (`fastapi`, `pydantic`, `pydantic-settings`, `httpx`, `mangum`, `boto3`) without altering `backend/requirements.txt`.
- [ ] **Action required (blocked in this environment):** Run `sam validate` and `sam build --use-container` on a machine with AWS SAM CLI and Docker (Linux `arm64` Python 3.12 wheels).

## Security & Privacy
- [x] Automated secret scan found zero hardcoded AWS keys, private keys, or API tokens.
- [x] Frontend uses only public `VITE_*` configuration variables — zero credentials.
- [x] No `dangerouslySetInnerHTML`, `innerHTML=`, `eval()`, or `new Function()` in frontend source.
- [x] Community report schema rejects unknown/PII fields (`extra="forbid"`).
- [x] Camera (`FogVision`) activates only on explicit button click, stops all tracks on capture/close/unmount, and never uploads images.
- [x] GPS (`LiveSense`) uses one-shot `getCurrentPosition()` only on explicit click (no `watchPosition`), displays accuracy, warns when coarse, provides manual fallback, and never persists GPS fixes to `localStorage` or the database.
- [x] FastAPI enforces per-client IP rate limiting (`429` JSON envelope + `Retry-After`).
- [ ] **Action required before production:** Override `AllowedCorsOrigins` in AWS SAM with your exact production Amplify HTTPS domain (remove `http://127.0.0.1:5173`).
- [ ] **Note:** `npm audit --omit=dev` flags 2 advisories (`1 moderate, 1 high`) in `react-router`/`react-router-dom` `6.x` (patched in breaking v7.18.8+). Plan a dedicated v7 upgrade after hackathon freeze.
- [ ] **Credential rotation policy:** If any secret or credential is *ever* committed to Git history, deleting the file in a later commit is **not** sufficient — immediately rotate/revoke the credential at the provider and scrub Git history if needed.

## Pre-Release Manual Checks
- [ ] Verify real browser webcam flow on desktop and mobile HTTPS (`Open FogVision` → `Capture` → `Analyse` → `Retake` → `Close`, verify camera indicator turns off).
- [ ] Verify real browser GPS prompt (`Use My Location` → accuracy circle on `/map` → deny permission → manual coordinate fallback).
- [ ] Visual check across mobile (~375 px) and desktop (~1280 px) viewports, including navigation menu, Leaflet map tiles, and departure chart.
- [ ] Deploy AWS SAM stack & Amplify app (not yet deployed; requires AWS CLI, SAM CLI, Docker, and AWS credentials) and run post-deployment `curl` checks (see [DEPLOYMENT.md](DEPLOYMENT.md)).

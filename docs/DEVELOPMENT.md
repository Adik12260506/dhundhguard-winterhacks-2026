# DHUNDHGUARD Development Guide

## Prerequisites

- **Python:** 3.11+ (tested with Python 3.12 via `uv`)
- **Node.js:** 20+ and `npm` 10+ (tested with Node v20.18.0 and npm 10.8.2)
- **Git**

If `uv` or `node` live under `~/.local` and are not in your default shell `PATH`:

```bash
export PATH="$HOME/.local/bin:$HOME/.local/node-v20.18.0-darwin-arm64/bin:$PATH"
```

## Environment Setup

Copy the example environment files before starting local servers:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Never commit `.env` files or real credentials. Only non-sensitive public values belong in `frontend/.env` with the `VITE_` prefix.

## Backend Workflow

```bash
cd backend
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -e ".[dev]"

# Run dev server
.venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Run tests
.venv/bin/pytest -v

# Lint
.venv/bin/ruff check app tests
```

## Frontend Workflow

```bash
cd frontend
npm install

# Run dev server
npm run dev

# Typecheck
npm run typecheck

# Run tests
npm test

# Production build
npm run build
```

## Troubleshooting

- **CORS errors in the browser:** Ensure the frontend origin (default `http://127.0.0.1:5173` or `http://localhost:5173`) is listed in `CORS_ORIGINS` inside `backend/.env`.
- **Frontend shows "Backend Unreachable":** Confirm the FastAPI server is listening on `VITE_API_BASE_URL` (default `http://127.0.0.1:8000`) and check `GET /api/v1/health` directly with `curl`.
- **Port already in use:** Change `PORT` in `backend/.env` and update `VITE_API_BASE_URL` in `frontend/.env` to match.

"""Top-level router aggregating API v1 endpoints."""

from fastapi import APIRouter

from app.api.v1.endpoints import health, locations, planner, reports, risk, routes, weather

api_v1_router = APIRouter()
api_v1_router.include_router(health.router)
api_v1_router.include_router(weather.router)
api_v1_router.include_router(risk.router)
api_v1_router.include_router(locations.router)
api_v1_router.include_router(reports.router)
api_v1_router.include_router(planner.router)
api_v1_router.include_router(routes.router)

"""FastAPI application entrypoint and factory."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_v1_router
from app.core.config import Settings, get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging
from app.core.middleware import RateLimitMiddleware, RequestContextMiddleware

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build and configure the FastAPI application instance."""
    resolved_settings = settings or get_settings()
    configure_logging(
        log_level=resolved_settings.log_level,
        log_format=resolved_settings.log_format,
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        logger.info(
            "Starting %s v%s (env=%s)",
            resolved_settings.app_name,
            resolved_settings.app_version,
            resolved_settings.app_env,
        )
        yield
        logger.info("Shutting down %s", resolved_settings.app_name)

    app = FastAPI(
        title=resolved_settings.app_name,
        version=resolved_settings.app_version,
        description="Confidence-Aware Winter Commute Safety Intelligence API.",
        debug=resolved_settings.debug,
        lifespan=lifespan,
    )

    if resolved_settings.rate_limit_per_minute > 0:
        app.add_middleware(
            RateLimitMiddleware,
            max_requests_per_minute=resolved_settings.rate_limit_per_minute,
        )
    app.add_middleware(RequestContextMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origin_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-Request-ID"],
        expose_headers=["X-Request-ID"],
    )

    register_exception_handlers(app)
    app.include_router(api_v1_router, prefix=resolved_settings.api_v1_prefix)

    return app


app = create_app()

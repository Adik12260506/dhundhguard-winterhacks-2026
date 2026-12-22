"""HTTP middleware for request ID propagation, logging, and rate limiting."""

import logging
import time
import uuid
from collections import defaultdict, deque
from collections.abc import Awaitable, Callable

from fastapi import Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.logging import request_id_ctx
from app.schemas.common import ErrorDetail, ErrorResponse

logger = logging.getLogger("app.http")

REQUEST_ID_HEADER = "X-Request-ID"


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Sliding-window per-client IP rate limiter returning unified 429 JSON responses."""

    def __init__(self, app, *, max_requests_per_minute: int = 120) -> None:  # type: ignore[no-untyped-def]
        super().__init__(app)
        self._limit = max_requests_per_minute
        self._window_seconds = 60.0
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if (
            self._limit <= 0
            or request.method == "OPTIONS"
            or request.url.path.endswith("/health")
        ):
            return await call_next(request)

        forwarded = request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        client_id = forwarded or (request.client.host if request.client else "unknown")
        now = time.monotonic()
        bucket = self._hits[client_id]

        cutoff = now - self._window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

        if len(bucket) >= self._limit:
            retry_after = max(1, int(self._window_seconds - (now - bucket[0])))
            request_id = request_id_ctx.get()
            body = ErrorResponse(
                error=ErrorDetail(
                    code="rate_limit_exceeded",
                    message="Too many requests. Please wait before retrying.",
                    details={"retry_after_seconds": retry_after},
                    request_id=request_id,
                )
            )
            return JSONResponse(
                status_code=429,
                content=body.model_dump(),
                headers={"Retry-After": str(retry_after)},
            )

        bucket.append(now)
        return await call_next(request)


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Assign a request ID and log request duration and status."""

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        incoming_id = request.headers.get(REQUEST_ID_HEADER, "").strip()
        request_id = incoming_id or str(uuid.uuid4())
        token = request_id_ctx.set(request_id)
        start = time.perf_counter()

        try:
            response = await call_next(request)
        except Exception:
            duration_ms = round((time.perf_counter() - start) * 1000, 2)
            logger.error(
                "%s %s -> unhandled exception (%.2f ms)",
                request.method,
                request.url.path,
                duration_ms,
                extra={
                    "method": request.method,
                    "path": request.url.path,
                    "status_code": 500,
                    "duration_ms": duration_ms,
                },
            )
            request_id_ctx.reset(token)
            raise

        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        response.headers[REQUEST_ID_HEADER] = request_id
        logger.info(
            "%s %s -> %d (%.2f ms)",
            request.method,
            request.url.path,
            response.status_code,
            duration_ms,
            extra={
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        request_id_ctx.reset(token)
        return response

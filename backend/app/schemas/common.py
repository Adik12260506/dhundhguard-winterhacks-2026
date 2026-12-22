"""Shared API response schemas."""

from typing import Any

from pydantic import BaseModel, Field


class ErrorDetail(BaseModel):
    """Structured error payload returned by global exception handlers."""

    code: str = Field(..., description="Machine-readable error identifier.")
    message: str = Field(..., description="Human-readable summary of the error.")
    details: Any = Field(
        default=None,
        description="Optional structured validation or debug context.",
    )
    request_id: str | None = Field(
        default=None,
        description="Correlation ID matching the X-Request-ID response header.",
    )


class ErrorResponse(BaseModel):
    """Uniform top-level error envelope."""

    error: ErrorDetail

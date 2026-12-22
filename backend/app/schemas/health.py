"""Schemas for the service health endpoint."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    """Health check response payload."""

    status: Literal["ok"] = Field(default="ok", description="Current service health state.")
    service: str = Field(..., description="Service identifier.")
    version: str = Field(..., description="Semantic version of the running API.")
    environment: str = Field(..., description="Active deployment environment name.")
    timestamp: datetime = Field(..., description="Current UTC timestamp in ISO-8601 format.")

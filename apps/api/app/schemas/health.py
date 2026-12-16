"""Health and readiness responses."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

CheckStatus = Literal["ok", "warn", "fail", "not_initialized"]
CheckName = Literal["database", "extensions", "migrations", "vault", "configuration", "worker"]


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: Literal["promptos-api"]
    version: str
    environment: Literal["development", "test", "production"]


class ReadinessCheck(BaseModel):
    name: CheckName
    status: CheckStatus
    required: bool = Field(description="A failing required check makes the service not ready")
    detail: str
    duration_ms: float


class ReadinessReport(BaseModel):
    status: Literal["ready", "not_ready"]
    version: str
    checked_at: datetime
    checks: list[ReadinessCheck]

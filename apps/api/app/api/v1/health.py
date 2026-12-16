"""Liveness and readiness endpoints (public, unauthenticated)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Response

from app.api.deps import HealthServiceDep, SettingsDep
from app.schemas.health import HealthResponse, ReadinessReport
from app.services.health_service import liveness

router = APIRouter(prefix="/health", tags=["health"])

_READINESS_RESPONSES: dict[int | str, dict[str, Any]] = {
    503: {"model": ReadinessReport, "description": "One or more required checks failed."},
}


@router.get("", name="get_health", summary="Liveness", response_model=HealthResponse)
async def get_health(settings: SettingsDep) -> HealthResponse:
    """The API process is up. Does not touch the database."""
    return liveness(settings)


@router.get(
    "/ready",
    name="get_readiness",
    summary="Readiness",
    response_model=ReadinessReport,
    responses=_READINESS_RESPONSES,
)
async def get_readiness(service: HealthServiceDep, response: Response) -> ReadinessReport:
    """Database connectivity, required extensions, migrations, vault directory and
    configuration. Returns 503 with the same report when a required check fails."""
    report = await service.readiness()
    if report.status != "ready":
        response.status_code = 503
    return report

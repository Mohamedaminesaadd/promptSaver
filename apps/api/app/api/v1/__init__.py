"""Version 1 of the public API, mounted under /api/v1."""

from fastapi import APIRouter

from app.api.v1 import health

API_V1_PREFIX = "/api/v1"

router = APIRouter(prefix=API_V1_PREFIX)
router.include_router(health.router)

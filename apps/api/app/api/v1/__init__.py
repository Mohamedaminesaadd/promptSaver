"""Version 1 of the public API, mounted under /api/v1."""

from fastapi import APIRouter

from app.api.v1 import (
    admin,
    attachments,
    auth,
    health,
    notes,
    prompts,
    search,
    settings,
    trash,
    vault,
    workspace,
)

API_V1_PREFIX = "/api/v1"

router = APIRouter(prefix=API_V1_PREFIX)
router.include_router(health.router)
router.include_router(auth.router)
router.include_router(vault.router)
router.include_router(notes.router)
router.include_router(trash.router)
router.include_router(attachments.router)
router.include_router(search.router)
router.include_router(prompts.router)
router.include_router(workspace.router)
router.include_router(settings.router)
router.include_router(admin.router)

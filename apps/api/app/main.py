"""FastAPI application factory.

Run with:  uvicorn app.main:create_app --factory
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import structlog
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from fastapi.routing import APIRoute

from app import __version__
from app.api import v1
from app.api.deps import Services
from app.api.errors import PROBLEM_MEDIA_TYPE, register_exception_handlers
from app.api.middleware import REQUEST_ID_HEADER, BodyLimitMiddleware, RequestContextMiddleware
from app.core.config import Settings, get_settings
from app.core.db import Database
from app.core.logging import configure_logging
from app.schemas.problem import ProblemDetails

log = structlog.get_logger("promptos.api")

_PROBLEM_SCHEMA_REF = "#/components/schemas/ProblemDetails"


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings: Settings = app.state.settings
    database = Database(settings, application_name="promptos-api")
    app.state.database = database
    app.state.services = Services.build(settings, database)
    log.info("api.starting", version=__version__, environment=settings.environment)
    try:
        await database.ping()
        log.info("api.database_connected")
    except Exception as exc:
        # Stay up: liveness keeps working and readiness reports the failure.
        log.warning("api.database_unavailable", error=type(exc).__name__)
    try:
        yield
    finally:
        await database.dispose()
        log.info("api.stopped")


def _operation_id(route: APIRoute) -> str:
    return route.name


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level, settings.effective_log_format)

    app = FastAPI(
        title="PromptOS API",
        version=__version__,
        summary="Self-hosted personal knowledge and AI workspace.",
        lifespan=lifespan,
        openapi_url=f"{v1.API_V1_PREFIX}/openapi.json" if settings.docs_enabled else None,
        docs_url=f"{v1.API_V1_PREFIX}/docs" if settings.docs_enabled else None,
        redoc_url=None,
        generate_unique_id_function=_operation_id,
        responses={
            "default": {
                "model": ProblemDetails,
                "description": "Error response (RFC 9457 Problem Details).",
            }
        },
    )
    app.state.settings = settings

    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
            allow_headers=["Content-Type", "X-CSRF-Token", "X-Device-Id", REQUEST_ID_HEADER],
            expose_headers=[REQUEST_ID_HEADER],
        )
    app.add_middleware(BodyLimitMiddleware, max_upload_bytes=settings.max_upload_bytes)
    # Added last so it is the outermost user middleware: every response gets a request id.
    app.add_middleware(RequestContextMiddleware)

    register_exception_handlers(app)
    app.include_router(v1.router)
    _install_openapi(app)
    return app


def _install_openapi(app: FastAPI) -> None:
    """Generate the schema once, declaring error bodies as application/problem+json."""

    def openapi() -> dict[str, Any]:
        if app.openapi_schema is None:
            schema = get_openapi(
                title=app.title,
                version=app.version,
                summary=app.summary,
                routes=app.routes,
            )
            _use_problem_media_type(schema)
            app.openapi_schema = schema
        return app.openapi_schema

    app.openapi = openapi  # type: ignore[method-assign]


def _use_problem_media_type(schema: dict[str, Any]) -> None:
    for path_item in schema.get("paths", {}).values():
        for operation in path_item.values():
            if not isinstance(operation, dict):
                continue
            for response in operation.get("responses", {}).values():
                content = response.get("content", {})
                json_body = content.get("application/json")
                if json_body and json_body.get("schema", {}).get("$ref") == _PROBLEM_SCHEMA_REF:
                    content[PROBLEM_MEDIA_TYPE] = content.pop("application/json")

"""Health endpoints without a reachable database, app lifecycle and OpenAPI contract."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response

from app import __version__
from app.core.db import Database
from app.main import create_app
from tests.conftest import SettingsFactory


def _checks(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {check["name"]: check for check in body["checks"]}


async def _get_readiness(app: FastAPI) -> Response:
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as http,
    ):
        return await http.get("/api/v1/health/ready")


async def test_liveness_reports_version(client: AsyncClient) -> None:
    response = await client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "promptos-api",
        "version": __version__,
        "environment": "test",
    }
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-request-id"]


async def test_readiness_fails_when_database_is_unreachable(client: AsyncClient) -> None:
    response = await client.get("/api/v1/health/ready")

    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "not_ready"
    checks = _checks(body)
    assert checks["database"]["status"] == "fail"
    assert checks["database"]["detail"] == "Database is unreachable."
    assert checks["extensions"]["status"] == "fail"
    assert checks["migrations"]["status"] == "fail"
    # Independent checks still run and report real state.
    assert checks["vault"]["status"] == "ok"
    assert checks["configuration"]["status"] == "ok"
    # Worker heartbeats live in the database: without it the worker cannot be reported.
    assert checks["worker"] == {
        "name": "worker",
        "status": "fail",
        "required": False,
        "detail": "Skipped: worker heartbeats are stored in the database.",
        "duration_ms": 0.0,
    }
    # No connection details leak into the response.
    assert "127.0.0.1" not in response.text
    assert "unused" not in response.text


async def test_readiness_reports_missing_vault(
    settings_factory: SettingsFactory, tmp_path: Path
) -> None:
    response = await _get_readiness(create_app(settings_factory(vault_path=tmp_path / "missing")))

    vault = _checks(response.json())["vault"]
    assert vault["status"] == "fail"
    assert vault["detail"] == "Vault directory does not exist."
    assert str(tmp_path) not in response.text


async def test_production_configuration_warnings(settings_factory: SettingsFactory) -> None:
    response = await _get_readiness(
        create_app(settings_factory(environment="production", log_format="console"))
    )

    configuration = _checks(response.json())["configuration"]
    assert configuration["status"] == "warn"
    assert "HTTPS" in configuration["detail"]


async def test_lifespan_creates_and_disposes_database(settings_factory: SettingsFactory) -> None:
    app = create_app(settings_factory())
    assert not hasattr(app.state, "database")

    async with app.router.lifespan_context(app):
        assert isinstance(app.state.database, Database)


def test_openapi_declares_problem_details_for_errors(settings_factory: SettingsFactory) -> None:
    schema = create_app(settings_factory()).openapi()

    assert {"/api/v1/health", "/api/v1/health/ready"} <= set(schema["paths"])
    operation_ids = [
        operation["operationId"]
        for path_item in schema["paths"].values()
        for operation in path_item.values()
    ]
    assert len(operation_ids) == len(set(operation_ids))  # route names are unique
    health = schema["paths"]["/api/v1/health"]["get"]
    assert health["operationId"] == "get_health"
    assert set(health["responses"]["default"]["content"]) == {"application/problem+json"}
    ready = schema["paths"]["/api/v1/health/ready"]["get"]
    assert ready["responses"]["503"]["content"]["application/json"]["schema"]["$ref"] == (
        "#/components/schemas/ReadinessReport"
    )
    assert "HTTPValidationError" not in schema["components"]["schemas"]


def test_docs_disabled_in_production(settings_factory: SettingsFactory) -> None:
    app = create_app(settings_factory(environment="production", log_format="console"))
    assert app.openapi_url is None
    assert app.docs_url is None

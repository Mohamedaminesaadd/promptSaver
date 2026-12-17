"""Integration tests against a real PostgreSQL database (never SQLite)."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from httpx import AsyncClient
from pydantic import SecretStr
from sqlalchemy import text

from app.core.db import Database
from app.core.migrations import migration_heads
from app.services.health_service import REQUIRED_EXTENSIONS
from tests.conftest import SettingsFactory, migrate

pytestmark = pytest.mark.integration


def _checks(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {check["name"]: check for check in body["checks"]}


async def test_database_connection_can_be_established(
    database_url: str, settings_factory: SettingsFactory
) -> None:
    database = Database(
        settings_factory(database_url=SecretStr(database_url)), application_name="promptos-tests"
    )
    try:
        await database.ping()
        async with database.engine.connect() as connection:
            version = await connection.scalar(text("SHOW server_version_num"))
    finally:
        await database.dispose()

    assert int(str(version)) // 10000 == 16


async def test_baseline_migration_installs_extensions_and_search_config(
    database_url: str, settings_factory: SettingsFactory
) -> None:
    database = Database(
        settings_factory(database_url=SecretStr(database_url)), application_name="promptos-tests"
    )
    try:
        async with database.engine.connect() as connection:
            extensions = set(
                (await connection.scalars(text("SELECT extname FROM pg_extension"))).all()
            )
            revision = await connection.scalar(text("SELECT version_num FROM alembic_version"))
            vector = await connection.scalar(
                text("SELECT to_tsvector('promptos', 'Éléphant café Rust')::text")
            )
    finally:
        await database.dispose()

    assert set(REQUIRED_EXTENSIONS) <= extensions
    assert {revision} == set(migration_heads())
    # Accents are folded and no stemming happens (language-agnostic search).
    assert vector == "'cafe':2 'elephant':1 'rust':3"


async def test_readiness_is_ready_against_migrated_database(db_client: AsyncClient) -> None:
    response = await db_client.get("/api/v1/health/ready")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ready"
    checks = _checks(body)
    for name in ("database", "extensions", "migrations", "vault", "configuration"):
        assert checks[name]["status"] == "ok", checks[name]
    # No worker runs in this test: the optional check fails without blocking readiness.
    assert checks["worker"]["status"] == "fail"
    assert checks["worker"]["required"] is False
    assert "heartbeat" in checks["worker"]["detail"]


async def test_readiness_detects_pending_migrations(
    database_url: str, db_client: AsyncClient
) -> None:
    await asyncio.to_thread(migrate, database_url, "base", downgrade=True)
    try:
        response = await db_client.get("/api/v1/health/ready")
    finally:
        await asyncio.to_thread(migrate, database_url)

    assert response.status_code == 503
    checks = _checks(response.json())
    assert checks["database"]["status"] == "ok"
    assert checks["migrations"]["status"] == "fail"
    assert "make migrate" in checks["migrations"]["detail"]

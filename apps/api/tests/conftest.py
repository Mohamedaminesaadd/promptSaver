"""Shared fixtures.

Unit tests build apps whose database URL points at a closed port, so they never need
PostgreSQL. Integration tests (marked `integration`) use a real PostgreSQL database named
`<DATABASE_URL db>_test`, created and migrated once per session. Override it with
TEST_DATABASE_URL. When PostgreSQL is unreachable, integration tests are skipped,
or fail if PROMPTOS_REQUIRE_DB=1 (set by `make test`).
"""

from __future__ import annotations

import asyncio
import base64
import os
import secrets
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import Settings
from app.core.migrations import alembic_config
from app.main import create_app

UNREACHABLE_DATABASE_URL = "postgresql+asyncpg://promptos:unused@127.0.0.1:1/unreachable"

SettingsFactory = Callable[..., Settings]


def build_settings(**overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "environment": "test",
        "log_level": "WARNING",
        "log_format": "console",
        "database_url": SecretStr(UNREACHABLE_DATABASE_URL),
        "database_connect_timeout_s": 2.0,
        "promptos_secret_key": SecretStr(secrets.token_urlsafe(48)),
        "promptos_encryption_key": SecretStr(
            base64.urlsafe_b64encode(secrets.token_bytes(32)).decode()
        ),
        "readiness_timeout_s": 5.0,
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


@pytest.fixture
def vault_dir(tmp_path: Path) -> Path:
    path = tmp_path / "vault"
    path.mkdir()
    return path


@pytest.fixture
def settings_factory(vault_dir: Path) -> SettingsFactory:
    def factory(**overrides: Any) -> Settings:
        overrides.setdefault("vault_path", vault_dir)
        return build_settings(**overrides)

    return factory


@pytest.fixture
async def client(settings_factory: SettingsFactory) -> AsyncIterator[AsyncClient]:
    """App without a reachable database (unit tests)."""
    app = create_app(settings_factory())
    async with app.router.lifespan_context(app), _http_client(app) as http:
        yield http


def _http_client(app: Any) -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver")


# --- PostgreSQL (integration) ------------------------------------------------------------


def _resolve_test_database_url() -> str | None:
    explicit = os.environ.get("TEST_DATABASE_URL")
    if explicit:
        return explicit
    try:
        configured = Settings().database_url.get_secret_value()
    except Exception:
        return None
    url = make_url(configured)
    return url.set(database=f"{url.database}_test").render_as_string(hide_password=False)


async def _ensure_database(url: str) -> None:
    target = make_url(url)
    maintenance = target.set(database="postgres")
    engine = create_async_engine(
        maintenance.render_as_string(hide_password=False),
        isolation_level="AUTOCOMMIT",
        connect_args={"timeout": 3},
    )
    try:
        async with engine.connect() as connection:
            exists = await connection.scalar(
                text("SELECT 1 FROM pg_database WHERE datname = :name"),
                {"name": target.database},
            )
            if not exists:
                # Identifier comes from our own configuration, not from user input.
                await connection.execute(text(f'CREATE DATABASE "{target.database}"'))
    finally:
        await engine.dispose()


def migrate(url: str, revision: str = "head", *, downgrade: bool = False) -> None:
    config = alembic_config()
    config.attributes["database_url"] = url
    config.attributes["configure_logger"] = False
    if downgrade:
        command.downgrade(config, revision)
    else:
        command.upgrade(config, revision)


@pytest.fixture(scope="session")
def database_url() -> str:
    url = _resolve_test_database_url()
    reason = "PostgreSQL is not configured (set DATABASE_URL or TEST_DATABASE_URL)"
    if url is not None:
        try:
            asyncio.run(_ensure_database(url))
        except Exception as exc:
            reason = f"PostgreSQL is unreachable ({type(exc).__name__}); run `make db-up`"
        else:
            migrate(url)
            return url
    if os.environ.get("PROMPTOS_REQUIRE_DB") == "1":
        pytest.fail(reason)
    pytest.skip(reason)


@pytest.fixture
async def db_client(
    database_url: str, settings_factory: SettingsFactory
) -> AsyncIterator[AsyncClient]:
    """App connected to the migrated test database (integration tests)."""
    app = create_app(settings_factory(database_url=SecretStr(database_url)))
    async with app.router.lifespan_context(app), _http_client(app) as http:
        yield http

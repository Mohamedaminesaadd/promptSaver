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


# --- Phase 3: authenticated API clients against a clean database --------------------------

OWNER_EMAIL = "owner@example.test"
OWNER_PASSWORD = "correct horse battery staple"
TEST_ORIGIN = "http://testserver"


async def truncate_all(url: str) -> None:
    """Empty every application table (the schema and alembic_version stay)."""
    from app.models import Base

    tables = ", ".join(f'"{table.name}"' for table in Base.metadata.sorted_tables)
    engine = create_async_engine(url, connect_args={"timeout": 3})
    try:
        async with engine.begin() as connection:
            await connection.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    finally:
        await engine.dispose()


def fast_auth_settings(**overrides: Any) -> dict[str, Any]:
    """Cheap Argon2 parameters so tests do not spend seconds hashing."""
    values: dict[str, Any] = {
        "argon2_time_cost": 1,
        "argon2_memory_kib": 1024,
        "argon2_parallelism": 1,
    }
    values.update(overrides)
    return values


class ApiClient:
    """An httpx client that behaves like the web app: cookies, CSRF header, device id."""

    def __init__(self, http: AsyncClient, app: Any) -> None:
        self.http = http
        self.app = app
        self.csrf: str | None = None

    def _headers(self, method: str, headers: dict[str, str] | None) -> dict[str, str]:
        merged = {"Origin": TEST_ORIGIN}
        if self.csrf and method.upper() not in {"GET", "HEAD", "OPTIONS"}:
            merged["X-CSRF-Token"] = self.csrf
        merged.update(headers or {})
        return merged

    async def request(
        self, method: str, url: str, *, headers: dict[str, str] | None = None, **kwargs: Any
    ) -> Any:
        return await self.http.request(
            method, url, headers=self._headers(method, headers), **kwargs
        )

    async def get(self, url: str, **kwargs: Any) -> Any:
        return await self.request("GET", url, **kwargs)

    async def post(self, url: str, **kwargs: Any) -> Any:
        return await self.request("POST", url, **kwargs)

    async def put(self, url: str, **kwargs: Any) -> Any:
        return await self.request("PUT", url, **kwargs)

    async def patch(self, url: str, **kwargs: Any) -> Any:
        return await self.request("PATCH", url, **kwargs)

    async def delete(self, url: str, **kwargs: Any) -> Any:
        return await self.request("DELETE", url, **kwargs)

    async def setup(self, *, starter_content: bool = False, **extra: Any) -> dict[str, Any]:
        body = {
            "email": OWNER_EMAIL,
            "display_name": "Owner",
            "password": OWNER_PASSWORD,
            "starter_content": starter_content,
            **extra,
        }
        response = await self.post("/api/v1/auth/setup", json=body)
        assert response.status_code == 201, response.text
        payload: dict[str, Any] = response.json()
        self.csrf = payload["csrf_token"]
        return payload

    async def login(self, email: str = OWNER_EMAIL, password: str = OWNER_PASSWORD) -> Any:
        response = await self.post(
            "/api/v1/auth/login", json={"email": email, "password": password}
        )
        if response.status_code == 200:
            self.csrf = response.json()["csrf_token"]
        return response


@pytest.fixture
async def clean_database(database_url: str) -> str:
    await truncate_all(database_url)
    return database_url


@pytest.fixture
def api_settings(
    clean_database: str, settings_factory: SettingsFactory, tmp_path: Path
) -> SettingsFactory:
    def factory(**overrides: Any) -> Settings:
        values = fast_auth_settings(
            database_url=SecretStr(clean_database),
            backup_dir=tmp_path / "backups",
            watcher_enabled=False,
        )
        values.update(overrides)
        return settings_factory(**values)

    return factory


@pytest.fixture
async def api(api_settings: SettingsFactory) -> AsyncIterator[ApiClient]:
    """API client on a clean database and an empty vault, not yet set up."""
    app = create_app(api_settings())
    async with app.router.lifespan_context(app), _http_client(app) as http:
        yield ApiClient(http, app)


@pytest.fixture
async def owner(api: ApiClient) -> ApiClient:
    """API client signed in as the owner of a freshly set up, empty vault."""
    await api.setup()
    return api

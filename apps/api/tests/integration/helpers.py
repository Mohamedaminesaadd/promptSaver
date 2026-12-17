"""Helpers for integration tests: extra accounts, direct database access, waiting."""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, text

from app.core.db import Database
from app.core.ids import uuid7
from app.core.security import PasswordPolicy
from app.models import User, Vault, VaultMember
from tests.conftest import ApiClient


def database(api: ApiClient) -> Database:
    db: Database = api.app.state.database
    return db


async def scalar(api: ApiClient, sql: str, **params: Any) -> Any:
    async with database(api).sessionmaker() as session:
        return await session.scalar(text(sql), params)


async def execute(api: ApiClient, sql: str, **params: Any) -> None:
    async with database(api).sessionmaker() as session, session.begin():
        await session.execute(text(sql), params)


async def add_user(
    api: ApiClient,
    email: str,
    password: str,
    *,
    role: str = "viewer",
    vault_root_key: str | None = None,
    vault_name: str = "Other vault",
) -> uuid.UUID:
    """Create an account (there is no public registration) and add it to a vault: the
    default vault, or a new one stored under `vault_root_key`."""
    settings = api.app.state.settings
    policy = PasswordPolicy(
        time_cost=settings.argon2_time_cost,
        memory_kib=settings.argon2_memory_kib,
        parallelism=settings.argon2_parallelism,
    )
    async with database(api).sessionmaker() as session, session.begin():
        user = User(
            id=uuid7(),
            email=email,
            display_name=email.split("@")[0],
            password_hash=policy.hash(password),
        )
        session.add(user)
        if vault_root_key is None:
            vault_id = await session.scalar(select(Vault.id).where(Vault.root_key == "default"))
        else:
            vault_id = uuid7()
            session.add(Vault(id=vault_id, name=vault_name, root_key=vault_root_key, settings={}))
        await session.flush()
        session.add(VaultMember(vault_id=vault_id, user_id=user.id, role=role))
    return user.id


def second_client(api: ApiClient) -> ApiClient:
    """Another browser on the same server (its own cookie jar)."""
    http = AsyncClient(transport=ASGITransport(app=api.app), base_url="http://testserver")
    return ApiClient(http, api.app)


async def wait_for(
    check: Callable[[], Awaitable[bool]], *, timeout_s: float = 5.0, interval_s: float = 0.05
) -> float:
    """Poll until `check()` is true; returns the elapsed seconds."""
    loop = asyncio.get_running_loop()
    started = loop.time()
    while True:
        if await check():
            return loop.time() - started
        if loop.time() - started > timeout_s:
            raise AssertionError(f"Condition not met within {timeout_s}s")
        await asyncio.sleep(interval_s)

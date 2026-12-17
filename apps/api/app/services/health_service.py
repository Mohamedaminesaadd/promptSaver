"""Liveness and readiness checks.

Readiness reports real state only: a check either verifies something or says it is not
initialized. Details never include filesystem paths, credentials or raw driver errors
(those are logged server-side).
"""

from __future__ import annotations

import asyncio
import os
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path

import structlog

from app import __version__
from app.core.config import Settings
from app.core.db import Database
from app.core.migrations import migration_heads
from app.repositories.job_repository import JobRepository
from app.repositories.system_repository import SystemRepository
from app.schemas.health import (
    CheckName,
    CheckStatus,
    HealthResponse,
    ReadinessCheck,
    ReadinessReport,
)

log = structlog.get_logger(__name__)

REQUIRED_EXTENSIONS: tuple[str, ...] = ("citext", "pg_trgm", "unaccent", "vector")
TEXT_SEARCH_CONFIG = "promptos"
WORKER_STALE_AFTER_S = 60.0

CheckResult = tuple[CheckStatus, str]
_PASSING: frozenset[CheckStatus] = frozenset({"ok", "warn"})


def liveness(settings: Settings) -> HealthResponse:
    """The process is up; deliberately independent of the database."""
    return HealthResponse(
        status="ok",
        service="promptos-api",
        version=__version__,
        environment=settings.environment,
    )


class HealthService:
    def __init__(
        self,
        settings: Settings,
        database: Database,
        heads_provider: Callable[[], frozenset[str]] = migration_heads,
    ) -> None:
        self._settings = settings
        self._database = database
        self._heads_provider = heads_provider

    async def readiness(self) -> ReadinessReport:
        checks: list[ReadinessCheck] = []

        database = await self._run("database", True, self._check_database)
        checks.append(database)
        if database.status in _PASSING:
            checks.append(await self._run("extensions", True, self._check_extensions))
            checks.append(await self._run("migrations", True, self._check_migrations))
        else:
            skipped = "Skipped: the database is unreachable."
            checks.append(
                ReadinessCheck(
                    name="extensions", status="fail", required=True, detail=skipped, duration_ms=0.0
                )
            )
            checks.append(
                ReadinessCheck(
                    name="migrations", status="fail", required=True, detail=skipped, duration_ms=0.0
                )
            )

        checks.append(await self._run("vault", True, self._check_vault))
        checks.append(await self._run("configuration", True, self._check_configuration))
        if database.status in _PASSING:
            checks.append(await self._run("worker", False, self._check_worker))
        else:
            checks.append(
                ReadinessCheck(
                    name="worker",
                    status="fail",
                    required=False,
                    detail="Skipped: worker heartbeats are stored in the database.",
                    duration_ms=0.0,
                )
            )

        ready = all(check.status in _PASSING for check in checks if check.required)
        return ReadinessReport(
            status="ready" if ready else "not_ready",
            version=__version__,
            checked_at=datetime.now(UTC),
            checks=checks,
        )

    # --- individual checks -------------------------------------------------------------

    async def _check_database(self) -> CheckResult:
        async with self._database.sessionmaker() as session:
            await SystemRepository(session).ping()
        return "ok", "Connected to PostgreSQL."

    async def _check_extensions(self) -> CheckResult:
        async with self._database.sessionmaker() as session:
            repository = SystemRepository(session)
            installed = await repository.installed_extensions()
            has_config = await repository.text_search_config_exists(TEXT_SEARCH_CONFIG)
        missing = [name for name in REQUIRED_EXTENSIONS if name not in installed]
        problems: list[str] = []
        if missing:
            problems.append(f"missing extensions: {', '.join(missing)}")
        if not has_config:
            problems.append(f"missing text search configuration '{TEXT_SEARCH_CONFIG}'")
        if problems:
            return "fail", "; ".join(problems).capitalize() + " (run `make migrate`)."
        return "ok", (
            f"Extensions {', '.join(REQUIRED_EXTENSIONS)} and text search configuration "
            f"'{TEXT_SEARCH_CONFIG}' are installed."
        )

    async def _check_migrations(self) -> CheckResult:
        heads = self._heads_provider()
        async with self._database.sessionmaker() as session:
            applied = await SystemRepository(session).applied_migrations()
        if not applied:
            return "fail", "No migrations applied (run `make migrate`)."
        if applied != heads:
            return "fail", (
                f"Database revision {', '.join(sorted(applied))} does not match the code's "
                f"head {', '.join(sorted(heads))} (run `make migrate`)."
            )
        return "ok", f"Schema is at head revision {', '.join(sorted(heads))}."

    async def _check_vault(self) -> CheckResult:
        return await asyncio.to_thread(_inspect_vault, self._settings.vault_path)

    async def _check_worker(self) -> CheckResult:
        async with self._database.sessionmaker() as session:
            beat = await JobRepository(session).latest_heartbeat()
        if beat is None:
            return "fail", "No worker has reported a heartbeat (start it with `make worker`)."
        age = (datetime.now(UTC) - beat.last_beat_at).total_seconds()
        if age > WORKER_STALE_AFTER_S:
            return "fail", (
                f"The last worker heartbeat is {int(age)}s old; the worker is not running."
            )
        return "ok", f"A worker reported a heartbeat {max(int(age), 0)}s ago."

    async def _check_configuration(self) -> CheckResult:
        warnings: list[str] = []
        if self._settings.environment == "production":
            if self._settings.public_base_url.scheme != "https":
                warnings.append(
                    "PUBLIC_BASE_URL is not HTTPS; installing the PWA on Android will need HTTPS"
                )
            if self._settings.cors_origins:
                warnings.append("CORS_ORIGINS is set; production serves app and API same-origin")
        if warnings:
            return "warn", "Required settings are valid. " + " ".join(f"{w}." for w in warnings)
        return "ok", "Required settings are present and valid."

    # --- helpers -----------------------------------------------------------------------

    async def _run(
        self, name: CheckName, required: bool, check: Callable[[], Awaitable[CheckResult]]
    ) -> ReadinessCheck:
        started = time.perf_counter()
        try:
            async with asyncio.timeout(self._settings.readiness_timeout_s):
                status, detail = await check()
        except TimeoutError:
            log.warning("readiness.check_timeout", check=name)
            status, detail = "fail", f"Timed out after {self._settings.readiness_timeout_s:g}s."
        except Exception as exc:
            log.warning(
                "readiness.check_failed", check=name, error=type(exc).__name__, exc_info=True
            )
            status, detail = "fail", _failure_detail(name)
        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        return ReadinessCheck(
            name=name, status=status, required=required, detail=detail, duration_ms=duration_ms
        )


def _inspect_vault(path: Path) -> CheckResult:
    if not path.exists():
        return "fail", "Vault directory does not exist."
    if not path.is_dir():
        return "fail", "Vault path is not a directory."
    if not os.access(path, os.R_OK | os.W_OK | os.X_OK):
        return "fail", "Vault directory is not readable and writable by the API process."
    return "ok", "Vault directory is available and writable."


def _failure_detail(name: CheckName) -> str:
    if name == "database":
        return "Database is unreachable."
    return "Check failed; see server logs for details."

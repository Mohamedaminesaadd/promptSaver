"""PromptOS background worker entry point:  python -m app.worker

Phase 1 foundation: loads the shared configuration and logging, connects to the
database and waits for a shutdown signal. The job queue, scheduler and file watcher
are added in later phases (see docs/DEVELOPMENT_ROADMAP.md).
"""

from __future__ import annotations

import asyncio
import signal
import sys
from typing import Literal

import structlog
from pydantic import ValidationError

from app import __version__
from app.core.config import Settings, get_settings
from app.core.db import Database
from app.core.logging import configure_logging

log = structlog.get_logger("promptos.worker")

ConnectOutcome = Literal["connected", "stopped", "failed"]


async def _connect_with_retry(
    database: Database,
    stop_event: asyncio.Event,
    *,
    max_attempts: int,
    initial_delay_s: float,
) -> ConnectOutcome:
    delay = initial_delay_s
    for attempt in range(1, max_attempts + 1):
        try:
            await database.ping()
        except Exception as exc:
            log.warning(
                "worker.database_unavailable",
                attempt=attempt,
                max_attempts=max_attempts,
                error=type(exc).__name__,
            )
        else:
            log.info("worker.database_connected", attempt=attempt)
            return "connected"
        if attempt == max_attempts:
            break
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=delay)
        except TimeoutError:
            delay = min(delay * 2, 15.0)
        else:
            return "stopped"
    return "failed"


async def run_worker(
    settings: Settings,
    stop_event: asyncio.Event,
    *,
    max_attempts: int = 10,
    initial_delay_s: float = 1.0,
) -> int:
    """Run until `stop_event` is set. Returns the process exit code."""
    database = Database(settings, application_name="promptos-worker")
    log.info("worker.starting", version=__version__, environment=settings.environment)
    try:
        outcome = await _connect_with_retry(
            database, stop_event, max_attempts=max_attempts, initial_delay_s=initial_delay_s
        )
        if outcome == "failed":
            log.error("worker.database_connection_failed", max_attempts=max_attempts)
            return 1
        if outcome == "connected":
            log.info(
                "worker.started",
                message=(
                    "PromptOS worker started. No background jobs are registered yet: the job "
                    "queue, scheduler and file watcher arrive in later phases. "
                    "Waiting for SIGTERM/SIGINT."
                ),
            )
            await stop_event.wait()
        log.info("worker.stopping")
        return 0
    finally:
        await database.dispose()
        log.info("worker.stopped")


async def _main(settings: Settings) -> int:
    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()

    def request_stop(sig: signal.Signals) -> None:
        log.info("worker.signal_received", signal=sig.name)
        stop_event.set()

    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, request_stop, sig)
    return await run_worker(settings, stop_event)


def main() -> int:
    try:
        settings = get_settings()
    except ValidationError as exc:
        fields = ", ".join(".".join(str(p) for p in error["loc"]) for error in exc.errors())
        sys.stderr.write(f"Invalid configuration ({fields}). Check your .env (see .env.example).\n")
        return 2
    configure_logging(settings.log_level, settings.effective_log_format)
    return asyncio.run(_main(settings))


if __name__ == "__main__":
    sys.exit(main())

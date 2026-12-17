"""PromptOS background worker entry point:  python -m app.worker

Connects to the database (with retries), then runs until SIGTERM/SIGINT:

- a heartbeat in `worker_heartbeats` (readiness reports it),
- the durable job runner (reindex, trash purge, revision thinning, backups),
- the scheduler that enqueues periodic maintenance,
- external-change handling: a startup reconciliation, the filesystem watcher and a
  periodic rescan of every vault.

Shutdown is graceful: loops stop, a running job gets a grace period and is released
back to the queue if it does not finish.
"""

from __future__ import annotations

import asyncio
import signal
import sys
from collections.abc import Awaitable
from typing import Literal

import structlog
from pydantic import ValidationError

from app import __version__
from app.core.config import Settings, get_settings
from app.core.db import Database
from app.core.logging import configure_logging
from app.jobs.queue import JobQueue
from app.jobs.runner import Heartbeat, JobRunner, new_worker_id
from app.jobs.scheduler import Scheduler, default_schedules
from app.services.external_changes import ExternalChanges
from app.services.maintenance_service import MaintenanceService
from app.services.vault.context import VaultRuntime
from app.services.vault.service import VaultService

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


async def _supervised(name: str, work: Awaitable[None]) -> None:
    """Run one long-lived loop; a crash is logged instead of killing the worker."""
    try:
        await work
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        log.error("worker.task_crashed", task=name, error=type(exc).__name__, exc_info=exc)


async def _serve(settings: Settings, database: Database, stop_event: asyncio.Event) -> None:
    runtime = VaultRuntime(settings, database)
    queue = JobQueue(database)
    maintenance = MaintenanceService(runtime)
    worker_id = new_worker_id()
    heartbeat = Heartbeat(database, worker_id=worker_id, interval_s=settings.worker_heartbeat_s)
    heartbeat.info.update(version=__version__, watcher=settings.watcher_enabled)
    runner = JobRunner(
        queue,
        maintenance.handlers(),
        worker_id=worker_id,
        poll_s=settings.worker_poll_s,
        visibility_s=settings.job_visibility_s,
    )
    external = ExternalChanges(
        VaultService(runtime), debounce_s=settings.watcher_debounce_ms / 1000
    )
    scheduler = Scheduler(queue, default_schedules(settings))

    loops: dict[str, Awaitable[None]] = {
        "heartbeat": heartbeat.run(stop_event),
        "startup_reconcile": external.reconcile_everything("external.startup_reconciled"),
        "jobs": runner.run(stop_event),
        "scheduler": scheduler.run(stop_event),
    }
    if settings.watcher_enabled:
        loops["watcher"] = external.watch(stop_event)
    if settings.rescan_interval_s > 0:
        loops["rescan"] = external.rescan(stop_event, float(settings.rescan_interval_s))
    tasks = [
        asyncio.create_task(_supervised(name, work), name=name) for name, work in loops.items()
    ]
    log.info(
        "worker.started",
        worker_id=worker_id,
        tasks=sorted(loops),
        message="PromptOS worker started. Waiting for SIGTERM/SIGINT.",
    )
    await stop_event.wait()
    log.info("worker.stopping")
    await asyncio.gather(*tasks, return_exceptions=True)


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
            await _serve(settings, database, stop_event)
        else:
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

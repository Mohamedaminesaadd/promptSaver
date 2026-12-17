"""Job runner and heartbeats for the worker process.

Handlers are plain async callables registered by kind; this module knows nothing about
what they do. While a job runs its lock is extended, so long jobs are not picked up twice.
On shutdown the runner stops claiming, gives the current job a grace period, then cancels
it and puts it back in the queue.
"""

from __future__ import annotations

import asyncio
import os
import socket
from collections.abc import Callable, Coroutine, Mapping
from contextlib import suppress
from datetime import UTC, datetime, timedelta
from typing import Any

import structlog

from app.core.db import Database
from app.jobs.queue import JobQueue, PermanentJobError
from app.models import Job
from app.repositories.job_repository import JobRepository

log = structlog.get_logger("promptos.jobs")

Handler = Callable[[Job], Coroutine[Any, Any, dict[str, Any] | None]]
HEARTBEAT_STALE_AFTER = timedelta(seconds=60)


def new_worker_id() -> str:
    return f"{socket.gethostname()}:{os.getpid()}"


async def wait_or_stop(stop_event: asyncio.Event, seconds: float) -> bool:
    """Sleep up to `seconds`; True when the stop event fired."""
    try:
        await asyncio.wait_for(stop_event.wait(), timeout=seconds)
    except TimeoutError:
        return False
    return True


class JobRunner:
    def __init__(
        self,
        queue: JobQueue,
        handlers: Mapping[str, Handler],
        *,
        worker_id: str,
        poll_s: float = 1.0,
        visibility_s: float = 600.0,
        grace_s: float = 20.0,
        queues: tuple[str, ...] = ("default", "maintenance"),
    ) -> None:
        self._queue = queue
        self._handlers = dict(handlers)
        self._worker_id = worker_id
        self._poll_s = poll_s
        self._visibility = timedelta(seconds=visibility_s)
        self._grace_s = grace_s
        self._queues = queues
        self.current: Job | None = None
        self.processed = 0

    async def run(self, stop_event: asyncio.Event) -> None:
        log.info("jobs.runner_started", worker_id=self._worker_id, kinds=sorted(self._handlers))
        last_requeue = 0.0
        loop = asyncio.get_running_loop()
        while not stop_event.is_set():
            try:
                if loop.time() - last_requeue > 30:
                    requeued = await self._queue.requeue_expired()
                    if requeued:
                        log.warning("jobs.requeued_expired", count=requeued)
                    last_requeue = loop.time()
                job = await self._queue.claim(
                    worker_id=self._worker_id, queues=self._queues, visibility=self._visibility
                )
            except Exception as exc:
                log.error("jobs.claim_failed", error=type(exc).__name__)
                if await wait_or_stop(stop_event, max(self._poll_s, 5.0)):
                    break
                continue
            if job is None:
                if await wait_or_stop(stop_event, self._poll_s):
                    break
                continue
            await self._execute(job, stop_event)
        log.info("jobs.runner_stopped", processed=self.processed)

    async def _execute(self, job: Job, stop_event: asyncio.Event) -> None:
        handler = self._handlers.get(job.kind)
        bound = log.bind(job_id=str(job.id), kind=job.kind, attempt=job.attempts)
        if handler is None:
            await self._queue.fail(job, f"No handler for job kind {job.kind!r}", permanent=True)
            bound.error("jobs.unknown_kind")
            return
        self.current = job
        bound.info("jobs.started")
        task = asyncio.create_task(handler(job))
        keeper = asyncio.create_task(self._keep_locked(job, task))
        stopper = asyncio.create_task(stop_event.wait())
        try:
            done, _ = await asyncio.wait({task, stopper}, return_when=asyncio.FIRST_COMPLETED)
            if task not in done:
                # Shutdown requested: give the job a grace period, then put it back.
                finished, _ = await asyncio.wait({task}, timeout=self._grace_s)
                if task not in finished:
                    task.cancel()
                    with suppress(asyncio.CancelledError, Exception):
                        await task
                    await self._queue.release(job)
                    bound.warning("jobs.interrupted")
                    return
            try:
                result = task.result()
            except PermanentJobError as exc:
                await self._queue.fail(job, str(exc) or type(exc).__name__, permanent=True)
                bound.error("jobs.failed", error=type(exc).__name__, permanent=True)
            except Exception as exc:
                status = await self._queue.fail(job, f"{type(exc).__name__}: {exc}")
                bound.error(
                    "jobs.failed", error=type(exc).__name__, next_status=status, exc_info=exc
                )
            else:
                await self._queue.succeed(job)
                self.processed += 1
                bound.info("jobs.succeeded", **(result or {}))
        finally:
            keeper.cancel()
            stopper.cancel()
            self.current = None

    async def _keep_locked(self, job: Job, task: asyncio.Task[Any]) -> None:
        interval = max(self._visibility.total_seconds() / 3, 1.0)
        while not task.done():
            await asyncio.sleep(interval)
            if task.done():
                return
            with suppress(Exception):
                await self._queue.extend(job, self._worker_id, self._visibility)


class Heartbeat:
    """Writes `worker_heartbeats` every few seconds; readiness reads it."""

    def __init__(self, database: Database, *, worker_id: str, interval_s: float) -> None:
        self._database = database
        self._worker_id = worker_id
        self._interval_s = interval_s
        self._started_at = datetime.now(UTC)
        self.info: dict[str, Any] = {"pid": os.getpid()}

    async def beat(self) -> None:
        async with self._database.sessionmaker() as session, session.begin():
            repo = JobRepository(session)
            now = datetime.now(UTC)
            await repo.beat(
                worker_id=self._worker_id,
                hostname=socket.gethostname(),
                started_at=self._started_at,
                now=now,
                info=self.info,
            )
            await repo.prune_heartbeats(now - timedelta(days=1))

    async def run(self, stop_event: asyncio.Event) -> None:
        while not stop_event.is_set():
            try:
                await self.beat()
            except Exception as exc:
                log.warning("worker.heartbeat_failed", error=type(exc).__name__)
            if await wait_or_stop(stop_event, self._interval_s):
                break
        with suppress(Exception):
            async with self._database.sessionmaker() as session, session.begin():
                await JobRepository(session).remove_heartbeat(self._worker_id)

"""Periodic maintenance jobs (ARCHITECTURE.md §10).

The scheduler only enqueues; the job runner executes. Each kind has a dedupe key, so a
restart or a second worker never queues the same maintenance twice, and the interval is
measured from the last time the kind was enqueued, so a failing job is retried by the
queue's backoff and then waits a full interval instead of looping.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import structlog

from app.core.config import Settings
from app.jobs.queue import JobQueue
from app.jobs.runner import wait_or_stop

log = structlog.get_logger(__name__)

TICK_S = 60.0


@dataclass(frozen=True)
class Schedule:
    kind: str
    every: timedelta
    priority: int
    # True: run soon after the first start. False: the first run waits a full interval.
    run_on_first_start: bool


def default_schedules(settings: Settings) -> list[Schedule]:
    schedules = [
        Schedule("trash.purge", timedelta(hours=1), 120, run_on_first_start=True),
        Schedule("revisions.thin", timedelta(days=1), 150, run_on_first_start=True),
    ]
    if settings.backup_interval_hours > 0:
        schedules.append(
            Schedule(
                "backup.snapshot",
                timedelta(hours=settings.backup_interval_hours),
                130,
                run_on_first_start=False,
            )
        )
    return schedules


class Scheduler:
    def __init__(
        self, queue: JobQueue, schedules: list[Schedule], *, tick_s: float = TICK_S
    ) -> None:
        self._queue = queue
        self._schedules = schedules
        self._tick_s = tick_s
        self._started_at = datetime.now(UTC)

    async def tick(self, now: datetime | None = None) -> list[str]:
        """Enqueue every kind that is due. Returns the kinds enqueued."""
        now = now or datetime.now(UTC)
        enqueued: list[str] = []
        for schedule in self._schedules:
            last = await self._queue.last_enqueued(schedule.kind)
            if last is None:
                baseline = None if schedule.run_on_first_start else self._started_at
            else:
                baseline = last
            if baseline is not None and now - baseline < schedule.every:
                continue
            result = await self._queue.enqueue(
                schedule.kind,
                {},
                queue="maintenance",
                priority=schedule.priority,
                dedupe_key=schedule.kind,
            )
            if result.created:
                enqueued.append(schedule.kind)
                log.info("scheduler.enqueued", kind=schedule.kind, job_id=str(result.id))
        return enqueued

    async def run(self, stop_event: asyncio.Event) -> None:
        while not stop_event.is_set():
            try:
                await self.tick()
            except Exception as exc:
                log.warning("scheduler.tick_failed", error=type(exc).__name__)
            if await wait_or_stop(stop_event, self._tick_s):
                break

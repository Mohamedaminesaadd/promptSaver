"""Durable job queue on PostgreSQL (ARCHITECTURE.md §11, DATABASE_SCHEMA.md §10).

Jobs are claimed with `SELECT … FOR UPDATE SKIP LOCKED`, so any number of workers can poll
the same table. A claimed job is `running` until `locked_until`; a worker that dies leaves
it to be re-queued once that visibility timeout passes. Failures are retried with
exponential backoff until `max_attempts`, then the job is `dead`.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from app.core.db import Database
from app.models import Job
from app.repositories.job_repository import JobRepository

KNOWN_KINDS = frozenset({"reindex", "trash.purge", "revisions.thin", "backup.snapshot"})
BACKOFF_BASE_S = 30.0
BACKOFF_MAX_S = 3600.0
MAX_ERROR_CHARS = 2000


def backoff_delay(attempts: int) -> timedelta:
    """30 s, 60 s, 120 s… capped at one hour."""
    seconds = min(BACKOFF_BASE_S * (2 ** max(attempts - 1, 0)), BACKOFF_MAX_S)
    return timedelta(seconds=seconds)


class PermanentJobError(Exception):
    """A failure that retrying cannot fix (bad payload, missing vault)."""


@dataclass(frozen=True)
class Enqueued:
    id: uuid.UUID
    created: bool  # False: a queued or running job with the same dedupe key already exists


def _now() -> datetime:
    return datetime.now(UTC)


class JobQueue:
    def __init__(self, database: Database) -> None:
        self._database = database

    async def enqueue(
        self,
        kind: str,
        payload: dict[str, Any] | None = None,
        *,
        queue: str = "default",
        priority: int = 100,
        run_at: datetime | None = None,
        max_attempts: int = 3,
        dedupe_key: str | None = None,
    ) -> Enqueued:
        if kind not in KNOWN_KINDS:
            raise ValueError(f"Unknown job kind {kind!r}")
        async with self._database.sessionmaker() as session, session.begin():
            repo = JobRepository(session)
            job_id = await repo.enqueue(
                kind=kind,
                payload=payload or {},
                queue=queue,
                priority=priority,
                run_at=run_at,
                max_attempts=max_attempts,
                dedupe_key=dedupe_key,
            )
            if job_id is not None:
                return Enqueued(job_id, created=True)
            if dedupe_key is None:  # pragma: no cover - inserts without a key always succeed
                raise RuntimeError("The job was not queued")
            existing = await repo.find_pending(dedupe_key)
        if existing is None:
            # The duplicate finished between the insert and the lookup: queue it again.
            return await self.enqueue(
                kind,
                payload,
                queue=queue,
                priority=priority,
                run_at=run_at,
                max_attempts=max_attempts,
                dedupe_key=dedupe_key,
            )
        return Enqueued(existing, created=False)

    async def claim(
        self, *, worker_id: str, queues: tuple[str, ...], visibility: timedelta
    ) -> Job | None:
        async with self._database.sessionmaker() as session, session.begin():
            return await JobRepository(session).claim(
                queues=queues, worker_id=worker_id, now=_now(), visibility=visibility
            )

    async def extend(self, job: Job, worker_id: str, visibility: timedelta) -> None:
        async with self._database.sessionmaker() as session, session.begin():
            await JobRepository(session).extend(job.id, worker_id, _now() + visibility)

    async def succeed(self, job: Job) -> None:
        async with self._database.sessionmaker() as session, session.begin():
            await JobRepository(session).finish(job.id, status="succeeded", now=_now(), error=None)

    async def fail(self, job: Job, error: str, *, permanent: bool = False) -> str:
        """Record a failure. Returns the new status (`queued` for a retry, `failed` or
        `dead`)."""
        message = error[:MAX_ERROR_CHARS]
        async with self._database.sessionmaker() as session, session.begin():
            repo = JobRepository(session)
            if permanent:
                await repo.finish(job.id, status="failed", now=_now(), error=message)
                return "failed"
            if job.attempts >= job.max_attempts:
                await repo.finish(job.id, status="dead", now=_now(), error=message)
                return "dead"
            await repo.retry(job.id, run_at=_now() + backoff_delay(job.attempts), error=message)
            return "queued"

    async def release(self, job: Job) -> None:
        """Put a job back without counting the attempt (graceful shutdown)."""
        async with self._database.sessionmaker() as session, session.begin():
            repo = JobRepository(session)
            await repo.retry(job.id, run_at=_now(), error="interrupted by worker shutdown")
            current = await repo.get(job.id)
            if current is not None and current.attempts > 0:
                current.attempts -= 1

    async def requeue_expired(self) -> int:
        async with self._database.sessionmaker() as session, session.begin():
            return await JobRepository(session).requeue_expired(_now())

    async def get(self, job_id: uuid.UUID) -> Job | None:
        async with self._database.sessionmaker() as session:
            return await JobRepository(session).get(job_id)

    async def list(self, *, status: str | None, kind: str | None, limit: int) -> list[Job]:
        async with self._database.sessionmaker() as session:
            return list(
                await JobRepository(session).list_jobs(status=status, kind=kind, limit=limit)
            )

    async def last_enqueued(self, kind: str) -> datetime | None:
        async with self._database.sessionmaker() as session:
            return await JobRepository(session).last_enqueued(kind)

    async def last_finished(self, kind: str) -> datetime | None:
        async with self._database.sessionmaker() as session:
            return await JobRepository(session).last_finished(kind)

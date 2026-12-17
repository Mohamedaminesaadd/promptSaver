"""PostgreSQL job queue and worker heartbeats (DATABASE_SCHEMA.md §10). SQL only."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ids import uuid7
from app.models import Job, WorkerHeartbeat


class JobRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def enqueue(
        self,
        *,
        kind: str,
        payload: dict[str, Any],
        queue: str,
        priority: int,
        run_at: datetime | None,
        max_attempts: int,
        dedupe_key: str | None,
    ) -> uuid.UUID | None:
        """Insert a queued job. Returns None when a queued or running job already has the
        same `dedupe_key` (the partial unique index `jobs_dedupe`)."""
        values: dict[str, Any] = {
            "id": uuid7(),
            "kind": kind,
            "payload": payload,
            "queue": queue,
            "status": "queued",
            "priority": priority,
            "max_attempts": max_attempts,
            "dedupe_key": dedupe_key,
        }
        if run_at is not None:
            values["run_at"] = run_at
        statement = insert(Job).values(**values)
        if dedupe_key is not None:
            statement = statement.on_conflict_do_nothing(
                index_elements=["dedupe_key"],
                index_where=Job.dedupe_key.is_not(None) & Job.status.in_(("queued", "running")),
            )
        result = await self._session.execute(statement.returning(Job.id))
        return result.scalar_one_or_none()

    async def find_pending(self, dedupe_key: str) -> uuid.UUID | None:
        result = await self._session.execute(
            select(Job.id).where(
                Job.dedupe_key == dedupe_key, Job.status.in_(("queued", "running"))
            )
        )
        return result.scalar_one_or_none()

    async def claim(
        self, *, queues: Sequence[str], worker_id: str, now: datetime, visibility: timedelta
    ) -> Job | None:
        """Lock the next ready job (`FOR UPDATE SKIP LOCKED`) and mark it running."""
        candidate = (
            select(Job.id)
            .where(Job.status == "queued", Job.run_at <= now, Job.queue.in_(list(queues)))
            .order_by(Job.priority, Job.run_at)
            .limit(1)
            .with_for_update(skip_locked=True)
            .scalar_subquery()
        )
        result = await self._session.execute(
            update(Job)
            .where(Job.id == candidate)
            .values(
                status="running",
                attempts=Job.attempts + 1,
                locked_by=worker_id,
                locked_until=now + visibility,
            )
            .returning(Job)
        )
        return result.scalar_one_or_none()

    async def finish(
        self, job_id: uuid.UUID, *, status: str, now: datetime, error: str | None
    ) -> None:
        await self._session.execute(
            update(Job)
            .where(Job.id == job_id)
            .values(
                status=status,
                finished_at=now,
                last_error=error,
                locked_by=None,
                locked_until=None,
            )
        )

    async def retry(self, job_id: uuid.UUID, *, run_at: datetime, error: str) -> None:
        await self._session.execute(
            update(Job)
            .where(Job.id == job_id)
            .values(
                status="queued",
                run_at=run_at,
                last_error=error,
                locked_by=None,
                locked_until=None,
            )
        )

    async def extend(self, job_id: uuid.UUID, worker_id: str, locked_until: datetime) -> None:
        await self._session.execute(
            update(Job)
            .where(Job.id == job_id, Job.locked_by == worker_id, Job.status == "running")
            .values(locked_until=locked_until)
        )

    async def requeue_expired(self, now: datetime) -> int:
        """Jobs whose worker died (visibility timeout passed) go back to the queue, or to
        `dead` when they used all their attempts."""
        dead = await self._session.execute(
            update(Job)
            .where(
                Job.status == "running",
                Job.locked_until < now,
                Job.attempts >= Job.max_attempts,
            )
            .values(
                status="dead",
                finished_at=now,
                last_error="worker lost (visibility timeout)",
                locked_by=None,
                locked_until=None,
            )
        )
        requeued = await self._session.execute(
            update(Job)
            .where(Job.status == "running", Job.locked_until < now)
            .values(
                status="queued",
                run_at=now,
                last_error="worker lost (visibility timeout)",
                locked_by=None,
                locked_until=None,
            )
        )
        return int(getattr(dead, "rowcount", 0) or 0) + int(getattr(requeued, "rowcount", 0) or 0)

    async def get(self, job_id: uuid.UUID) -> Job | None:
        return await self._session.get(Job, job_id, populate_existing=True)

    async def list_jobs(self, *, status: str | None, kind: str | None, limit: int) -> Sequence[Job]:
        statement = select(Job)
        if status:
            statement = statement.where(Job.status == status)
        if kind:
            statement = statement.where(Job.kind == kind)
        result = await self._session.execute(statement.order_by(Job.created_at.desc()).limit(limit))
        return result.scalars().all()

    async def last_finished(self, kind: str) -> datetime | None:
        result = await self._session.execute(
            select(func.max(Job.finished_at)).where(Job.kind == kind, Job.status == "succeeded")
        )
        return result.scalar_one_or_none()

    async def last_enqueued(self, kind: str) -> datetime | None:
        result = await self._session.execute(
            select(func.max(Job.created_at)).where(Job.kind == kind)
        )
        return result.scalar_one_or_none()

    async def queue_depth(self) -> int:
        result = await self._session.execute(
            select(func.count()).select_from(Job).where(Job.status == "queued")
        )
        return int(result.scalar_one())

    # --- heartbeats -------------------------------------------------------------------------

    async def beat(
        self,
        *,
        worker_id: str,
        hostname: str,
        started_at: datetime,
        now: datetime,
        info: dict[str, Any],
    ) -> None:
        statement = insert(WorkerHeartbeat).values(
            worker_id=worker_id,
            hostname=hostname,
            started_at=started_at,
            last_beat_at=now,
            info=info,
        )
        await self._session.execute(
            statement.on_conflict_do_update(
                index_elements=["worker_id"],
                set_={"last_beat_at": now, "info": statement.excluded.info},
            )
        )

    async def remove_heartbeat(self, worker_id: str) -> None:
        await self._session.execute(
            delete(WorkerHeartbeat).where(WorkerHeartbeat.worker_id == worker_id)
        )

    async def latest_heartbeat(self) -> WorkerHeartbeat | None:
        result = await self._session.execute(
            select(WorkerHeartbeat).order_by(WorkerHeartbeat.last_beat_at.desc()).limit(1)
        )
        return result.scalar_one_or_none()

    async def prune_heartbeats(self, older_than: datetime) -> None:
        await self._session.execute(
            delete(WorkerHeartbeat).where(WorkerHeartbeat.last_beat_at < older_than)
        )

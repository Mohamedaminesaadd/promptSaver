"""The PostgreSQL job queue: SKIP LOCKED claims, retries with backoff, dedupe, expiry,
the runner's graceful shutdown and the scheduler."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.jobs.queue import JobQueue, PermanentJobError, backoff_delay
from app.jobs.runner import JobRunner
from app.jobs.scheduler import Schedule, Scheduler
from app.models import Job
from tests.conftest import ApiClient
from tests.integration.helpers import database, execute, wait_for

pytestmark = pytest.mark.integration

VISIBILITY = timedelta(minutes=5)


@pytest.fixture
def queue(api: ApiClient) -> JobQueue:
    return JobQueue(database(api))


async def claim(queue: JobQueue, worker: str = "w1") -> Job | None:
    return await queue.claim(worker_id=worker, queues=("default",), visibility=VISIBILITY)


async def test_claims_skip_locked_rows(queue: JobQueue) -> None:
    first = await queue.enqueue("reindex", {"n": 1})
    second = await queue.enqueue("reindex", {"n": 2})
    claimed = await asyncio.gather(*(claim(queue, f"w{i}") for i in range(4)))
    ids = [job.id for job in claimed if job is not None]
    assert sorted(ids) == sorted([first.id, second.id])
    assert len(set(ids)) == 2  # no job handed to two workers
    for job in claimed:
        if job is not None:
            assert job.status == "running"
            assert job.attempts == 1
            assert job.locked_by is not None


async def test_priority_and_run_at(queue: JobQueue) -> None:
    later = await queue.enqueue("reindex", run_at=datetime.now(UTC) + timedelta(hours=1))
    low = await queue.enqueue("reindex", priority=200)
    high = await queue.enqueue("reindex", priority=10)
    assert (await claim(queue)).id == high.id  # type: ignore[union-attr]
    assert (await claim(queue)).id == low.id  # type: ignore[union-attr]
    assert await claim(queue) is None
    assert later.created


async def test_queues_are_separate(queue: JobQueue) -> None:
    await queue.enqueue("trash.purge", queue="maintenance")
    assert await claim(queue) is None
    job = await queue.claim(worker_id="w", queues=("maintenance",), visibility=VISIBILITY)
    assert job is not None


async def test_dedupe_while_pending(queue: JobQueue) -> None:
    a = await queue.enqueue("reindex", dedupe_key="reindex:v")
    b = await queue.enqueue("reindex", dedupe_key="reindex:v")
    assert a.created
    assert not b.created
    assert a.id == b.id
    job = await claim(queue)
    assert job is not None
    running_dup = await queue.enqueue("reindex", dedupe_key="reindex:v")
    assert running_dup.id == a.id
    await queue.succeed(job)
    fresh = await queue.enqueue("reindex", dedupe_key="reindex:v")
    assert fresh.created
    assert fresh.id != a.id


async def test_retry_backoff_then_dead(queue: JobQueue) -> None:
    await queue.enqueue("reindex", max_attempts=2)
    job = await claim(queue)
    assert job is not None
    before = datetime.now(UTC)
    assert await queue.fail(job, "boom") == "queued"
    stored = await queue.get(job.id)
    assert stored is not None
    assert stored.status == "queued"
    assert stored.last_error == "boom"
    assert stored.run_at >= before + timedelta(seconds=29)
    assert await claim(queue) is None  # not due yet

    await execute_due_now(queue, job.id)
    again = await claim(queue)
    assert again is not None
    assert again.attempts == 2
    assert await queue.fail(again, "boom again") == "dead"
    assert (await queue.get(job.id)).status == "dead"  # type: ignore[union-attr]


async def execute_due_now(queue: JobQueue, job_id: Any) -> None:
    async with queue._database.sessionmaker() as session, session.begin():
        job = await session.get(Job, job_id)
        assert job is not None
        job.run_at = datetime.now(UTC) - timedelta(seconds=1)


def test_backoff_is_exponential_and_capped() -> None:
    assert [backoff_delay(n).total_seconds() for n in (1, 2, 3, 4)] == [30, 60, 120, 240]
    assert backoff_delay(50).total_seconds() == 3600


async def test_permanent_failure(queue: JobQueue) -> None:
    await queue.enqueue("reindex")
    job = await claim(queue)
    assert job is not None
    assert await queue.fail(job, "bad payload", permanent=True) == "failed"


async def test_expired_locks_are_requeued(api: ApiClient, queue: JobQueue) -> None:
    await queue.enqueue("reindex")
    job = await claim(queue)
    assert job is not None
    await execute(
        api, "UPDATE jobs SET locked_until = now() - interval '1 second' WHERE id = :id", id=job.id
    )
    assert await queue.requeue_expired() == 1
    assert (await queue.get(job.id)).status == "queued"  # type: ignore[union-attr]


# --- runner -------------------------------------------------------------------------------


async def _run_until(runner: JobRunner, condition: Any, timeout_s: float = 5.0) -> None:
    stop = asyncio.Event()
    task = asyncio.create_task(runner.run(stop))
    try:
        await wait_for(condition, timeout_s=timeout_s)
    finally:
        stop.set()
        await asyncio.wait_for(task, timeout=10)


async def test_runner_executes_and_records_outcomes(queue: JobQueue) -> None:
    calls: list[str] = []

    async def ok(job: Job) -> dict[str, Any]:
        calls.append(str(job.payload["n"]))
        return {"done": True}

    async def broken(job: Job) -> None:
        raise PermanentJobError("cannot work")

    good = await queue.enqueue("reindex", {"n": 1})
    bad = await queue.enqueue("trash.purge", {})
    orphan = await queue.enqueue("backup.snapshot", {})
    runner = JobRunner(queue, {"reindex": ok, "trash.purge": broken}, worker_id="test", poll_s=0.05)

    async def finished() -> bool:
        states = [await queue.get(job.id) for job in (good, bad, orphan)]
        return all(s is not None and s.status != "queued" for s in states)

    await _run_until(runner, finished)
    assert calls == ["1"]
    assert (await queue.get(good.id)).status == "succeeded"  # type: ignore[union-attr]
    failed = await queue.get(bad.id)
    assert failed is not None
    assert failed.status == "failed"
    assert failed.last_error == "cannot work"
    unknown = await queue.get(orphan.id)
    assert unknown is not None
    assert unknown.status == "failed"


async def test_runner_retries_unexpected_errors(queue: JobQueue) -> None:
    async def flaky(job: Job) -> None:
        raise RuntimeError("transient")

    job = await queue.enqueue("reindex")
    runner = JobRunner(queue, {"reindex": flaky}, worker_id="test", poll_s=0.05)

    async def retried() -> bool:
        stored = await queue.get(job.id)
        return stored is not None and stored.last_error is not None

    await _run_until(runner, retried)
    stored = await queue.get(job.id)
    assert stored is not None
    assert stored.status == "queued"
    assert stored.attempts == 1
    assert "RuntimeError: transient" in (stored.last_error or "")


async def test_graceful_shutdown_releases_the_job(queue: JobQueue) -> None:
    started = asyncio.Event()

    async def slow(job: Job) -> None:
        started.set()
        await asyncio.sleep(30)

    job = await queue.enqueue("reindex")
    runner = JobRunner(queue, {"reindex": slow}, worker_id="test", poll_s=0.05, grace_s=0.2)
    stop = asyncio.Event()
    task = asyncio.create_task(runner.run(stop))
    await asyncio.wait_for(started.wait(), timeout=5)
    stop.set()
    await asyncio.wait_for(task, timeout=5)
    stored = await queue.get(job.id)
    assert stored is not None
    assert stored.status == "queued"
    assert stored.attempts == 0  # the interrupted attempt does not count
    assert stored.locked_by is None


# --- scheduler ----------------------------------------------------------------------------


async def test_scheduler_enqueues_due_kinds_once(queue: JobQueue) -> None:
    schedules = [
        Schedule("trash.purge", timedelta(hours=1), 100, run_on_first_start=True),
        Schedule("backup.snapshot", timedelta(hours=24), 100, run_on_first_start=False),
    ]
    scheduler = Scheduler(queue, schedules)
    assert await scheduler.tick() == ["trash.purge"]
    assert await scheduler.tick() == []  # deduplicated and not due again
    later = datetime.now(UTC) + timedelta(hours=25)
    assert sorted(await scheduler.tick(now=later)) == ["backup.snapshot"]
    jobs = await queue.list(status=None, kind=None, limit=10)
    assert sorted(job.kind for job in jobs) == ["backup.snapshot", "trash.purge"]

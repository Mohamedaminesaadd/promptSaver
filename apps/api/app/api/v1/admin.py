"""Owner operations: reindex, job inspection and backups (API_DESIGN.md §5.17).

Long operations run in the worker. These routes only enqueue them (202) or report state.
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Query, status

from app.api.deps import OwnerAccess, ServicesDep
from app.models import Job
from app.schemas.admin import BackupInfo, BackupList, JobAccepted, JobInfo, JobList, JobStatus

router = APIRouter(prefix="/admin", tags=["admin"])


def job_info(job: Job) -> JobInfo:
    return JobInfo(
        id=job.id,
        kind=job.kind,
        queue=job.queue,
        status=job.status,  # type: ignore[arg-type]
        priority=job.priority,
        attempts=job.attempts,
        max_attempts=job.max_attempts,
        run_at=job.run_at,
        created_at=job.created_at,
        finished_at=job.finished_at,
        last_error=job.last_error,
    )


async def _accepted(services: ServicesDep, job_id: uuid.UUID, created: bool) -> JobAccepted:
    job = await services.jobs.get(job_id)
    state = job.status if job is not None else "queued"
    return JobAccepted(job_id=job_id, status=state, created=created)  # type: ignore[arg-type]


@router.post(
    "/reindex",
    name="start_reindex",
    response_model=JobAccepted,
    status_code=status.HTTP_202_ACCEPTED,
)
async def start_reindex(access: OwnerAccess, services: ServicesDep) -> Any:
    """Rebuild every derived table from the Markdown files, in the worker. A reindex that
    is already queued or running is returned instead of starting another."""
    enqueued = await services.jobs.enqueue(
        "reindex",
        {"vault_id": str(access.vault_id)},
        queue="maintenance",
        priority=50,
        dedupe_key=f"reindex:{access.vault_id}",
    )
    return await _accepted(services, enqueued.id, enqueued.created)


@router.get("/jobs", name="list_jobs", response_model=JobList)
async def list_jobs(
    access: OwnerAccess,
    services: ServicesDep,
    status_filter: Annotated[JobStatus | None, Query(alias="status")] = None,
    kind: Annotated[str | None, Query(max_length=64)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> Any:
    """Recent jobs, newest first."""
    jobs = await services.jobs.list(status=status_filter, kind=kind, limit=limit)
    return JobList(items=[job_info(job) for job in jobs])


@router.post(
    "/backups",
    name="start_backup",
    response_model=JobAccepted,
    status_code=status.HTTP_202_ACCEPTED,
)
async def start_backup(access: OwnerAccess, services: ServicesDep) -> Any:
    """Take a snapshot (database dump and vault files) in the worker."""
    enqueued = await services.jobs.enqueue(
        "backup.snapshot", {}, queue="maintenance", priority=60, dedupe_key="backup.snapshot"
    )
    return await _accepted(services, enqueued.id, enqueued.created)


@router.get("/backups", name="list_backups", response_model=BackupList)
async def list_backups(access: OwnerAccess, services: ServicesDep) -> Any:
    """Snapshots in BACKUP_DIR, newest first. Paths are never returned."""
    found = await asyncio.to_thread(services.backups.list_backups)
    return BackupList(
        items=[BackupInfo(name=name, size_bytes=size, created_at=at) for name, size, at in found]
    )

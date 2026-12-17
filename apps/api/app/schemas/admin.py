"""Owner operations: background jobs, reindexing and backups (API_DESIGN.md §5.17)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

JobStatus = Literal["queued", "running", "succeeded", "failed", "dead"]


class JobInfo(BaseModel):
    id: uuid.UUID
    kind: str
    queue: str
    status: JobStatus
    priority: int
    attempts: int
    max_attempts: int
    run_at: datetime
    created_at: datetime
    finished_at: datetime | None
    last_error: str | None


class JobList(BaseModel):
    items: list[JobInfo]


class JobAccepted(BaseModel):
    job_id: uuid.UUID
    status: JobStatus
    created: bool


class BackupInfo(BaseModel):
    name: str
    size_bytes: int
    created_at: datetime


class BackupList(BaseModel):
    items: list[BackupInfo]

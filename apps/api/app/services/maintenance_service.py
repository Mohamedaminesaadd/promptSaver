"""Background maintenance run by the worker (DATABASE_SCHEMA.md §12-§13):
index rebuilds, trash purge, revision thinning and backup snapshots."""

from __future__ import annotations

import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import structlog

from app.core.exceptions import NotFoundError
from app.jobs.queue import PermanentJobError
from app.jobs.runner import Handler
from app.models import Job
from app.repositories.history_repository import HistoryRepository
from app.repositories.identity_repository import IdentityRepository
from app.services.access import EXTERNAL_ACTOR, SYSTEM_ACTOR, VaultAccess
from app.services.backup_service import BackupService
from app.services.vault.context import VaultRuntime
from app.services.vault.reconcile import rebuild_index
from app.services.vault.trash import _purge_entry

log = structlog.get_logger(__name__)

KEEP_ALL_FOR = timedelta(hours=48)
KEEP_HOURLY_FOR = timedelta(days=30)


@dataclass(frozen=True)
class ThinCandidate:
    id: uuid.UUID
    note_id: uuid.UUID
    version: int
    created_at: datetime
    name: str | None


def revisions_to_thin(
    candidates: list[ThinCandidate], latest: dict[uuid.UUID, int], now: datetime
) -> list[uuid.UUID]:
    """Retention: every revision of the last 48 hours, then the newest per hour for 30 days,
    then the newest per day. Named revisions and each note's latest revision are kept."""
    keep_bucket: dict[tuple[uuid.UUID, str], ThinCandidate] = {}
    remove: list[uuid.UUID] = []
    for item in sorted(candidates, key=lambda c: (c.note_id, c.created_at, c.version)):
        if item.created_at >= now - KEEP_ALL_FOR:
            continue
        if item.created_at >= now - KEEP_HOURLY_FOR:
            bucket = item.created_at.astimezone(UTC).strftime("h%Y%m%d%H")
        else:
            bucket = item.created_at.astimezone(UTC).strftime("d%Y%m%d")
        key = (item.note_id, bucket)
        previous = keep_bucket.get(key)
        keep_bucket[key] = item
        if (
            previous is not None
            and previous.name is None
            and latest.get(previous.note_id) != previous.version
        ):
            remove.append(previous.id)
    return remove


class MaintenanceService:
    def __init__(self, runtime: VaultRuntime) -> None:
        self._runtime = runtime
        self._backups = BackupService(runtime.settings, runtime)

    async def _vault_access(self, vault_id: uuid.UUID, *, external: bool = False) -> VaultAccess:
        async with self._runtime.database.sessionmaker() as session:
            vault = await IdentityRepository(session).get_vault(vault_id)
        if vault is None:
            raise PermanentJobError("The vault no longer exists")
        return VaultAccess(vault_id, "owner", EXTERNAL_ACTOR if external else SYSTEM_ACTOR)

    async def all_vault_ids(self) -> list[uuid.UUID]:
        async with self._runtime.database.sessionmaker() as session:
            return [vault.id for vault in await IdentityRepository(session).list_vaults()]

    # --- job handlers -------------------------------------------------------------------------

    async def reindex(self, job: Job) -> dict[str, Any]:
        raw = job.payload.get("vault_id")
        try:
            vault_id = uuid.UUID(str(raw))
        except ValueError:
            raise PermanentJobError("The job has no valid vault_id") from None
        access = await self._vault_access(vault_id, external=True)
        async with self._runtime.write(access) as ctx:
            stats = await rebuild_index(ctx)
        return stats.as_dict()

    async def purge_trash(self, job: Job) -> dict[str, Any]:
        now = datetime.now(UTC)
        async with self._runtime.database.sessionmaker() as session:
            due = await HistoryRepository(session).trash_due(now)
        by_vault: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
        for entry in due:
            by_vault[entry.vault_id].append(entry.id)
        purged = 0
        for vault_id, entry_ids in by_vault.items():
            try:
                access = await self._vault_access(vault_id)
            except PermanentJobError:
                continue
            async with self._runtime.write(access) as ctx:
                for entry_id in entry_ids:
                    active = await ctx.history.get_active_trash_entry(vault_id, entry_id)
                    if active is None:
                        continue
                    await _purge_entry(ctx, active)
                    purged += 1
        return {"purged": purged}

    async def thin_revisions(self, job: Job) -> dict[str, Any]:
        now = datetime.now(UTC)
        async with self._runtime.database.sessionmaker() as session, session.begin():
            history = HistoryRepository(session)
            rows = await history.revision_candidates_for_thinning(now - KEEP_ALL_FOR)
            candidates = [ThinCandidate(*row) for row in rows]
            latest = await history.latest_versions(sorted({c.note_id for c in candidates}))
            remove = revisions_to_thin(candidates, latest, now)
            deleted = await history.delete_revisions(remove)
        return {"deleted": deleted}

    async def backup(self, job: Job) -> dict[str, Any]:
        result = await self._backups.snapshot()
        return {"archive": result.path.name, "size_bytes": result.size_bytes, "files": result.files}

    def handlers(self) -> dict[str, Handler]:
        return {
            "reindex": self.reindex,
            "trash.purge": self.purge_trash,
            "revisions.thin": self.thin_revisions,
            "backup.snapshot": self.backup,
        }


__all__ = ["MaintenanceService", "NotFoundError", "revisions_to_thin"]

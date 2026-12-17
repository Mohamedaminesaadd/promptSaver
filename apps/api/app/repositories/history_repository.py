"""Revisions, the change log, trash entries and sync conflicts (DATABASE_SCHEMA.md §7).
These tables are authoritative: a rebuild of the index never touches them. SQL only."""

from __future__ import annotations

import json
import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import delete, func, literal, select, text, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ids import uuid7
from app.models import ChangeLog, Revision, SyncConflict, TrashEntry

CHANGES_CHANNEL = "promptos_changes"


class HistoryRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # --- locking ----------------------------------------------------------------------------

    async def lock_vault(self, lock_key: int) -> None:
        """Per-vault advisory lock held until the transaction ends."""
        await self._session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": lock_key})

    # --- revisions --------------------------------------------------------------------------

    async def add_revision(
        self,
        *,
        vault_id: uuid.UUID,
        note_id: uuid.UUID,
        version: int,
        revision: str,
        parent_revision: str | None,
        path: str,
        content: str,
        origin: str,
        origin_ref: str | None,
        author_id: uuid.UUID | None,
        device_id: uuid.UUID | None,
    ) -> uuid.UUID:
        revision_id = uuid7()
        await self._session.execute(
            insert(Revision).values(
                id=revision_id,
                vault_id=vault_id,
                note_id=note_id,
                version=version,
                revision=revision,
                parent_revision=parent_revision,
                path=path,
                content=content,
                origin=origin,
                origin_ref=origin_ref,
                author_id=author_id,
                device_id=device_id,
            )
        )
        return revision_id

    async def max_version(self, note_id: uuid.UUID) -> int:
        result = await self._session.execute(
            select(func.coalesce(func.max(Revision.version), 0)).where(Revision.note_id == note_id)
        )
        return int(result.scalar_one())

    async def latest_revision(self, note_id: uuid.UUID) -> Revision | None:
        result = await self._session.execute(
            select(Revision)
            .where(Revision.note_id == note_id)
            .order_by(Revision.version.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def first_revision_time(self, note_id: uuid.UUID) -> datetime | None:
        result = await self._session.execute(
            select(func.min(Revision.created_at)).where(Revision.note_id == note_id)
        )
        return result.scalar_one_or_none()

    async def revision_by_hash(self, note_id: uuid.UUID, revision: str) -> Revision | None:
        result = await self._session.execute(
            select(Revision)
            .where(Revision.note_id == note_id, Revision.revision == revision)
            .order_by(Revision.version.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def get_revision(self, note_id: uuid.UUID, version: int) -> Revision | None:
        result = await self._session.execute(
            select(Revision).where(Revision.note_id == note_id, Revision.version == version)
        )
        return result.scalar_one_or_none()

    async def list_revisions(
        self, note_id: uuid.UUID, *, before_version: int | None, limit: int
    ) -> list[tuple[Revision, int]]:
        """Newest first, with the content size in bytes (content itself is not needed)."""
        statement = select(Revision, func.octet_length(Revision.content)).where(
            Revision.note_id == note_id
        )
        if before_version is not None:
            statement = statement.where(Revision.version < before_version)
        result = await self._session.execute(
            statement.order_by(Revision.version.desc()).limit(limit)
        )
        return [(row[0], int(row[1])) for row in result.all()]

    async def name_revision(self, note_id: uuid.UUID, version: int, name: str | None) -> None:
        await self._session.execute(
            update(Revision)
            .where(Revision.note_id == note_id, Revision.version == version)
            .values(name=name)
        )

    async def note_id_for_path(self, vault_id: uuid.UUID, path: str) -> uuid.UUID | None:
        """Note id of the latest revision written at `path` (id-less files on rebuild)."""
        result = await self._session.execute(
            select(Revision.note_id)
            .where(Revision.vault_id == vault_id, Revision.path == path)
            .order_by(Revision.created_at.desc(), Revision.version.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def revision_candidates_for_thinning(
        self, older_than: datetime
    ) -> list[tuple[uuid.UUID, uuid.UUID, int, datetime, str | None]]:
        """(id, note_id, version, created_at, name) of revisions older than `older_than`."""
        result = await self._session.execute(
            select(
                Revision.id,
                Revision.note_id,
                Revision.version,
                Revision.created_at,
                Revision.name,
            )
            .where(Revision.created_at < older_than)
            .order_by(Revision.note_id, Revision.created_at)
        )
        return [(row[0], row[1], int(row[2]), row[3], row[4]) for row in result.all()]

    async def latest_versions(self, note_ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, int]:
        if not note_ids:
            return {}
        result = await self._session.execute(
            select(Revision.note_id, func.max(Revision.version))
            .where(Revision.note_id.in_(list(note_ids)))
            .group_by(Revision.note_id)
        )
        return {row[0]: int(row[1]) for row in result.all()}

    async def delete_revisions(self, revision_ids: Sequence[uuid.UUID]) -> int:
        if not revision_ids:
            return 0
        result = await self._session.execute(
            delete(Revision).where(Revision.id.in_(list(revision_ids)))
        )
        return int(getattr(result, "rowcount", 0) or 0)

    # --- change log -------------------------------------------------------------------------

    async def add_change(
        self,
        *,
        vault_id: uuid.UUID,
        entity_type: str,
        entity_id: uuid.UUID | None,
        op: str,
        path: str | None,
        old_path: str | None = None,
        revision: str | None = None,
        note_type: str | None = None,
        origin: str,
        origin_ref: str | None = None,
        device_id: uuid.UUID | None = None,
    ) -> int:
        result = await self._session.execute(
            insert(ChangeLog)
            .values(
                vault_id=vault_id,
                entity_type=entity_type,
                entity_id=entity_id,
                op=op,
                path=path,
                old_path=old_path,
                revision=revision,
                note_type=note_type,
                origin=origin,
                origin_ref=origin_ref,
                device_id=device_id,
            )
            .returning(ChangeLog.seq)
        )
        return int(result.scalar_one())

    async def notify_changes(self, vault_id: uuid.UUID, seq: int) -> None:
        """Delivered to LISTEN-ers at commit (and dropped on rollback)."""
        payload = json.dumps({"vault_id": str(vault_id), "seq": seq})
        await self._session.execute(select(func.pg_notify(CHANGES_CHANNEL, literal(payload))))

    async def latest_seq(self, vault_id: uuid.UUID) -> int:
        result = await self._session.execute(
            select(func.coalesce(func.max(ChangeLog.seq), 0)).where(ChangeLog.vault_id == vault_id)
        )
        return int(result.scalar_one())

    # --- trash ------------------------------------------------------------------------------

    async def add_trash_entry(
        self,
        *,
        vault_id: uuid.UUID,
        entity_type: str,
        entity_id: uuid.UUID | None,
        original_path: str,
        trash_path: str,
        deleted_by: uuid.UUID | None,
        purge_after: datetime,
    ) -> TrashEntry:
        entry = TrashEntry(
            id=uuid7(),
            vault_id=vault_id,
            entity_type=entity_type,
            entity_id=entity_id,
            original_path=original_path,
            trash_path=trash_path,
            deleted_by=deleted_by,
            purge_after=purge_after,
        )
        self._session.add(entry)
        await self._session.flush()
        await self._session.refresh(entry)
        return entry

    async def get_active_trash_entry(
        self, vault_id: uuid.UUID, entry_id: uuid.UUID
    ) -> TrashEntry | None:
        result = await self._session.execute(
            select(TrashEntry).where(
                TrashEntry.vault_id == vault_id,
                TrashEntry.id == entry_id,
                TrashEntry.restored_at.is_(None),
                TrashEntry.purged_at.is_(None),
            )
        )
        return result.scalar_one_or_none()

    async def active_trash_for_entity(self, entity_id: uuid.UUID) -> list[TrashEntry]:
        result = await self._session.execute(
            select(TrashEntry).where(
                TrashEntry.entity_id == entity_id,
                TrashEntry.restored_at.is_(None),
                TrashEntry.purged_at.is_(None),
            )
        )
        return list(result.scalars().all())

    async def list_trash(
        self,
        vault_id: uuid.UUID,
        *,
        after: tuple[datetime, uuid.UUID] | None,
        limit: int | None,
    ) -> list[TrashEntry]:
        statement = select(TrashEntry).where(
            TrashEntry.vault_id == vault_id,
            TrashEntry.restored_at.is_(None),
            TrashEntry.purged_at.is_(None),
        )
        if after is not None:
            statement = statement.where(
                tuple_(TrashEntry.deleted_at, TrashEntry.id)
                < tuple_(literal(after[0]), literal(after[1]))
            )
        statement = statement.order_by(TrashEntry.deleted_at.desc(), TrashEntry.id.desc())
        if limit is not None:
            statement = statement.limit(limit)
        result = await self._session.execute(statement)
        return list(result.scalars().all())

    async def trash_due(self, now: datetime) -> list[TrashEntry]:
        result = await self._session.execute(
            select(TrashEntry).where(
                TrashEntry.restored_at.is_(None),
                TrashEntry.purged_at.is_(None),
                TrashEntry.purge_after <= now,
            )
        )
        return list(result.scalars().all())

    async def count_trash(self, vault_id: uuid.UUID) -> int:
        result = await self._session.execute(
            select(func.count())
            .select_from(TrashEntry)
            .where(
                TrashEntry.vault_id == vault_id,
                TrashEntry.restored_at.is_(None),
                TrashEntry.purged_at.is_(None),
            )
        )
        return int(result.scalar_one())

    async def mark_trash(self, entry_id: uuid.UUID, **values: Any) -> None:
        await self._session.execute(
            update(TrashEntry).where(TrashEntry.id == entry_id).values(**values)
        )

    # --- conflicts --------------------------------------------------------------------------

    async def add_conflict(
        self,
        *,
        vault_id: uuid.UUID,
        note_id: uuid.UUID,
        user_id: uuid.UUID,
        device_id: uuid.UUID | None,
        base_revision: str,
        server_revision: str,
        client_content: str,
        client_path: str,
    ) -> uuid.UUID:
        conflict_id = uuid7()
        await self._session.execute(
            insert(SyncConflict).values(
                id=conflict_id,
                vault_id=vault_id,
                note_id=note_id,
                user_id=user_id,
                device_id=device_id,
                base_revision=base_revision,
                server_revision=server_revision,
                client_content=client_content,
                client_path=client_path,
            )
        )
        return conflict_id

    async def count_open_conflicts(self, vault_id: uuid.UUID) -> int:
        result = await self._session.execute(
            select(func.count())
            .select_from(SyncConflict)
            .where(SyncConflict.vault_id == vault_id, SyncConflict.resolved_at.is_(None))
        )
        return int(result.scalar_one())

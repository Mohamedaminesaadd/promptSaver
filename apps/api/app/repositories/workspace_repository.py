"""Reads around one note (backlinks, related notes), the tag tree, and the user's activity
(DATABASE_SCHEMA.md §6, §7 and §11). SQL only. Every query filters by `vault_id`.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models import ActivityEvent, Link, Note, NoteTag, Revision, Tag


class WorkspaceRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # --- links ------------------------------------------------------------------------------

    async def backlinks(self, vault_id: uuid.UUID, note_id: uuid.UUID) -> Sequence[Link]:
        """Links from live notes to `note_id`, grouped by source in path order."""
        result = await self._session.execute(
            select(Link)
            .join(Note, Note.id == Link.source_note_id)
            .where(
                Link.vault_id == vault_id,
                Link.target_note_id == note_id,
                Link.source_note_id != note_id,
                Note.deleted_at.is_(None),
            )
            .order_by(Note.path_key, Link.ordinal)
        )
        return result.scalars().all()

    async def linked_notes(
        self, vault_id: uuid.UUID, note_id: uuid.UUID
    ) -> tuple[set[uuid.UUID], set[uuid.UUID]]:
        """(notes this note links to, notes linking to it), live notes only."""
        outgoing = await self._session.execute(
            select(Link.target_note_id)
            .join(Note, Note.id == Link.target_note_id)
            .where(
                Link.vault_id == vault_id,
                Link.source_note_id == note_id,
                Note.deleted_at.is_(None),
            )
            .distinct()
        )
        incoming = await self._session.execute(
            select(Link.source_note_id)
            .join(Note, Note.id == Link.source_note_id)
            .where(
                Link.vault_id == vault_id,
                Link.target_note_id == note_id,
                Note.deleted_at.is_(None),
            )
            .distinct()
        )
        out_ids = {value for value in outgoing.scalars().all() if value is not None}
        return out_ids - {note_id}, set(incoming.scalars().all()) - {note_id}

    async def co_linked(
        self, vault_id: uuid.UUID, note_id: uuid.UUID, limit: int
    ) -> list[tuple[uuid.UUID, int]]:
        """Notes that link to the same targets as `note_id` (shared outgoing links)."""
        mine = aliased(Link)
        theirs = aliased(Link)
        result = await self._session.execute(
            select(theirs.source_note_id, func.count(func.distinct(theirs.target_note_id)))
            .join(mine, mine.target_note_id == theirs.target_note_id)
            .join(Note, Note.id == theirs.source_note_id)
            .where(
                mine.vault_id == vault_id,
                mine.source_note_id == note_id,
                theirs.vault_id == vault_id,
                theirs.source_note_id != note_id,
                theirs.target_note_id != note_id,
                Note.deleted_at.is_(None),
            )
            .group_by(theirs.source_note_id)
            .order_by(func.count(func.distinct(theirs.target_note_id)).desc())
            .limit(limit)
        )
        return [(row[0], int(row[1])) for row in result.all()]

    # --- tags -------------------------------------------------------------------------------

    async def shared_tags(
        self, vault_id: uuid.UUID, note_id: uuid.UUID, limit: int
    ) -> list[tuple[uuid.UUID, list[str]]]:
        """Live notes sharing at least one tag with `note_id`, most shared first."""
        mine = select(NoteTag.tag_id).where(NoteTag.note_id == note_id).scalar_subquery()
        result = await self._session.execute(
            select(NoteTag.note_id, func.array_agg(func.distinct(Tag.name)))
            .join(Tag, Tag.id == NoteTag.tag_id)
            .join(Note, Note.id == NoteTag.note_id)
            .where(
                Tag.vault_id == vault_id,
                NoteTag.tag_id.in_(mine),
                NoteTag.note_id != note_id,
                Note.deleted_at.is_(None),
            )
            .group_by(NoteTag.note_id)
            .order_by(func.count(func.distinct(Tag.id)).desc())
            .limit(limit)
        )
        return [(row[0], sorted(str(name) for name in row[1])) for row in result.all()]

    async def similar_titles(
        self, vault_id: uuid.UUID, note_id: uuid.UUID, title: str, limit: int
    ) -> list[tuple[uuid.UUID, float]]:
        score = func.similarity(Note.title, title)
        result = await self._session.execute(
            select(Note.id, score)
            .where(
                Note.vault_id == vault_id,
                Note.deleted_at.is_(None),
                Note.id != note_id,
                score > 0.3,
            )
            .order_by(score.desc())
            .limit(limit)
        )
        return [(row[0], float(row[1])) for row in result.all()]

    async def tag_memberships(
        self, vault_id: uuid.UUID, prefix: str | None
    ) -> list[tuple[str, str, uuid.UUID]]:
        """(name, display, note id) for every tag on a live note."""
        statement = (
            select(Tag.name, Tag.display, NoteTag.note_id)
            .join(NoteTag, NoteTag.tag_id == Tag.id)
            .join(Note, Note.id == NoteTag.note_id)
            .where(Tag.vault_id == vault_id, Note.deleted_at.is_(None))
            .distinct()
        )
        if prefix:
            statement = statement.where(Tag.name.startswith(prefix))
        result = await self._session.execute(statement)
        return [(str(row[0]), str(row[1]), row[2]) for row in result.all()]

    # --- activity ---------------------------------------------------------------------------

    def add_event(
        self,
        *,
        vault_id: uuid.UUID,
        user_id: uuid.UUID | None,
        event_type: str,
        entity_type: str | None,
        entity_id: uuid.UUID | None,
        device_id: uuid.UUID | None,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        self._session.add(
            ActivityEvent(
                vault_id=vault_id,
                user_id=user_id,
                event_type=event_type,
                entity_type=entity_type,
                entity_id=entity_id,
                device_id=device_id,
                metadata_=metadata or {},
            )
        )

    async def last_event_at(
        self, vault_id: uuid.UUID, user_id: uuid.UUID, event_type: str, entity_id: uuid.UUID
    ) -> datetime | None:
        return await self._session.scalar(
            select(func.max(ActivityEvent.occurred_at)).where(
                ActivityEvent.vault_id == vault_id,
                ActivityEvent.user_id == user_id,
                ActivityEvent.event_type == event_type,
                ActivityEvent.entity_id == entity_id,
            )
        )

    async def recently_opened(
        self, vault_id: uuid.UUID, user_id: uuid.UUID, limit: int
    ) -> list[tuple[uuid.UUID, datetime]]:
        at = func.max(ActivityEvent.occurred_at)
        result = await self._session.execute(
            select(ActivityEvent.entity_id, at)
            .join(Note, Note.id == ActivityEvent.entity_id)
            .where(
                ActivityEvent.vault_id == vault_id,
                ActivityEvent.user_id == user_id,
                ActivityEvent.event_type == "note.opened",
                Note.vault_id == vault_id,
                Note.deleted_at.is_(None),
            )
            .group_by(ActivityEvent.entity_id)
            .order_by(at.desc())
            .limit(limit)
        )
        return [(row[0], row[1]) for row in result.all() if row[0] is not None]

    async def recently_edited(
        self, vault_id: uuid.UUID, user_id: uuid.UUID, limit: int
    ) -> list[tuple[uuid.UUID, datetime]]:
        at = func.max(Revision.created_at)
        result = await self._session.execute(
            select(Revision.note_id, at)
            .join(Note, Note.id == Revision.note_id)
            .where(
                Revision.vault_id == vault_id,
                Revision.author_id == user_id,
                Note.vault_id == vault_id,
                Note.deleted_at.is_(None),
            )
            .group_by(Revision.note_id)
            .order_by(at.desc())
            .limit(limit)
        )
        return [(row[0], row[1]) for row in result.all()]


__all__ = ["WorkspaceRepository"]

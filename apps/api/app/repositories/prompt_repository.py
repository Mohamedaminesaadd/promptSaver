"""Prompt notes and their usage statistics (DATABASE_SCHEMA.md §6 and §8).

Prompts are rows of `notes` with `type = 'prompt'`; statistics come from
`prompt_executions`, which has no foreign key to `notes` so it survives index rebuilds.
SQL only. Every query filters by `vault_id`.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, Select, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Note, NoteTag, PromptExecution, Tag

PROMPT_TYPE = "prompt"


@dataclass(frozen=True)
class UsageStats:
    copies: int = 0
    exports: int = 0
    executions: int = 0
    last_used_at: datetime | None = None

    @property
    def uses(self) -> int:
        return self.copies + self.exports + self.executions


@dataclass(frozen=True)
class PromptFilter:
    query: str | None = None
    category: str | None = None
    tag: str | None = None  # normalized tag name; nested tags included
    model: str | None = None
    favorite: bool | None = None


def _text_field(name: str) -> ColumnElement[Any]:
    """A frontmatter key as text, only when it holds a string."""
    return case(
        (func.jsonb_typeof(Note.frontmatter[name]) == "string", Note.frontmatter[name].astext),
        else_=None,
    )


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class PromptRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _usage(self, vault_id: uuid.UUID) -> Any:
        return (
            select(
                PromptExecution.prompt_note_id.label("note_id"),
                func.count().filter(PromptExecution.action == "copy").label("copies"),
                func.count().filter(PromptExecution.action == "export").label("exports"),
                func.count().filter(PromptExecution.action == "execute").label("executions"),
                func.count().label("uses"),
                func.max(PromptExecution.created_at).label("last_used_at"),
            )
            .where(PromptExecution.vault_id == vault_id)
            .group_by(PromptExecution.prompt_note_id)
            .subquery()
        )

    def _filtered(self, vault_id: uuid.UUID, filters: PromptFilter) -> Select[Note]:
        statement = select(Note).where(
            Note.vault_id == vault_id, Note.deleted_at.is_(None), Note.type == PROMPT_TYPE
        )
        if filters.query:
            pattern = f"%{_escape_like(filters.query)}%"
            statement = statement.where(
                or_(
                    Note.title.ilike(pattern, escape="\\"),
                    _text_field("description").ilike(pattern, escape="\\"),
                    Note.basename.ilike(pattern, escape="\\"),
                )
            )
        if filters.category is not None:
            statement = statement.where(
                func.lower(_text_field("category")) == filters.category.lower()
            )
        if filters.model is not None:
            statement = statement.where(_text_field("model") == filters.model)
        if filters.favorite is not None:
            statement = statement.where(Note.favorite.is_(filters.favorite))
        if filters.tag:
            tagged = (
                select(NoteTag.note_id)
                .join(Tag, Tag.id == NoteTag.tag_id)
                .where(
                    Tag.vault_id == vault_id,
                    or_(Tag.name == filters.tag, Tag.name.startswith(filters.tag + "/")),
                )
            )
            statement = statement.where(Note.id.in_(tagged))
        return statement

    async def list_prompts(
        self,
        vault_id: uuid.UUID,
        filters: PromptFilter,
        *,
        sort: str,
        offset: int,
        limit: int,
    ) -> list[tuple[Note, UsageStats]]:
        usage = self._usage(vault_id)
        statement = (
            self._filtered(vault_id, filters)
            .add_columns(usage.c.copies, usage.c.exports, usage.c.executions, usage.c.last_used_at)
            .outerjoin(usage, usage.c.note_id == Note.id)
        )
        title = func.lower(Note.title)
        if sort == "-uses":
            order = [func.coalesce(usage.c.uses, 0).desc(), title, Note.id]
        elif sort == "-last_used":
            order = [usage.c.last_used_at.desc().nulls_last(), Note.updated_at.desc(), Note.id]
        elif sort == "-updated_at":
            order = [Note.updated_at.desc(), Note.id]
        else:
            order = [title, Note.title, Note.id]
        result = await self._session.execute(statement.order_by(*order).offset(offset).limit(limit))
        return [
            (
                row[0],
                UsageStats(
                    copies=int(row[1] or 0),
                    exports=int(row[2] or 0),
                    executions=int(row[3] or 0),
                    last_used_at=row[4],
                ),
            )
            for row in result.all()
        ]

    async def usage_for(self, vault_id: uuid.UUID, note_id: uuid.UUID) -> UsageStats:
        result = await self._session.execute(
            select(
                func.count().filter(PromptExecution.action == "copy"),
                func.count().filter(PromptExecution.action == "export"),
                func.count().filter(PromptExecution.action == "execute"),
                func.max(PromptExecution.created_at),
            ).where(PromptExecution.vault_id == vault_id, PromptExecution.prompt_note_id == note_id)
        )
        copies, exports, executions, last_used_at = result.one()
        return UsageStats(int(copies), int(exports), int(executions), last_used_at)

    async def facets(
        self, vault_id: uuid.UUID
    ) -> tuple[list[tuple[str, int]], list[tuple[str, int]], list[tuple[str, int]], int]:
        """(category, count), (tag, count) and (model, count) over live prompts, and the
        number of prompts. Categories compare case-insensitively."""
        live = (
            Note.vault_id == vault_id,
            Note.deleted_at.is_(None),
            Note.type == PROMPT_TYPE,
        )
        category = _text_field("category")
        categories = await self._session.execute(
            select(func.min(category), func.count())
            .where(*live, category.is_not(None), func.length(func.trim(category)) > 0)
            .group_by(func.lower(category))
            .order_by(func.lower(category))
        )
        model = _text_field("model")
        models = await self._session.execute(
            select(model, func.count())
            .where(*live, model.is_not(None), func.length(func.trim(model)) > 0)
            .group_by(model)
            .order_by(model)
        )
        tags = await self._session.execute(
            select(Tag.name, func.count(func.distinct(NoteTag.note_id)))
            .join(NoteTag, NoteTag.tag_id == Tag.id)
            .join(Note, Note.id == NoteTag.note_id)
            .where(Tag.vault_id == vault_id, *live)
            .group_by(Tag.name)
            .order_by(Tag.name)
        )
        total = await self._session.scalar(select(func.count()).select_from(Note).where(*live))
        return (
            [(str(name), int(count)) for name, count in categories.all()],
            [(str(name), int(count)) for name, count in tags.all()],
            [(str(name), int(count)) for name, count in models.all()],
            int(total or 0),
        )

    def add_execution(
        self,
        *,
        execution_id: uuid.UUID,
        vault_id: uuid.UUID,
        note_id: uuid.UUID,
        revision: str,
        user_id: uuid.UUID | None,
        action: str,
        variables: dict[str, Any] | None,
    ) -> None:
        self._session.add(
            PromptExecution(
                id=execution_id,
                vault_id=vault_id,
                prompt_note_id=note_id,
                prompt_revision=revision,
                user_id=user_id,
                action=action,
                variables=variables,
            )
        )


__all__ = ["PROMPT_TYPE", "PromptFilter", "PromptRepository", "UsageStats"]

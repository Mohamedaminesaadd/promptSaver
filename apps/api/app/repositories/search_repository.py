"""Full-text search over the note index (PostgreSQL FTS with the `promptos` configuration).
SQL only: the query text is parsed by `services/search_service.py`."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from functools import reduce
from typing import Any, Literal

from sqlalchemy import ColumnElement, Select, func, literal, literal_column, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Note, NoteTag, Tag
from app.repositories.index_repository import ts_config

HIGHLIGHT_START = "\x02"
HIGHLIGHT_STOP = "\x03"
_TITLE_OPTIONS = f"StartSel={HIGHLIGHT_START}, StopSel={HIGHLIGHT_STOP}, HighlightAll=true"
_CONTENT_OPTIONS = (
    f"StartSel={HIGHLIGHT_START}, StopSel={HIGHLIGHT_STOP}, MaxWords=35, MinWords=15, "
    'MaxFragments=2, FragmentDelimiter=" … "'
)
# ts_headline re-parses the text; cap it so one huge note cannot slow a page down.
_HEADLINE_CHARS = 100_000

# `"char"[]` weight lists for ts_filter: title is A, aliases and tags B, body C.
_TITLE_WEIGHTS: ColumnElement[Any] = literal_column("'{a,b}'")
_CONTENT_WEIGHTS: ColumnElement[Any] = literal_column("'{c}'")

SearchField = Literal["all", "title", "content"]


@dataclass(frozen=True)
class SearchTerms:
    words: Sequence[str] = ()  # prefix-matched words
    phrases: Sequence[str] = ()
    excluded: Sequence[str] = ()  # words or phrases that must not match

    @property
    def empty(self) -> bool:
        return not (self.words or self.phrases)


@dataclass(frozen=True)
class SearchFilters:
    folder: str | None = None  # path key, recursive
    type: str | None = None
    tags: Sequence[str] = ()  # normalized names; children included
    favorite: bool | None = None
    created_from: datetime | None = None
    created_to: datetime | None = None
    updated_from: datetime | None = None
    updated_to: datetime | None = None


@dataclass(frozen=True)
class SearchRow:
    note: Note
    score: float
    title_headline: str | None
    content_headline: str | None


def _quoted(word: str) -> str:
    return "'" + word.replace("\\", "\\\\").replace("'", "''") + "'"


def build_tsquery(terms: SearchTerms) -> ColumnElement[Any] | None:
    """Words match as prefixes (`deco` finds `decorators`), phrases in order, and excluded
    items must not occur. None when there is nothing positive to search for."""
    positives: list[ColumnElement[Any]] = [
        func.to_tsquery(ts_config(), literal(_quoted(word) + ":*")) for word in terms.words
    ]
    positives += [func.phraseto_tsquery(ts_config(), literal(phrase)) for phrase in terms.phrases]
    if not positives:
        return None
    query = reduce(lambda left, right: left.op("&&")(right), positives)
    for item in terms.excluded:
        query = query.op("&&")(func.tsquery_not(func.phraseto_tsquery(ts_config(), literal(item))))
    return query


class SearchRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def search(
        self,
        vault_id: uuid.UUID,
        terms: SearchTerms,
        filters: SearchFilters,
        *,
        field: SearchField,
        offset: int,
        limit: int,
    ) -> list[SearchRow]:
        query = build_tsquery(terms)
        statement: Select[Note, float]
        if query is None:
            statement = select(Note, literal(0.0).label("score"))
        else:
            rank = func.ts_rank_cd(Note.search_vector, query)
            statement = select(Note, rank.label("score")).where(Note.search_vector.op("@@")(query))
            if field == "title":
                statement = statement.where(
                    func.ts_filter(Note.search_vector, _TITLE_WEIGHTS).op("@@")(query)
                )
            elif field == "content":
                statement = statement.where(
                    func.ts_filter(Note.search_vector, _CONTENT_WEIGHTS).op("@@")(query)
                )
        statement = statement.where(Note.vault_id == vault_id, Note.deleted_at.is_(None))
        statement = _apply_filters(statement, vault_id, filters)
        if query is None:
            statement = statement.order_by(Note.updated_at.desc(), Note.id.desc())
        else:
            statement = statement.order_by(
                literal_column("score").desc(), Note.updated_at.desc(), Note.id.desc()
            )
        result = await self._session.execute(statement.offset(offset).limit(limit))
        rows = [(row[0], float(row[1])) for row in result.all()]
        if not rows:
            return []
        headlines: dict[uuid.UUID, tuple[str | None, str | None]] = {}
        if query is not None:
            ids = [note.id for note, _ in rows]
            headline_rows = await self._session.execute(
                select(
                    Note.id,
                    func.ts_headline(ts_config(), Note.title, query, literal(_TITLE_OPTIONS)),
                    func.ts_headline(
                        ts_config(),
                        func.left(Note.plain_text, _HEADLINE_CHARS),
                        query,
                        literal(_CONTENT_OPTIONS),
                    ),
                ).where(Note.id.in_(ids))
            )
            headlines = {row[0]: (row[1], row[2]) for row in headline_rows.all()}
        return [
            SearchRow(
                note=note,
                score=score,
                title_headline=headlines.get(note.id, (None, None))[0],
                content_headline=headlines.get(note.id, (None, None))[1],
            )
            for note, score in rows
        ]


def _apply_filters(
    statement: Select[Note, float], vault_id: uuid.UUID, filters: SearchFilters
) -> Select[Note, float]:
    if filters.folder:
        escaped = filters.folder.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        statement = statement.where(Note.path_key.like(f"{escaped}/%", escape="\\"))
    if filters.type:
        statement = statement.where(Note.type == filters.type)
    if filters.favorite is not None:
        statement = statement.where(Note.favorite.is_(filters.favorite))
    if filters.created_from is not None:
        statement = statement.where(Note.created_at >= filters.created_from)
    if filters.created_to is not None:
        statement = statement.where(Note.created_at <= filters.created_to)
    if filters.updated_from is not None:
        statement = statement.where(Note.updated_at >= filters.updated_from)
    if filters.updated_to is not None:
        statement = statement.where(Note.updated_at <= filters.updated_to)
    for tag in filters.tags:
        tagged = (
            select(NoteTag.note_id)
            .join(Tag, Tag.id == NoteTag.tag_id)
            .where(Tag.vault_id == vault_id, or_(Tag.name == tag, Tag.name.startswith(tag + "/")))
        )
        statement = statement.where(Note.id.in_(tagged))
    return statement

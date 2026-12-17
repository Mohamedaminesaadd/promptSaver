"""The derived vault index (DATABASE_SCHEMA.md §6): notes, folders, aliases, tags, links,
chunks and attachments. Everything here can be rebuilt from the vault files.

SQL only. Every query filters by `vault_id`.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import (
    ColumnElement,
    Select,
    delete,
    exists,
    func,
    literal,
    literal_column,
    or_,
    select,
    tuple_,
    update,
)
from sqlalchemy.dialects.postgresql import REGCONFIG, insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ids import uuid7
from app.models import Attachment, Folder, Link, Note, NoteAlias, NoteChunk, NoteTag, Tag

TS_CONFIG = "promptos"
# to_tsvector fails beyond 1 MB of lexemes; very large notes are indexed by their start.
MAX_VECTOR_CHARS = 250_000


def ts_config() -> ColumnElement[Any]:
    return literal(TS_CONFIG).cast(REGCONFIG)


def to_vector(value: Any) -> ColumnElement[Any]:
    return func.to_tsvector(ts_config(), func.coalesce(value, ""))


def weight(letter: str) -> ColumnElement[Any]:
    """A `"char"` weight literal for setweight (A, B, C or D; never user input)."""
    if letter not in {"A", "B", "C", "D"}:
        raise ValueError(f"Invalid weight {letter!r}")
    return literal_column(f"'{letter}'")


def note_search_vector(title: str, meta: str, body: str) -> ColumnElement[Any]:
    """Title weighted A, aliases and tags B, body C (DATABASE_SCHEMA.md §6)."""
    return (
        func.setweight(to_vector(literal(title)), weight("A"))
        .op("||")(func.setweight(to_vector(literal(meta)), weight("B")))
        .op("||")(func.setweight(to_vector(literal(body[:MAX_VECTOR_CHARS])), weight("C")))
    )


@dataclass(frozen=True)
class NoteRef:
    """The few columns reconciliation compares against the disk."""

    id: uuid.UUID
    path: str
    path_key: str
    revision: str
    size_bytes: int
    file_mtime: datetime
    id_in_file: bool
    deleted_at: datetime | None


@dataclass(frozen=True)
class AttachmentRef:
    id: uuid.UUID
    path: str
    path_key: str
    sha256: str
    size_bytes: int


@dataclass(frozen=True)
class LinkRow:
    id: uuid.UUID
    source_note_id: uuid.UUID
    source_folder: str
    kind: str
    target_key: str
    target_note_id: uuid.UUID | None
    target_attachment_id: uuid.UUID | None


@dataclass(frozen=True)
class NoteListFilter:
    folder: str | None = None  # path key
    recursive: bool = False
    type: str | None = None
    tag: str | None = None  # normalized tag name
    favorite: bool | None = None
    updated_after: datetime | None = None
    updated_before: datetime | None = None


SORT_COLUMNS: Mapping[str, Any] = {
    "updated_at": Note.updated_at,
    "created_at": Note.created_at,
    "title": Note.title,
    "path": Note.path_key,
}


def _within(column: Any, folder_key: str) -> ColumnElement[bool]:
    """`column` is `folder_key` itself or a path inside it (keys are casefolded)."""
    escaped = folder_key.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return or_(column == folder_key, column.like(f"{escaped}/%", escape="\\"))


class IndexRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # --- notes ----------------------------------------------------------------------------

    async def get_note(
        self, vault_id: uuid.UUID, note_id: uuid.UUID, *, include_deleted: bool = False
    ) -> Note | None:
        statement = select(Note).where(Note.vault_id == vault_id, Note.id == note_id)
        if not include_deleted:
            statement = statement.where(Note.deleted_at.is_(None))
        result = await self._session.execute(statement.execution_options(populate_existing=True))
        return result.scalar_one_or_none()

    async def note_exists(self, note_id: uuid.UUID) -> Note | None:
        """Any note with this id, in any vault (ids are global primary keys)."""
        return await self._session.get(Note, note_id, populate_existing=True)

    async def get_live_note_by_key(self, vault_id: uuid.UUID, path_key: str) -> Note | None:
        result = await self._session.execute(
            select(Note)
            .where(Note.vault_id == vault_id, Note.path_key == path_key, Note.deleted_at.is_(None))
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def live_note_refs(
        self, vault_id: uuid.UUID, scope: Iterable[str] | None = None
    ) -> list[NoteRef]:
        statement = select(
            Note.id,
            Note.path,
            Note.path_key,
            Note.revision,
            Note.size_bytes,
            Note.file_mtime,
            Note.id_in_file,
            Note.deleted_at,
        ).where(Note.vault_id == vault_id, Note.deleted_at.is_(None))
        if scope is not None:
            keys = list(scope)
            if not keys:
                return []
            statement = statement.where(or_(*(_within(Note.path_key, key) for key in keys)))
        result = await self._session.execute(statement)
        return [NoteRef(*row) for row in result.all()]

    async def deleted_note_with_revision(
        self, vault_id: uuid.UUID, revision: str
    ) -> uuid.UUID | None:
        result = await self._session.execute(
            select(Note.id)
            .where(
                Note.vault_id == vault_id,
                Note.deleted_at.is_not(None),
                Note.revision == revision,
            )
            .order_by(Note.deleted_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def live_notes_within(self, vault_id: uuid.UUID, folder_key: str) -> list[Note]:
        result = await self._session.execute(
            select(Note)
            .where(
                Note.vault_id == vault_id,
                Note.deleted_at.is_(None),
                Note.path_key.like(_like_prefix(folder_key), escape="\\"),
            )
            .order_by(Note.path_key)
            .execution_options(populate_existing=True)
        )
        return list(result.scalars().all())

    async def insert_note(self, values: Mapping[str, Any]) -> None:
        await self._session.execute(insert(Note).values(**values))

    async def update_note(self, note_id: uuid.UUID, values: Mapping[str, Any]) -> None:
        await self._session.execute(update(Note).where(Note.id == note_id).values(**values))

    async def delete_note_row(self, note_id: uuid.UUID) -> None:
        await self._session.execute(delete(Note).where(Note.id == note_id))

    async def list_notes(
        self,
        vault_id: uuid.UUID,
        filters: NoteListFilter,
        *,
        sort: str,
        descending: bool,
        after: tuple[Any, uuid.UUID] | None,
        limit: int,
    ) -> list[Note]:
        column = SORT_COLUMNS[sort]
        statement: Select[Note] = select(Note).where(
            Note.vault_id == vault_id, Note.deleted_at.is_(None)
        )
        statement = _apply_filters(statement, vault_id, filters)
        if after is not None:
            value, last_id = after
            comparison = (
                tuple_(column, Note.id) < tuple_(literal(value), literal(last_id))
                if descending
                else tuple_(column, Note.id) > tuple_(literal(value), literal(last_id))
            )
            statement = statement.where(comparison)
        order = (column.desc(), Note.id.desc()) if descending else (column.asc(), Note.id.asc())
        result = await self._session.execute(statement.order_by(*order).limit(limit))
        return list(result.scalars().all())

    async def count_notes(self, vault_id: uuid.UUID) -> dict[str, int]:
        result = await self._session.execute(
            select(Note.type, func.count())
            .where(Note.vault_id == vault_id, Note.deleted_at.is_(None))
            .group_by(Note.type)
        )
        return {str(kind): int(count) for kind, count in result.all()}

    async def notes_in_folder(self, vault_id: uuid.UUID, folder: str) -> list[Note]:
        result = await self._session.execute(
            select(Note)
            .where(Note.vault_id == vault_id, Note.deleted_at.is_(None), Note.folder == folder)
            .order_by(func.lower(Note.basename), Note.basename)
        )
        return list(result.scalars().all())

    async def notes_by_ids(self, vault_id: uuid.UUID, ids: Iterable[uuid.UUID]) -> list[Note]:
        id_list = list(ids)
        if not id_list:
            return []
        result = await self._session.execute(
            select(Note).where(
                Note.vault_id == vault_id, Note.id.in_(id_list), Note.deleted_at.is_(None)
            )
        )
        return list(result.scalars().all())

    # --- aliases, tags and chunks -----------------------------------------------------------

    async def replace_aliases(
        self, vault_id: uuid.UUID, note_id: uuid.UUID, aliases: Sequence[tuple[str, str]]
    ) -> None:
        """`aliases` are (alias, alias_key) pairs."""
        await self._session.execute(delete(NoteAlias).where(NoteAlias.note_id == note_id))
        seen: set[str] = set()
        rows = []
        for alias, key in aliases:
            if key in seen:
                continue
            seen.add(key)
            rows.append(
                {"note_id": note_id, "vault_id": vault_id, "alias": alias, "alias_key": key}
            )
        if rows:
            await self._session.execute(insert(NoteAlias), rows)

    async def replace_tags(
        self,
        vault_id: uuid.UUID,
        note_id: uuid.UUID,
        tags: Sequence[tuple[str, str, str]],
    ) -> None:
        """`tags` are (name, display, source) triples."""
        await self._session.execute(delete(NoteTag).where(NoteTag.note_id == note_id))
        if not tags:
            return
        names = {name: display for name, display, _ in reversed(tags)}
        await self._session.execute(
            insert(Tag)
            .values(
                [
                    {"id": uuid7(), "vault_id": vault_id, "name": name, "display": display}
                    for name, display in names.items()
                ]
            )
            .on_conflict_do_nothing(index_elements=["vault_id", "name"])
        )
        result = await self._session.execute(
            select(Tag.name, Tag.id).where(Tag.vault_id == vault_id, Tag.name.in_(list(names)))
        )
        ids = {str(name): tag_id for name, tag_id in result.all()}
        rows = {
            (ids[name], source): {"note_id": note_id, "tag_id": ids[name], "source": source}
            for name, _, source in tags
        }
        await self._session.execute(insert(NoteTag), list(rows.values()))

    async def delete_unused_tags(self, vault_id: uuid.UUID) -> None:
        await self._session.execute(
            delete(Tag).where(
                Tag.vault_id == vault_id,
                ~exists().where(NoteTag.tag_id == Tag.id),
            )
        )

    async def replace_chunks(
        self,
        vault_id: uuid.UUID,
        note_id: uuid.UUID,
        chunks: Sequence[tuple[int, Sequence[str], str, int, str]],
    ) -> None:
        """`chunks` are (ordinal, heading_path, text, token_estimate, content_hash)."""
        await self._session.execute(delete(NoteChunk).where(NoteChunk.note_id == note_id))
        for ordinal, heading_path, chunk_text, tokens, content_hash in chunks:
            await self._session.execute(
                insert(NoteChunk).values(
                    id=uuid7(),
                    note_id=note_id,
                    vault_id=vault_id,
                    ordinal=ordinal,
                    heading_path=list(heading_path),
                    text=chunk_text,
                    token_estimate=tokens,
                    content_hash=content_hash,
                    search_vector=func.setweight(
                        to_vector(literal(" ".join(heading_path))), weight("A")
                    ).op("||")(
                        func.setweight(
                            to_vector(literal(chunk_text[:MAX_VECTOR_CHARS])), weight("C")
                        )
                    ),
                )
            )

    async def tags_for_notes(self, note_ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, list[str]]:
        if not note_ids:
            return {}
        result = await self._session.execute(
            select(NoteTag.note_id, Tag.name)
            .join(Tag, Tag.id == NoteTag.tag_id)
            .where(NoteTag.note_id.in_(list(note_ids)))
            .distinct()
            .order_by(NoteTag.note_id, Tag.name)
        )
        tags: dict[uuid.UUID, list[str]] = {}
        for note_id, name in result.all():
            tags.setdefault(note_id, []).append(str(name))
        return tags

    async def aliases_for_notes(self, note_ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, list[str]]:
        if not note_ids:
            return {}
        result = await self._session.execute(
            select(NoteAlias.note_id, NoteAlias.alias)
            .where(NoteAlias.note_id.in_(list(note_ids)))
            .order_by(NoteAlias.note_id, NoteAlias.alias)
        )
        aliases: dict[uuid.UUID, list[str]] = {}
        for note_id, alias in result.all():
            aliases.setdefault(note_id, []).append(str(alias))
        return aliases

    # --- links ------------------------------------------------------------------------------

    async def replace_links(
        self, vault_id: uuid.UUID, note_id: uuid.UUID, rows: Sequence[Mapping[str, Any]]
    ) -> None:
        await self._session.execute(delete(Link).where(Link.source_note_id == note_id))
        if rows:
            await self._session.execute(
                insert(Link),
                [
                    {"id": uuid7(), "vault_id": vault_id, "source_note_id": note_id, **row}
                    for row in rows
                ],
            )

    async def link_targets(
        self, vault_id: uuid.UUID
    ) -> tuple[
        list[tuple[uuid.UUID, str]],
        list[tuple[uuid.UUID, str]],
        list[tuple[uuid.UUID, str]],
    ]:
        """(note id, path), (note id, alias) and (attachment id, path) for the link index."""
        notes = await self._session.execute(
            select(Note.id, Note.path).where(Note.vault_id == vault_id, Note.deleted_at.is_(None))
        )
        aliases = await self._session.execute(
            select(NoteAlias.note_id, NoteAlias.alias)
            .join(Note, Note.id == NoteAlias.note_id)
            .where(NoteAlias.vault_id == vault_id, Note.deleted_at.is_(None))
        )
        attachments = await self._session.execute(
            select(Attachment.id, Attachment.path).where(
                Attachment.vault_id == vault_id, Attachment.deleted_at.is_(None)
            )
        )
        return (
            [(row[0], str(row[1])) for row in notes.all()],
            [(row[0], str(row[1])) for row in aliases.all()],
            [(row[0], str(row[1])) for row in attachments.all()],
        )

    async def links_to_reresolve(
        self,
        vault_id: uuid.UUID,
        *,
        keys: Iterable[str] = (),
        note_ids: Iterable[uuid.UUID] = (),
        attachment_ids: Iterable[uuid.UUID] = (),
        everything: bool = False,
    ) -> list[LinkRow]:
        conditions: list[ColumnElement[bool]] = []
        key_list, note_list, attachment_list = list(keys), list(note_ids), list(attachment_ids)
        if key_list:
            conditions.append(Link.target_key.in_(key_list))
        if note_list:
            conditions.append(Link.target_note_id.in_(note_list))
        if attachment_list:
            conditions.append(Link.target_attachment_id.in_(attachment_list))
        if not conditions and not everything:
            return []
        statement = (
            select(
                Link.id,
                Link.source_note_id,
                Note.folder,
                Link.kind,
                Link.target_key,
                Link.target_note_id,
                Link.target_attachment_id,
            )
            .join(Note, Note.id == Link.source_note_id)
            .where(Link.vault_id == vault_id, Note.deleted_at.is_(None))
        )
        if not everything:
            statement = statement.where(or_(*conditions))
        result = await self._session.execute(statement)
        return [LinkRow(*row) for row in result.all()]

    async def set_link_target(
        self,
        link_id: uuid.UUID,
        target_note_id: uuid.UUID | None,
        target_attachment_id: uuid.UUID | None,
    ) -> None:
        await self._session.execute(
            update(Link)
            .where(Link.id == link_id)
            .values(target_note_id=target_note_id, target_attachment_id=target_attachment_id)
        )

    async def sources_linking_to(
        self, vault_id: uuid.UUID, note_ids: Iterable[uuid.UUID]
    ) -> list[uuid.UUID]:
        ids = list(note_ids)
        if not ids:
            return []
        result = await self._session.execute(
            select(Link.source_note_id)
            .join(Note, Note.id == Link.source_note_id)
            .where(
                Link.vault_id == vault_id,
                Link.target_note_id.in_(ids),
                Note.deleted_at.is_(None),
            )
            .distinct()
        )
        return list(result.scalars().all())

    async def sources_linking_to_attachments(
        self, vault_id: uuid.UUID, attachment_ids: Iterable[uuid.UUID]
    ) -> list[uuid.UUID]:
        ids = list(attachment_ids)
        if not ids:
            return []
        result = await self._session.execute(
            select(Link.source_note_id)
            .join(Note, Note.id == Link.source_note_id)
            .where(
                Link.vault_id == vault_id,
                Link.target_attachment_id.in_(ids),
                Note.deleted_at.is_(None),
            )
            .distinct()
        )
        return list(result.scalars().all())

    async def outgoing_links(self, note_id: uuid.UUID) -> Sequence[Link]:
        result = await self._session.execute(
            select(Link).where(Link.source_note_id == note_id).order_by(Link.ordinal)
        )
        return result.scalars().all()

    # --- folders ----------------------------------------------------------------------------

    async def ensure_folders(self, vault_id: uuid.UUID, folders: Iterable[tuple[str, str]]) -> None:
        """`folders` are (path, path_key) pairs; parents must be included by the caller."""
        rows = {
            key: {
                "vault_id": vault_id,
                "path": path,
                "path_key": key,
                "parent_path": (path.rsplit("/", 1)[0] if "/" in path else "") if path else None,
            }
            for path, key in folders
        }
        if rows:
            await self._session.execute(
                insert(Folder)
                .values(list(rows.values()))
                .on_conflict_do_update(
                    index_elements=["vault_id", "path_key"],
                    set_={"path": insert(Folder).excluded.path, "indexed_at": func.now()},
                    where=Folder.path != insert(Folder).excluded.path,
                )
            )

    async def folder_keys(self, vault_id: uuid.UUID) -> dict[str, str]:
        result = await self._session.execute(
            select(Folder.path_key, Folder.path).where(Folder.vault_id == vault_id)
        )
        return {str(key): str(path) for key, path in result.all()}

    async def get_folder(self, vault_id: uuid.UUID, path_key: str) -> Folder | None:
        return await self._session.get(Folder, (vault_id, path_key))

    async def delete_folders(self, vault_id: uuid.UUID, keys: Iterable[str]) -> None:
        key_list = [key for key in keys if key != ""]
        if key_list:
            await self._session.execute(
                delete(Folder).where(Folder.vault_id == vault_id, Folder.path_key.in_(key_list))
            )

    async def delete_folders_within(self, vault_id: uuid.UUID, folder_key: str) -> None:
        await self._session.execute(
            delete(Folder).where(Folder.vault_id == vault_id, _within(Folder.path_key, folder_key))
        )

    async def subfolders(self, vault_id: uuid.UUID, parent: str) -> list[str]:
        result = await self._session.execute(
            select(Folder.path)
            .where(Folder.vault_id == vault_id, Folder.parent_path == parent, Folder.path != "")
            .order_by(func.lower(Folder.path), Folder.path)
        )
        return [str(path) for path in result.scalars().all()]

    async def count_folders(self, vault_id: uuid.UUID) -> int:
        result = await self._session.execute(
            select(func.count())
            .select_from(Folder)
            .where(Folder.vault_id == vault_id, Folder.path != "")
        )
        return int(result.scalar_one())

    # --- attachments ------------------------------------------------------------------------

    async def get_attachment(
        self, vault_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> Attachment | None:
        result = await self._session.execute(
            select(Attachment)
            .where(
                Attachment.vault_id == vault_id,
                Attachment.id == attachment_id,
                Attachment.deleted_at.is_(None),
            )
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def get_attachment_by_key(self, vault_id: uuid.UUID, path_key: str) -> Attachment | None:
        result = await self._session.execute(
            select(Attachment).where(
                Attachment.vault_id == vault_id,
                Attachment.path_key == path_key,
                Attachment.deleted_at.is_(None),
            )
        )
        return result.scalar_one_or_none()

    async def attachment_refs(
        self, vault_id: uuid.UUID, scope: Iterable[str] | None = None
    ) -> list[AttachmentRef]:
        statement = select(
            Attachment.id,
            Attachment.path,
            Attachment.path_key,
            Attachment.sha256,
            Attachment.size_bytes,
        ).where(Attachment.vault_id == vault_id, Attachment.deleted_at.is_(None))
        if scope is not None:
            keys = list(scope)
            if not keys:
                return []
            statement = statement.where(or_(*(_within(Attachment.path_key, key) for key in keys)))
        result = await self._session.execute(statement)
        return [AttachmentRef(*row) for row in result.all()]

    async def attachments_within(self, vault_id: uuid.UUID, folder_key: str) -> list[Attachment]:
        result = await self._session.execute(
            select(Attachment)
            .where(
                Attachment.vault_id == vault_id,
                Attachment.deleted_at.is_(None),
                Attachment.path_key.like(_like_prefix(folder_key), escape="\\"),
            )
            .execution_options(populate_existing=True)
        )
        return list(result.scalars().all())

    async def insert_attachment(self, values: Mapping[str, Any]) -> None:
        await self._session.execute(insert(Attachment).values(**values))

    async def update_attachment(self, attachment_id: uuid.UUID, values: Mapping[str, Any]) -> None:
        await self._session.execute(
            update(Attachment).where(Attachment.id == attachment_id).values(**values)
        )

    async def delete_attachment_row(self, attachment_id: uuid.UUID) -> None:
        await self._session.execute(delete(Attachment).where(Attachment.id == attachment_id))

    async def list_attachments(
        self,
        vault_id: uuid.UUID,
        *,
        folder_key: str | None,
        mime_prefix: str | None,
        after: tuple[str, uuid.UUID] | None,
        limit: int,
    ) -> list[Attachment]:
        statement = select(Attachment).where(
            Attachment.vault_id == vault_id, Attachment.deleted_at.is_(None)
        )
        if folder_key is not None:
            statement = statement.where(_within(Attachment.path_key, folder_key))
        if mime_prefix:
            statement = statement.where(Attachment.mime_type.startswith(mime_prefix))
        if after is not None:
            statement = statement.where(
                tuple_(Attachment.path_key, Attachment.id)
                > tuple_(literal(after[0]), literal(after[1]))
            )
        result = await self._session.execute(
            statement.order_by(Attachment.path_key, Attachment.id).limit(limit)
        )
        return list(result.scalars().all())

    async def attachment_totals(self, vault_id: uuid.UUID) -> tuple[int, int]:
        result = await self._session.execute(
            select(func.count(), func.coalesce(func.sum(Attachment.size_bytes), 0)).where(
                Attachment.vault_id == vault_id, Attachment.deleted_at.is_(None)
            )
        )
        count, total = result.one()
        return int(count), int(total)

    async def note_bytes(self, vault_id: uuid.UUID) -> int:
        result = await self._session.execute(
            select(func.coalesce(func.sum(Note.size_bytes), 0)).where(
                Note.vault_id == vault_id, Note.deleted_at.is_(None)
            )
        )
        return int(result.scalar_one())

    async def last_indexed_at(self, vault_id: uuid.UUID) -> datetime | None:
        result = await self._session.execute(
            select(func.max(Note.indexed_at)).where(Note.vault_id == vault_id)
        )
        return result.scalar_one_or_none()

    async def attachments_in_folder(self, vault_id: uuid.UUID, folder_key: str) -> list[Attachment]:
        """Attachments directly inside a folder (not in its subfolders)."""
        statement = select(Attachment).where(
            Attachment.vault_id == vault_id, Attachment.deleted_at.is_(None)
        )
        if folder_key:
            prefix = _like_prefix(folder_key)
            statement = statement.where(
                Attachment.path_key.like(prefix, escape="\\"),
                ~Attachment.path_key.like(prefix + "/%", escape="\\"),
            )
        else:
            statement = statement.where(~Attachment.path_key.contains("/"))
        result = await self._session.execute(statement.order_by(Attachment.path_key))
        return list(result.scalars().all())

    async def notes_in_folders(self, vault_id: uuid.UUID, folders: Iterable[str]) -> list[Note]:
        names = list(folders)
        if not names:
            return []
        result = await self._session.execute(
            select(Note)
            .where(Note.vault_id == vault_id, Note.deleted_at.is_(None), Note.folder.in_(names))
            .order_by(func.lower(Note.basename), Note.basename)
        )
        return list(result.scalars().all())

    async def tombstoned_attachments_within(
        self, vault_id: uuid.UUID, folder_key: str
    ) -> list[Attachment]:
        result = await self._session.execute(
            select(Attachment).where(
                Attachment.vault_id == vault_id,
                Attachment.deleted_at.is_not(None),
                Attachment.path_key.like(_like_prefix(folder_key), escape="\\"),
            )
        )
        return list(result.scalars().all())

    async def get_attachment_any(
        self, vault_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> Attachment | None:
        result = await self._session.execute(
            select(Attachment)
            .where(Attachment.vault_id == vault_id, Attachment.id == attachment_id)
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def delete_tombstones_within(self, vault_id: uuid.UUID, folder_key: str) -> None:
        """Remove index rows of deleted notes and attachments that were inside a folder."""
        prefix = _like_prefix(folder_key)
        await self._session.execute(
            delete(Note).where(
                Note.vault_id == vault_id,
                Note.deleted_at.is_not(None),
                Note.path_key.like(prefix, escape="\\"),
            )
        )
        await self._session.execute(
            delete(Attachment).where(
                Attachment.vault_id == vault_id,
                Attachment.deleted_at.is_not(None),
                Attachment.path_key.like(prefix, escape="\\"),
            )
        )

    async def mark_deleted_within(
        self, vault_id: uuid.UUID, folder_key: str, now: datetime
    ) -> None:
        prefix = _like_prefix(folder_key)
        await self._session.execute(
            update(Note)
            .where(
                Note.vault_id == vault_id,
                Note.deleted_at.is_(None),
                Note.path_key.like(prefix, escape="\\"),
            )
            .values(deleted_at=now)
        )
        await self._session.execute(
            update(Attachment)
            .where(
                Attachment.vault_id == vault_id,
                Attachment.deleted_at.is_(None),
                Attachment.path_key.like(prefix, escape="\\"),
            )
            .values(deleted_at=now)
        )

    async def suggest_notes(self, vault_id: uuid.UUID, text: str, limit: int) -> list[Note]:
        """Notes whose title or filename looks like `text` (pg_trgm similarity)."""
        score = func.greatest(
            func.similarity(Note.title, text), func.similarity(Note.basename, text)
        )
        result = await self._session.execute(
            select(Note)
            .where(Note.vault_id == vault_id, Note.deleted_at.is_(None), score > 0.2)
            .order_by(score.desc(), Note.path_key)
            .limit(limit)
        )
        return list(result.scalars().all())

    # --- rebuild ----------------------------------------------------------------------------

    async def clear_index(self, vault_id: uuid.UUID) -> None:
        """Delete every derived row of a vault (cascades to aliases, tags, links, chunks)."""
        await self._session.execute(delete(Note).where(Note.vault_id == vault_id))
        await self._session.execute(delete(Attachment).where(Attachment.vault_id == vault_id))
        await self._session.execute(delete(Tag).where(Tag.vault_id == vault_id))
        await self._session.execute(delete(Folder).where(Folder.vault_id == vault_id))


def _like_prefix(folder_key: str) -> str:
    escaped = folder_key.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"{escaped}/%"


def _apply_filters(
    statement: Select[Note], vault_id: uuid.UUID, filters: NoteListFilter
) -> Select[Note]:
    if filters.folder is not None:
        if filters.recursive:
            if filters.folder:
                statement = statement.where(
                    Note.path_key.like(_like_prefix(filters.folder), escape="\\")
                )
        elif filters.folder:
            prefix = _like_prefix(filters.folder)
            statement = statement.where(
                Note.path_key.like(prefix, escape="\\"),
                ~Note.path_key.like(prefix + "/%", escape="\\"),
            )
        else:
            statement = statement.where(~Note.path_key.contains("/"))
    if filters.type:
        statement = statement.where(Note.type == filters.type)
    if filters.favorite is not None:
        statement = statement.where(Note.favorite.is_(filters.favorite))
    if filters.updated_after is not None:
        statement = statement.where(Note.updated_at > filters.updated_after)
    if filters.updated_before is not None:
        statement = statement.where(Note.updated_at < filters.updated_before)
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


__all__ = [
    "MAX_VECTOR_CHARS",
    "SORT_COLUMNS",
    "TS_CONFIG",
    "AttachmentRef",
    "IndexRepository",
    "LinkRow",
    "NoteListFilter",
    "NoteRef",
    "note_search_vector",
    "to_vector",
    "ts_config",
]

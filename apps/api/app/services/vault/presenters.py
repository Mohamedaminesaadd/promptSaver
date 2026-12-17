"""Index rows → API representations (API_DESIGN.md §3)."""

from __future__ import annotations

from collections.abc import Sequence

from app.markdown.parser import decode_note
from app.models import Attachment, Revision, TrashEntry
from app.models import Note as NoteRow
from app.repositories.index_repository import IndexRepository
from app.schemas.vault import (
    AttachmentInfo,
    HeadingInfo,
    Note,
    NoteSummary,
    OutgoingLink,
    RevisionInfo,
    TrashItem,
)
from app.services.vault.context import ReadContext
from app.services.vault.indexer import parse_for
from app.vault.exceptions import VaultEntryNotFoundError
from app.vault.path import VaultPath


def summary(note: NoteRow, tags: Sequence[str], aliases: Sequence[str]) -> NoteSummary:
    return NoteSummary(
        id=note.id,
        path=note.path,
        title=note.title,
        type=note.type,  # type: ignore[arg-type]
        tags=list(tags),
        aliases=list(aliases),
        favorite=note.favorite,
        revision=note.revision,
        version=note.version,
        word_count=note.word_count,
        excerpt=note.excerpt,
        created_at=note.created_at,
        updated_at=note.updated_at,
    )


async def summaries(index: IndexRepository, notes: Sequence[NoteRow]) -> list[NoteSummary]:
    ids = [note.id for note in notes]
    tags = await index.tags_for_notes(ids)
    aliases = await index.aliases_for_notes(ids)
    return [summary(note, tags.get(note.id, []), aliases.get(note.id, [])) for note in notes]


async def note_detail(ctx: ReadContext, note: NoteRow) -> Note:
    """The full note, read from its file (the source of truth). `revision` is the hash of
    the bytes returned, so it is always the right `base_revision` for the next write."""
    path = VaultPath.from_disk(note.path)
    try:
        data, info = await ctx.io(ctx.storage.read_bytes, path)
    except VaultEntryNotFoundError:
        raise VaultEntryNotFoundError("The note's file no longer exists") from None
    try:
        text, _ = decode_note(data)
    except UnicodeDecodeError:
        text = data.decode("utf-8", errors="replace").removeprefix("﻿")
    parsed = parse_for(path, text)
    base = (await summaries(ctx.index, [note]))[0]
    links = await ctx.index.outgoing_links(note.id)
    return Note(
        **base.model_dump(exclude={"revision"}),
        revision=info.sha256 or note.revision,
        content=text,
        frontmatter=parsed.frontmatter,
        frontmatter_error=parsed.frontmatter_error,
        body_offset=parsed.body_offset,
        outgoing_links=[
            OutgoingLink(
                kind=link.kind,  # type: ignore[arg-type]
                target_raw=link.target_raw,
                target_note_id=link.target_note_id,
                target_attachment_id=link.target_attachment_id,
                fragment=link.fragment,
                display_text=link.display_text,
                line=link.line,
                resolved=link.target_note_id is not None or link.target_attachment_id is not None,
            )
            for link in links
        ],
        headings=[
            HeadingInfo(level=item.level, text=item.text, anchor=item.anchor, line=item.line)
            for item in parsed.headings
        ],
    )


def attachment_info(attachment: Attachment) -> AttachmentInfo:
    return AttachmentInfo(
        id=attachment.id,
        path=attachment.path,
        mime_type=attachment.mime_type,
        size_bytes=attachment.size_bytes,
        sha256=attachment.sha256,
        created_at=attachment.created_at,
    )


def trash_item(entry: TrashEntry) -> TrashItem:
    return TrashItem(
        id=entry.id,
        entity_type=entry.entity_type,  # type: ignore[arg-type]
        entity_id=entry.entity_id,
        original_path=entry.original_path,
        deleted_at=entry.deleted_at,
        deleted_by=entry.deleted_by,
        purge_after=entry.purge_after,
    )


def revision_info(revision: Revision, size: int) -> RevisionInfo:
    return RevisionInfo(
        version=revision.version,
        revision=revision.revision,
        parent_revision=revision.parent_revision,
        path=revision.path,
        origin=revision.origin,  # type: ignore[arg-type]
        origin_ref=revision.origin_ref,
        author_id=revision.author_id,
        device_id=revision.device_id,
        name=revision.name,
        size=size,
        created_at=revision.created_at,
    )

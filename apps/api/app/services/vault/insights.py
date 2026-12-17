"""Reads around a note: backlinks with context, related notes, recent files, tag tree.

Line numbers stored in `links.line` are 1-based lines of the whole file, so the context of
a backlink is read from the source file (the source of truth), never from a copy.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field

from app.core.exceptions import NotFoundError
from app.markdown.parser import decode_note
from app.models import Link
from app.models import Note as NoteRow
from app.repositories.workspace_repository import WorkspaceRepository
from app.schemas.workspace import (
    Backlink,
    BacklinkList,
    BacklinkReference,
    RelatedList,
    RelatedNote,
    RelatedReason,
    TagNode,
    TagTree,
)
from app.services.vault.context import ReadContext
from app.services.vault.presenters import summaries
from app.vault.exceptions import VaultEntryNotFoundError
from app.vault.path import VaultPath

MAX_BACKLINK_SOURCES = 100
MAX_CONTEXT = 240
CANDIDATES = 50

# Weights of each signal in the related score.
W_SHARED_TAG = 3.0
W_DIRECT_LINK = 2.5
W_CO_LINK = 1.5
W_TITLE = 2.0


def context_line(lines: Sequence[str], line: int, needle: str) -> str:
    """The source line around `needle`, at most MAX_CONTEXT characters."""
    if not 1 <= line <= len(lines):
        return ""
    text = lines[line - 1].strip()
    if len(text) <= MAX_CONTEXT:
        return text
    at = text.find(needle) if needle else -1
    start = max(0, (at if at >= 0 else 0) - MAX_CONTEXT // 3)
    end = min(len(text), start + MAX_CONTEXT)
    start = max(0, end - MAX_CONTEXT)
    return ("…" if start else "") + text[start:end].strip() + ("…" if end < len(text) else "")


async def _source_lines(ctx: ReadContext, note: NoteRow) -> list[str]:
    try:
        data, _ = await ctx.io(ctx.storage.read_bytes, VaultPath.from_disk(note.path))
    except VaultEntryNotFoundError:
        return []
    try:
        text, _ = decode_note(data)
    except UnicodeDecodeError:
        text = data.decode("utf-8", errors="replace")
    return text.splitlines()


async def _live_note(ctx: ReadContext, note_id: uuid.UUID) -> NoteRow:
    note = await ctx.index.get_note(ctx.vault.id, note_id)
    if note is None:
        raise NotFoundError("The note does not exist")
    return note


async def backlinks(ctx: ReadContext, note_id: uuid.UUID) -> BacklinkList:
    await _live_note(ctx, note_id)
    rows = await WorkspaceRepository(ctx.session).backlinks(ctx.vault.id, note_id)
    grouped: dict[uuid.UUID, list[Link]] = {}
    for link in rows:
        grouped.setdefault(link.source_note_id, []).append(link)
    source_ids = list(grouped)[:MAX_BACKLINK_SOURCES]
    notes = {note.id: note for note in await ctx.index.notes_by_ids(ctx.vault.id, source_ids)}
    ordered = [notes[source_id] for source_id in source_ids if source_id in notes]
    items: list[Backlink] = []
    for note, note_summary in zip(ordered, await summaries(ctx.index, ordered), strict=True):
        lines = await _source_lines(ctx, note)
        items.append(
            Backlink(
                note=note_summary,
                references=[
                    BacklinkReference(
                        kind=link.kind,  # type: ignore[arg-type]
                        line=link.line,
                        context=context_line(lines, link.line, link.target_raw),
                        display_text=link.display_text,
                        fragment=link.fragment,
                    )
                    for link in grouped[note.id]
                ],
            )
        )
    return BacklinkList(items=items, total=len(grouped))


@dataclass
class _Candidate:
    score: float = 0.0
    reasons: list[RelatedReason] = field(default_factory=list)
    shared_tags: list[str] = field(default_factory=list)

    def add(self, reason: RelatedReason, points: float) -> None:
        self.score += points
        if reason not in self.reasons:
            self.reasons.append(reason)


async def related(ctx: ReadContext, note_id: uuid.UUID, limit: int) -> RelatedList:
    """Shared tags, direct links both ways, co-links and similar titles, scored together."""
    note = await _live_note(ctx, note_id)
    repo = WorkspaceRepository(ctx.session)
    candidates: dict[uuid.UUID, _Candidate] = {}

    def candidate(other: uuid.UUID) -> _Candidate:
        return candidates.setdefault(other, _Candidate())

    for other, tags in await repo.shared_tags(ctx.vault.id, note_id, CANDIDATES):
        entry = candidate(other)
        entry.shared_tags = tags
        entry.add("shared_tags", W_SHARED_TAG * len(tags))
    outgoing, incoming = await repo.linked_notes(ctx.vault.id, note_id)
    for other in outgoing:
        candidate(other).add("links_to", W_DIRECT_LINK)
    for other in incoming:
        candidate(other).add("linked_from", W_DIRECT_LINK)
    for other, shared in await repo.co_linked(ctx.vault.id, note_id, CANDIDATES):
        candidate(other).add("co_linked", W_CO_LINK * shared)
    for other, similarity in await repo.similar_titles(
        ctx.vault.id, note_id, note.title, CANDIDATES
    ):
        candidate(other).add("similar_title", W_TITLE * similarity)

    best = sorted(candidates.items(), key=lambda item: (-item[1].score, str(item[0])))[:limit]
    rows = {row.id: row for row in await ctx.index.notes_by_ids(ctx.vault.id, [i for i, _ in best])}
    ordered = [rows[other] for other, _ in best if other in rows]
    return RelatedList(
        items=[
            RelatedNote(
                note=item,
                score=round(candidates[item.id].score, 3),
                reasons=candidates[item.id].reasons,
                shared_tags=candidates[item.id].shared_tags,
            )
            for item in await summaries(ctx.index, ordered)
        ]
    )


def tag_tree(memberships: Sequence[tuple[str, str, uuid.UUID]]) -> TagTree:
    """Nested tags (`a/b/c`) as a tree. A node counts the distinct notes tagged with it
    or with any tag below it; intermediate nodes exist even if no note uses them alone."""
    notes: dict[str, set[uuid.UUID]] = {}
    displays: dict[str, str] = {}
    for name, display, note_id in memberships:
        parts = name.split("/")
        shown = display.split("/")
        for depth in range(1, len(parts) + 1):
            key = "/".join(parts[:depth])
            notes.setdefault(key, set()).add(note_id)
            if key not in displays or depth == len(parts):
                displays[key] = shown[depth - 1] if len(shown) == len(parts) else parts[depth - 1]

    children: dict[str, list[str]] = {}
    for key in sorted(notes):
        children.setdefault(key.rsplit("/", 1)[0] if "/" in key else "", []).append(key)

    def build(parent: str) -> list[TagNode]:
        return [
            TagNode(name=key, display=displays[key], count=len(notes[key]), children=build(key))
            for key in children.get(parent, [])
        ]

    return TagTree(items=build(""))


__all__ = ["backlinks", "context_line", "related", "tag_tree"]

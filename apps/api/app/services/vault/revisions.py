"""Note history (API_DESIGN.md §5.5): list, read, diff, restore and name revisions."""

from __future__ import annotations

import difflib
import uuid

from app.core.exceptions import NotFoundError
from app.models import Note as NoteRow
from app.models import Revision
from app.schemas.vault import DiffOp, RevisionDiff
from app.services.vault.context import ReadContext, WriteContext
from app.services.vault.notes import _prepare, live_note, stamp, write_note
from app.services.vault.reconcile import read_note_file
from app.vault.path import VaultPath

_DIFF_CONTEXT = 3


async def note_for_history(ctx: ReadContext, note_id: uuid.UUID) -> NoteRow:
    """History stays readable while a note is in the trash."""
    note = await ctx.index.get_note(ctx.vault.id, note_id, include_deleted=True)
    if note is None:
        raise NotFoundError("The note does not exist")
    return note


async def revision(ctx: ReadContext, note_id: uuid.UUID, version: int) -> Revision:
    await note_for_history(ctx, note_id)
    found = await ctx.history.get_revision(note_id, version)
    if found is None:
        raise NotFoundError("This version does not exist")
    return found


async def diff(
    ctx: ReadContext, note_id: uuid.UUID, from_version: int, to_version: int | None
) -> RevisionDiff:
    note = await note_for_history(ctx, note_id)
    old = await revision(ctx, note_id, from_version)
    if to_version is None:
        loaded = None
        if note.deleted_at is None:
            try:
                data, _ = await ctx.io(ctx.storage.read_bytes, VaultPath.from_disk(note.path))
                loaded = data.decode("utf-8", errors="replace").removeprefix("﻿")
            except NotFoundError:
                loaded = None
        if loaded is None:
            latest = await ctx.history.latest_revision(note_id)
            loaded = latest.content if latest else ""
        new_text, new_label = loaded, "current"
    else:
        new = await revision(ctx, note_id, to_version)
        new_text, new_label = new.content, f"v{new.version}"
    old_lines = old.content.splitlines(keepends=True)
    new_lines = new_text.splitlines(keepends=True)
    unified = "".join(
        difflib.unified_diff(
            old_lines, new_lines, fromfile=f"v{old.version}", tofile=new_label, n=_DIFF_CONTEXT
        )
    )
    matcher = difflib.SequenceMatcher(a=old_lines, b=new_lines, autojunk=False)
    ops = [
        DiffOp(op=tag, from_start=i1, from_end=i2, to_start=j1, to_end=j2)
        for tag, i1, i2, j1, j2 in matcher.get_opcodes()
    ]
    return RevisionDiff(from_version=from_version, to_version=to_version, unified=unified, ops=ops)


async def restore_revision(
    ctx: WriteContext, note_id: uuid.UUID, version: int, base_revision: str
) -> NoteRow | None:
    """Write an old version as a new revision (origin `restore`). None on conflict."""
    await live_note(ctx, note_id)
    old = await ctx.history.get_revision(note_id, version)
    if old is None:
        raise NotFoundError("This version does not exist")
    current = await _prepare(ctx, note_id, base_revision, client_content=None)
    if current is None:
        return None
    loaded = await read_note_file(ctx, VaultPath.from_disk(current.path))
    if loaded is None:
        raise NotFoundError("The note's file no longer exists")
    text, bom, _ = loaded
    if old.content == text:
        return current
    with ctx.acting_as("restore", f"version {version}"):
        await write_note(
            ctx,
            note_id=current.id,
            path=VaultPath.from_disk(current.path),
            text=stamp(ctx, old.content, current.id),
            bom=bom,
            existing=current,
            expected=current.revision,
            op="update",
        )
    return await live_note(ctx, note_id)


async def name_revision(
    ctx: WriteContext, note_id: uuid.UUID, version: int, name: str | None
) -> Revision:
    note = await ctx.index.get_note(ctx.vault_id, note_id, include_deleted=True)
    if note is None:
        raise NotFoundError("The note does not exist")
    found = await ctx.history.get_revision(note_id, version)
    if found is None:
        raise NotFoundError("This version does not exist")
    cleaned = name.strip() if name else None
    await ctx.history.name_revision(note_id, version, cleaned or None)
    found.name = cleaned or None
    return found

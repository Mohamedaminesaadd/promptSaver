"""Note writes (ARCHITECTURE.md §8.2): create, update, metadata, move, duplicate, delete.

Each function runs inside a locked `WriteContext`. The order is always: check the file on
disk against the index (ingesting outside edits first), compare `base_revision`, write the
file atomically, update the index, add the revision and the change-log row.
"""

from __future__ import annotations

import json
import re
import unicodedata
import uuid
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from app.core.exceptions import (
    ConflictError,
    InvalidFrontmatterError,
    NotFoundError,
    RevisionConflictError,
    ValidationAppError,
)
from app.core.ids import parse_uuid, uuid7
from app.markdown.frontmatter import FrontmatterEditError, parse_frontmatter, set_values
from app.markdown.links import Candidate, LinkIndex
from app.markdown.parser import encode_note, parse_note
from app.markdown.rewrite import LinkEdit, rewrite_links
from app.markdown.templates import render_template
from app.models import Attachment, TrashEntry
from app.models import Note as NoteRow
from app.services.vault.context import WriteContext
from app.services.vault.indexer import (
    IndexedNote,
    attachment_keys,
    ensure_folder_rows,
    note_keys,
    parse_for,
    relink,
    resolve_target,
    upsert_note_row,
    write_links,
)
from app.services.vault.presenters import note_detail
from app.services.vault.reconcile import read_note_file, sync_note_with_disk
from app.vault.exceptions import InvalidPathError, VaultPathExistsError
from app.vault.path import MARKDOWN_SUFFIX, VaultPath, path_key
from app.vault.storage import WalkResult

_TITLE_UNSAFE = re.compile(r'[\\/:*?"<>|#^\[\]\x00-\x1f\x7f]')
_PROTECTED_KEYS = frozenset({"id"})


# --- paths ---------------------------------------------------------------------------------


def note_path(raw: str) -> VaultPath:
    """Validate a note path from the client; `.md` is added when there is no extension."""
    path = VaultPath.parse(raw)
    if path.is_markdown:
        return path
    if path.suffix:
        raise InvalidPathError("Notes must have the .md extension")
    return path.with_name(path.name + MARKDOWN_SUFFIX)


def path_for_title(folder: VaultPath, title: str) -> VaultPath:
    """A filename from a title: characters not allowed in paths become spaces."""
    name = _TITLE_UNSAFE.sub(" ", unicodedata.normalize("NFC", title))
    name = " ".join(name.split()).lstrip(".").rstrip(" .")[:200].rstrip(" .") or "Untitled"
    try:
        return folder.child(name + MARKDOWN_SUFFIX)
    except InvalidPathError:
        return folder.child("Untitled" + MARKDOWN_SUFFIX)


async def free_path(ctx: WriteContext, path: VaultPath) -> VaultPath:
    """`path`, or `Name 2.md`, `Name 3.md`… when the name is taken (in any letter case)."""
    candidate = path
    counter = 2
    extension = path.name[len(path.stem) :]
    while await ctx.io(ctx.storage.exists_ignore_case, candidate):
        candidate = path.with_name(f"{path.stem} {counter}{extension}")
        counter += 1
    return candidate


# --- content helpers -----------------------------------------------------------------------


def _now_stamp(now: datetime) -> datetime:
    return now.replace(microsecond=0)


def stamp(
    ctx: WriteContext,
    text: str,
    note_id: uuid.UUID,
    *,
    values: Mapping[str, Any] | None = None,
    remove: Iterable[str] = (),
) -> str:
    """Ensure `id` and stamp `updated` (API_DESIGN.md §6), plus explicit changes. Invalid
    frontmatter is never rewritten: without explicit changes the text is kept as is."""
    updates: dict[str, Any] = dict(values or {})
    if ctx.settings.write_ids_to_frontmatter:
        frontmatter, _ = parse_frontmatter(text)
        if parse_uuid(frontmatter.data.get("id")) != note_id:
            updates["id"] = str(note_id)
    updates["updated"] = _now_stamp(ctx.now)
    try:
        return set_values(text, updates, remove=remove)
    except FrontmatterEditError as exc:
        if values or list(remove):
            raise InvalidFrontmatterError(
                "The frontmatter is not valid YAML; fix it in the text before editing properties"
            ) from exc
        return text


def split_bom(content: str) -> tuple[str, bool]:
    if content.startswith("﻿"):
        return content[1:], True
    return content, False


async def write_note(
    ctx: WriteContext,
    *,
    note_id: uuid.UUID,
    path: VaultPath,
    text: str,
    bom: bool,
    existing: NoteRow | None,
    expected: str | None,
    op: str,
    origin_ref: str | None = None,
    extra_keys: Iterable[str] = (),
    links_resolved_later: bool = False,
) -> IndexedNote:
    """Steps 7-11 of the write pipeline for one note."""
    info = await ctx.io(
        ctx.storage.write_atomic, path, encode_note(text, bom=bom), expected_sha256=expected
    )
    version = await ctx.history.max_version(note_id) + 1
    parsed = parse_for(path, text)
    indexed = await upsert_note_row(
        ctx,
        note_id=note_id,
        path=path,
        text=text,
        info=info,
        existing=existing,
        version=version,
        id_in_file=parsed.file_id == note_id,
        created_fallback=ctx.now,
        parsed=parsed,
    )
    await ctx.add_revision(
        note_id=note_id,
        version=version,
        revision=indexed.revision,
        parent_revision=existing.revision if existing else None,
        path=path.value,
        content=text,
        origin_ref=origin_ref,
    )
    await ctx.change(
        entity_type="note",
        entity_id=note_id,
        op=op,
        path=path.value,
        revision=indexed.revision,
        note_type=parsed.type,
        origin_ref=origin_ref,
    )
    if not links_resolved_later:
        await write_links(ctx, [indexed])
        await relink(
            ctx, keys=note_keys(path.value, parsed.aliases) | set(extra_keys), note_ids=[note_id]
        )
        await ctx.index.delete_unused_tags(ctx.vault_id)
    return indexed


async def live_note(ctx: WriteContext, note_id: uuid.UUID) -> NoteRow:
    note = await ctx.index.get_note(ctx.vault_id, note_id)
    if note is None:
        raise NotFoundError("The note does not exist")
    return note


async def _conflict(
    ctx: WriteContext,
    note: NoteRow | None,
    *,
    base_revision: str,
    client_content: str | None,
    client_path: str,
    original_id: uuid.UUID,
) -> None:
    """Save the losing content and report 409 after the transaction commits."""
    conflict_id: uuid.UUID | None = None
    if client_content is not None and ctx.actor.user_id is not None:
        conflict_id = await ctx.history.add_conflict(
            vault_id=ctx.vault_id,
            note_id=original_id,
            user_id=ctx.actor.user_id,
            device_id=ctx.actor.device_id,
            base_revision=base_revision,
            server_revision=note.revision if note else "deleted",
            client_content=client_content,
            client_path=client_path,
        )
    current = await note_detail(ctx, note) if note is not None else None
    ctx.deferred_error = RevisionConflictError(
        "The note changed since you loaded it. Your version was kept as a conflict copy.",
        extra={
            "conflict_id": conflict_id,
            "base_revision": base_revision,
            "current": current.model_dump(mode="json") if current else None,
            "merge_suggestion": None,
        },
    )


async def _prepare(
    ctx: WriteContext,
    note_id: uuid.UUID,
    base_revision: str,
    *,
    client_content: str | None,
) -> NoteRow | None:
    """Steps 4-6: sync with disk, compare base_revision. None means a conflict was
    recorded (the caller returns without writing)."""
    note = await live_note(ctx, note_id)
    current = await sync_note_with_disk(ctx, note)
    if current is None or current.revision != base_revision:
        await _conflict(
            ctx,
            current,
            base_revision=base_revision,
            client_content=client_content,
            client_path=note.path,
            original_id=note.id,
        )
        return None
    return current


# --- create ------------------------------------------------------------------------------


@dataclass(frozen=True)
class CreateResult:
    note: NoteRow
    created: bool


async def create_note(
    ctx: WriteContext,
    *,
    note_id: uuid.UUID | None,
    path: VaultPath,
    content: str | None,
    title: str | None,
    frontmatter: Mapping[str, Any] | None,
    template: NoteRow | None,
    rename_on_conflict: bool,
) -> CreateResult:
    if note_id is not None:
        found = await ctx.index.note_exists(note_id)
        if found is not None:
            if found.vault_id == ctx.vault_id and found.deleted_at is None:
                return CreateResult(found, created=False)
            raise ConflictError("A note with this id already exists")
    new_id = note_id or uuid7()
    if rename_on_conflict:
        path = await free_path(ctx, path)
    elif await ctx.io(ctx.storage.exists_ignore_case, path):
        raise VaultPathExistsError("A note or folder already exists at this path")
    now = _now_stamp(ctx.now)
    display_title = (title or "").strip() or path.stem
    bom = False
    if content is not None:
        text, bom = split_bom(content)
        text = stamp(ctx, text, new_id, values=frontmatter)
    elif template is not None:
        template_text = await _template_text(ctx, template)
        rendered = render_template(template_text, title=display_title, now=now)
        data, _ = parse_frontmatter(rendered)
        note_type = data.data.get("note_type")
        values: dict[str, Any] = {"created": now, **dict(frontmatter or {})}
        values["type"] = note_type if isinstance(note_type, str) and note_type else "note"
        if display_title != path.stem and "title" not in data.data:
            values["title"] = display_title
        text = stamp(ctx, rendered, new_id, values=values, remove=["note_type"])
    else:
        values = {
            "id": str(new_id),
            "title": display_title,
            "created": now,
            "updated": now,
            "type": "note",
            **dict(frontmatter or {}),
        }
        text = stamp(ctx, "", new_id, values=values)
    if len(text) > 10 * 1024 * 1024:
        raise ValidationAppError("The note is larger than 10 MB")
    await write_note(
        ctx,
        note_id=new_id,
        path=path,
        text=text,
        bom=bom,
        existing=None,
        expected=None,
        op="create",
    )
    return CreateResult(await live_note(ctx, new_id), created=True)


async def _template_text(ctx: WriteContext, template: NoteRow) -> str:
    loaded = await read_note_file(ctx, VaultPath.from_disk(template.path))
    if loaded is None:
        raise NotFoundError("The template file no longer exists")
    return loaded[0]


# --- update ------------------------------------------------------------------------------


async def update_note(
    ctx: WriteContext, note_id: uuid.UUID, content: str, base_revision: str
) -> NoteRow | None:
    """None: a revision conflict was recorded and is raised after the commit."""
    text, client_bom = split_bom(content)
    current = await _prepare(ctx, note_id, base_revision, client_content=text)
    if current is None:
        return None
    loaded = await read_note_file(ctx, VaultPath.from_disk(current.path))
    if loaded is None:
        raise NotFoundError("The note's file no longer exists")
    old_text, bom, _ = loaded
    if text == old_text:
        return current
    await write_note(
        ctx,
        note_id=current.id,
        path=VaultPath.from_disk(current.path),
        text=stamp(ctx, text, current.id),
        bom=bom or client_bom,
        existing=current,
        expected=current.revision,
        op="update",
        extra_keys=note_keys(current.path, []),
    )
    return await live_note(ctx, note_id)


def _merge_patch(target: Any, patch: Any) -> Any:
    """RFC 7396 JSON Merge Patch."""
    if not isinstance(patch, dict):
        return patch
    result = dict(target) if isinstance(target, dict) else {}
    for key, value in patch.items():
        if value is None:
            result.pop(key, None)
        else:
            result[key] = _merge_patch(result.get(key), value)
    return result


async def patch_metadata(
    ctx: WriteContext, note_id: uuid.UUID, patch: Mapping[str, Any], base_revision: str
) -> NoteRow | None:
    blocked = _PROTECTED_KEYS & set(patch)
    if blocked:
        raise ValidationAppError(f"The {', '.join(sorted(blocked))} property cannot be changed")
    note = await live_note(ctx, note_id)
    client_content = await _patched_base(ctx, note, patch, base_revision)
    current = await _prepare(ctx, note_id, base_revision, client_content=client_content)
    if current is None:
        return None
    loaded = await read_note_file(ctx, VaultPath.from_disk(current.path))
    if loaded is None:
        raise NotFoundError("The note's file no longer exists")
    text, bom, _ = loaded
    frontmatter, _ = parse_frontmatter(text)
    if frontmatter.error:
        raise InvalidFrontmatterError("The frontmatter is not valid YAML; fix it in the text first")
    values: dict[str, Any] = {}
    remove: list[str] = []
    for key, value in patch.items():
        if value is None:
            remove.append(key)
        else:
            values[key] = _merge_patch(frontmatter.data.get(key), value)
    new_text = stamp(ctx, text, current.id, values=values, remove=remove)
    await write_note(
        ctx,
        note_id=current.id,
        path=VaultPath.from_disk(current.path),
        text=new_text,
        bom=bom,
        existing=current,
        expected=current.revision,
        op="update",
    )
    return await live_note(ctx, note_id)


async def _patched_base(
    ctx: WriteContext, note: NoteRow, patch: Mapping[str, Any], base_revision: str
) -> str:
    """What the client would have written: the patch applied to its base revision."""
    base = await ctx.history.revision_by_hash(note.id, base_revision)
    if base is not None:
        try:
            values = {key: value for key, value in patch.items() if value is not None}
            remove = [key for key, value in patch.items() if value is None]
            return set_values(base.content, values, remove=remove)
        except FrontmatterEditError:
            pass
    return json.dumps({"metadata_patch": patch}, ensure_ascii=False, default=str)


# --- move and rename -------------------------------------------------------------------------


@dataclass
class MovedNote:
    row: NoteRow
    old: VaultPath
    new: VaultPath


@dataclass
class MovedAttachment:
    row: Attachment
    old: VaultPath
    new: VaultPath


def _candidates_by_id(links: LinkIndex) -> dict[uuid.UUID, tuple[Candidate, bool]]:
    found: dict[uuid.UUID, tuple[Candidate, bool]] = {}
    for candidate in links.by_path.values():
        found[candidate.id] = (candidate, True)
    for candidate in links.attachments_by_path.values():
        found[candidate.id] = (candidate, False)
    return found


def link_edits(
    text: str,
    *,
    basename: str,
    old_folder: VaultPath,
    new_folder: VaultPath,
    old_links: LinkIndex,
    new_links: LinkIndex,
    new_targets: dict[uuid.UUID, tuple[Candidate, bool]],
) -> list[LinkEdit]:
    """Links whose text no longer reaches the note or attachment it reached before the move,
    with the shortest link text (or relative path) that reaches it now."""
    before = parse_note(text, basename=basename, folder=old_folder.value)
    after = parse_note(text, basename=basename, folder=new_folder.value)
    edits: list[LinkEdit] = []
    for old_ref, new_ref in zip(before.links, after.links, strict=False):
        old_target = resolve_target(old_links, old_ref.kind, old_ref.target_key, old_folder.key)
        if old_target == (None, None):
            continue
        new_target = resolve_target(new_links, new_ref.kind, new_ref.target_key, new_folder.key)
        if new_target == old_target:
            continue
        target_id = old_target[0] or old_target[1]
        if target_id is None or target_id not in new_targets:
            continue
        candidate, is_note = new_targets[target_id]
        if old_ref.kind == "markdown":
            edits.append(LinkEdit(old_ref, candidate.path))
        elif is_note:
            edits.append(LinkEdit(old_ref, new_links.shortest_note_link(candidate)))
        else:
            edits.append(LinkEdit(old_ref, new_links.shortest_attachment_link(candidate)))
    return edits


async def apply_move(
    ctx: WriteContext,
    *,
    source: VaultPath,
    target: VaultPath,
    notes: list[MovedNote],
    attachments: list[MovedAttachment],
    update_links: bool,
    rename_title: bool = False,
    folder_walk: WalkResult | None = None,
) -> list[tuple[uuid.UUID, str]]:
    """Move a file or folder on disk and everything the index knows about it, rewriting
    links in other notes when `update_links` is set. Returns the notes rewritten for links."""
    old_links = await ctx.link_index()
    moved_ids = {item.row.id for item in notes}
    sources: dict[uuid.UUID, NoteRow] = {}
    if update_links:
        source_ids = set(await ctx.index.sources_linking_to(ctx.vault_id, moved_ids))
        source_ids |= set(
            await ctx.index.sources_linking_to_attachments(
                ctx.vault_id, [item.row.id for item in attachments]
            )
        )
        for row in await ctx.index.notes_by_ids(ctx.vault_id, source_ids - moved_ids):
            sources[row.id] = row

    await ctx.io(ctx.storage.move, source, target)

    for moved_attachment in attachments:
        item_a = moved_attachment
        await ctx.index.update_attachment(
            item_a.row.id,
            {
                "path": item_a.new.value,
                "path_key": item_a.new.key,
                "filename_key": path_key(item_a.new.name),
            },
        )
        await ctx.change(
            entity_type="attachment",
            entity_id=item_a.row.id,
            op="move",
            path=item_a.new.value,
            old_path=item_a.old.value,
        )
    for item in notes:
        await ctx.index.update_note(
            item.row.id,
            {
                "path": item.new.value,
                "path_key": item.new.key,
                "folder": item.new.parent.value,
                "basename": item.new.stem,
                "basename_key": path_key(item.new.stem),
            },
        )
    if folder_walk is not None:
        await ctx.index.delete_folders_within(ctx.vault_id, source.key)
        await ctx.index.ensure_folders(
            ctx.vault_id,
            [(target.value, target.key)] + [(f.value, f.key) for f in folder_walk.folders],
        )
    await ensure_folder_rows(ctx, target.parent)
    ctx.invalidate_links()
    new_links = await ctx.link_index()
    new_targets = _candidates_by_id(new_links)

    rewritten: list[tuple[uuid.UUID, str]] = []
    indexed: list[IndexedNote] = []
    work: list[tuple[NoteRow, VaultPath, VaultPath, bool]] = [
        (item.row, item.old, item.new, True) for item in notes
    ] + [
        (row, VaultPath.from_disk(row.path), VaultPath.from_disk(row.path), False)
        for row in sources.values()
    ]
    for row, old_path, new_path, moved in work:
        loaded = await read_note_file(ctx, new_path)
        if loaded is None:
            continue
        text, bom, info = loaded
        new_text = text
        if update_links:
            edits = link_edits(
                text,
                basename=new_path.stem,
                old_folder=old_path.parent,
                new_folder=new_path.parent,
                old_links=old_links,
                new_links=new_links,
                new_targets=new_targets,
            )
            new_text = rewrite_links(
                text, edits, source_folder=old_path.parent.value, new_folder=new_path.parent.value
            )
        values: dict[str, Any] = {}
        if moved and rename_title and old_path.stem != new_path.stem:
            frontmatter, _ = parse_frontmatter(new_text)
            if frontmatter.data.get("title") == old_path.stem:
                values["title"] = new_path.stem
        if values or new_text != text:
            final = stamp(ctx, new_text, row.id, values=values or None)
            reason = (
                f"rename: {old_path.value} → {new_path.value}"
                if moved
                else f"link update: {source.value} → {target.value}"
            )
            indexed.append(
                await write_note(
                    ctx,
                    note_id=row.id,
                    path=new_path,
                    text=final,
                    bom=bom,
                    existing=row,
                    expected=info.sha256,
                    op="update",
                    origin_ref=reason,
                    links_resolved_later=True,
                )
            )
            if not moved:
                rewritten.append((row.id, new_path.value))
        elif moved:
            indexed.append(
                await upsert_note_row(
                    ctx,
                    note_id=row.id,
                    path=new_path,
                    text=text,
                    info=info,
                    existing=row,
                    version=row.version,
                    id_in_file=row.id_in_file,
                )
            )
        if moved:
            await ctx.change(
                entity_type="note",
                entity_id=row.id,
                op="move",
                path=new_path.value,
                old_path=old_path.value,
                revision=row.revision,
                note_type=row.type,
            )
    if folder_walk is not None:
        await ctx.change(
            entity_type="folder",
            entity_id=None,
            op="move",
            path=target.value,
            old_path=source.value,
        )
    if indexed:
        await write_links(ctx, indexed)
    keys: set[str] = set()
    for moved_note in notes:
        keys |= note_keys(moved_note.old.value) | note_keys(moved_note.new.value)
    for attachment in attachments:
        keys |= attachment_keys(attachment.old.value) | attachment_keys(attachment.new.value)
    await relink(
        ctx,
        keys=keys,
        note_ids=moved_ids,
        attachment_ids=[entry.row.id for entry in attachments],
    )
    await ctx.index.delete_unused_tags(ctx.vault_id)
    return rewritten


def update_links_default(ctx: WriteContext, requested: bool | None) -> bool:
    if requested is not None:
        return requested
    setting = ctx.vault.settings.get("update_links") if ctx.vault.settings else None
    return setting if isinstance(setting, bool) else True


async def move_note(
    ctx: WriteContext,
    note_id: uuid.UUID,
    new_path: VaultPath,
    base_revision: str,
    update_links: bool | None,
) -> tuple[NoteRow, list[tuple[uuid.UUID, str]]] | None:
    current = await _prepare(ctx, note_id, base_revision, client_content=None)
    if current is None:
        return None
    old_path = VaultPath.from_disk(current.path)
    if new_path.value == old_path.value:
        return current, []
    if new_path.key != old_path.key and await ctx.io(ctx.storage.exists_ignore_case, new_path):
        raise VaultPathExistsError("A note or folder already exists at the new path")
    rewritten = await apply_move(
        ctx,
        source=old_path,
        target=new_path,
        notes=[MovedNote(current, old_path, new_path)],
        attachments=[],
        update_links=update_links_default(ctx, update_links),
        rename_title=True,
    )
    return await live_note(ctx, note_id), rewritten


# --- duplicate and delete --------------------------------------------------------------------


async def duplicate_note(
    ctx: WriteContext, note_id: uuid.UUID, new_path: VaultPath | None
) -> NoteRow:
    note = await live_note(ctx, note_id)
    current = await sync_note_with_disk(ctx, note)
    if current is None:
        raise NotFoundError("The note's file no longer exists")
    loaded = await read_note_file(ctx, VaultPath.from_disk(current.path))
    if loaded is None:
        raise NotFoundError("The note's file no longer exists")
    text, bom, _ = loaded
    source = VaultPath.from_disk(current.path)
    if new_path is None:
        target = await free_path(ctx, source.with_name(f"{source.stem} copy{MARKDOWN_SUFFIX}"))
    else:
        target = new_path
        if await ctx.io(ctx.storage.exists_ignore_case, target):
            raise VaultPathExistsError("A note or folder already exists at this path")
    copy_id = uuid7()
    now = _now_stamp(ctx.now)
    frontmatter, _ = parse_frontmatter(text)
    values: dict[str, Any] = {}
    if frontmatter.present and not frontmatter.error:
        values["created"] = now
    try:
        copy_text = stamp(ctx, text, copy_id, values=values)
    except InvalidFrontmatterError:
        copy_text = text
    await write_note(
        ctx,
        note_id=copy_id,
        path=target,
        text=copy_text,
        bom=bom,
        existing=None,
        expected=None,
        op="create",
        origin_ref=f"duplicate of {current.path}",
    )
    return await live_note(ctx, copy_id)


def purge_after(ctx: WriteContext) -> datetime:
    setting = ctx.vault.settings.get("trash_retention_days") if ctx.vault.settings else None
    days = (
        setting if isinstance(setting, int) and setting > 0 else ctx.settings.trash_retention_days
    )
    return ctx.now + timedelta(days=days)


async def delete_note(
    ctx: WriteContext, note_id: uuid.UUID, base_revision: str | None
) -> TrashEntry | None:
    note = await live_note(ctx, note_id)
    current = await sync_note_with_disk(ctx, note)
    if current is None:
        raise NotFoundError("The note's file no longer exists")
    if base_revision is not None and base_revision != current.revision:
        await _conflict(
            ctx,
            current,
            base_revision=base_revision,
            client_content=None,
            client_path=current.path,
            original_id=current.id,
        )
        return None
    path = VaultPath.from_disk(current.path)
    trash_path = await ctx.io(ctx.storage.move_to_trash, path)
    await ctx.index.update_note(current.id, {"deleted_at": ctx.now})
    entry = await ctx.history.add_trash_entry(
        vault_id=ctx.vault_id,
        entity_type="note",
        entity_id=current.id,
        original_path=current.path,
        trash_path=trash_path.value,
        deleted_by=ctx.actor.user_id,
        purge_after=purge_after(ctx),
    )
    await ctx.change(
        entity_type="note",
        entity_id=current.id,
        op="delete",
        path=current.path,
        revision=current.revision,
        note_type=current.type,
    )
    ctx.invalidate_links()
    await relink(ctx, note_ids=[current.id])
    return entry

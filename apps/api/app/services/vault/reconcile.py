"""Bring the index in line with the files on disk (ARCHITECTURE.md §8.5).

Used for startup reconciliation, watcher batches, the periodic rescan, full rebuilds and
setup imports. Changes found here go through the same indexing, revision and change-log
path as web writes, with the caller's origin (`external`, `import`, `restore`…).

Identity is kept across moves: a file that appears elsewhere is matched to a vanished note
by its frontmatter `id`, else by identical content (sha256). Deleted files leave a
tombstone (`deleted_at`) so the note revives with its history if the file comes back.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field

import structlog

from app.core.ids import uuid7
from app.markdown.parser import ParsedNote, decode_note
from app.models import Note
from app.repositories.index_repository import NoteRef
from app.services.vault.context import WriteContext, mtime_datetime
from app.services.vault.indexer import (
    IndexedNote,
    attachment_keys,
    note_keys,
    parse_for,
    relink,
    upsert_note_row,
    write_links,
)
from app.vault.exceptions import InvalidPathError, UnsafePathError, VaultEntryNotFoundError
from app.vault.filetypes import mime_for_path
from app.vault.path import VaultPath, path_key
from app.vault.scanner import VaultSnapshot, scan_paths, scan_vault
from app.vault.storage import FileInfo, WalkEntry

log = structlog.get_logger(__name__)


@dataclass
class ReconcileStats:
    created: int = 0
    updated: int = 0
    moved: int = 0
    deleted: int = 0
    revived: int = 0
    unchanged: int = 0
    attachments_changed: int = 0
    folders_changed: int = 0
    skipped: list[tuple[str, str]] = field(default_factory=list)

    @property
    def changed(self) -> int:
        return (
            self.created
            + self.updated
            + self.moved
            + self.deleted
            + self.revived
            + self.attachments_changed
            + self.folders_changed
        )

    def as_dict(self) -> dict[str, int]:
        return {
            "created": self.created,
            "updated": self.updated,
            "moved": self.moved,
            "deleted": self.deleted,
            "revived": self.revived,
            "unchanged": self.unchanged,
            "attachments_changed": self.attachments_changed,
            "folders_changed": self.folders_changed,
            "skipped": len(self.skipped),
        }


@dataclass(frozen=True)
class DiskNote:
    path: VaultPath
    text: str
    bom: bool
    info: FileInfo
    parsed: ParsedNote

    @property
    def sha(self) -> str:
        return self.info.sha256 or ""


async def read_note_file(ctx: WriteContext, path: VaultPath) -> tuple[str, bool, FileInfo] | None:
    """(text without BOM, had BOM, file info), or None when the file is gone."""
    try:
        data, info = await ctx.io(ctx.storage.read_bytes, path)
    except VaultEntryNotFoundError:
        return None
    text, bom = decode_note(data)
    return text, bom, info


async def _load_disk_note(
    ctx: WriteContext, path: VaultPath, stats: ReconcileStats
) -> DiskNote | None:
    try:
        loaded = await read_note_file(ctx, path)
    except UnicodeDecodeError:
        stats.skipped.append((path.value, "not valid UTF-8"))
        return None
    except UnsafePathError:
        stats.skipped.append((path.value, "symbolic link"))
        return None
    if loaded is None:
        return None
    text, bom, info = loaded
    return DiskNote(path, text, bom, info, parse_for(path, text))


async def _record(
    ctx: WriteContext,
    *,
    disk: DiskNote,
    note_id: uuid.UUID,
    existing: Note | None,
    id_in_file: bool,
    op: str,
    old_path: str | None = None,
) -> IndexedNote:
    """Index a file found on disk; add a revision when its content is new for this note."""
    latest = await ctx.history.latest_revision(note_id)
    version = latest.version if latest else 0
    new_content = latest is None or latest.revision != disk.sha
    if new_content:
        version += 1
    created_fallback = await ctx.history.first_revision_time(note_id) if latest else None
    indexed = await upsert_note_row(
        ctx,
        note_id=note_id,
        path=disk.path,
        text=disk.text,
        info=disk.info,
        existing=existing,
        version=max(version, 1),
        id_in_file=id_in_file,
        created_fallback=created_fallback,
        parsed=disk.parsed,
    )
    if new_content:
        await ctx.add_revision(
            note_id=note_id,
            version=version,
            revision=disk.sha,
            parent_revision=latest.revision if latest else None,
            path=disk.path.value,
            content=disk.text,
        )
    if op == "move":
        await ctx.change(
            entity_type="note",
            entity_id=note_id,
            op="move",
            path=disk.path.value,
            old_path=old_path,
            revision=disk.sha,
            note_type=disk.parsed.type,
        )
        if new_content:
            await ctx.change(
                entity_type="note",
                entity_id=note_id,
                op="update",
                path=disk.path.value,
                revision=disk.sha,
                note_type=disk.parsed.type,
            )
    elif op != "none" and (new_content or op in {"create", "restore"}):
        await ctx.change(
            entity_type="note",
            entity_id=note_id,
            op=op,
            path=disk.path.value,
            revision=disk.sha,
            note_type=disk.parsed.type,
        )
    return indexed


async def reconcile(
    ctx: WriteContext,
    snapshot: VaultSnapshot,
    *,
    hints: dict[str, uuid.UUID] | None = None,
    full_relink: bool = False,
) -> ReconcileStats:
    """Apply what `snapshot` shows to the index, inside the caller's locked transaction.
    `hints` maps path keys to the note id a file there should get (trash restores)."""
    stats = ReconcileStats(skipped=list(snapshot.skipped))
    hints = hints or {}
    relink_keys: set[str] = set()
    relink_notes: set[uuid.UUID] = set()
    relink_attachments: set[uuid.UUID] = set()

    await _reconcile_folders(ctx, snapshot, stats)

    rows = await ctx.index.live_note_refs(ctx.vault_id, snapshot.scope)
    by_key = {row.path_key: row for row in rows}
    missing: dict[uuid.UUID, NoteRef] = {
        row.id: row for row in rows if row.path_key not in snapshot.notes
    }
    indexed: list[IndexedNote] = []
    pending: list[DiskNote] = []

    for key in sorted(snapshot.notes):
        entry = snapshot.notes[key]
        row = by_key.get(key)
        if row is not None and _looks_unchanged(row, entry):
            stats.unchanged += 1
            continue
        disk = await _load_disk_note(ctx, entry.path, stats)
        if disk is None:
            if row is not None and not any(item[0] == entry.path.value for item in stats.skipped):
                missing[row.id] = row
            continue
        if row is None:
            pending.append(disk)
            continue
        file_id = disk.parsed.file_id
        if file_id is not None and file_id != row.id and row.id_in_file:
            # Another note's file now sits at this path: the old note moved or vanished.
            missing[row.id] = row
            pending.append(disk)
            continue
        if disk.sha == row.revision and row.path == entry.path.value:
            await ctx.index.update_note(row.id, {"file_mtime": mtime_datetime(disk.info.mtime_ns)})
            stats.unchanged += 1
            continue
        existing = await ctx.index.get_note(ctx.vault_id, row.id)
        renamed = row.path != entry.path.value  # same key: only the letter case changed
        indexed.append(
            await _record(
                ctx,
                disk=disk,
                note_id=row.id,
                existing=existing,
                id_in_file=row.id_in_file,
                op="move" if renamed else "update",
                old_path=row.path if renamed else None,
            )
        )
        relink_keys |= note_keys(disk.path.value, disk.parsed.aliases)
        relink_notes.add(row.id)
        if renamed:
            stats.moved += 1
        else:
            stats.updated += 1

    by_hash: dict[str, list[NoteRef]] = {}
    for row in missing.values():
        by_hash.setdefault(row.revision, []).append(row)

    for disk in pending:
        note_id, mode = await _identify(ctx, disk, missing, by_hash, hints)
        existing = await ctx.index.get_note(ctx.vault_id, note_id, include_deleted=True)
        if mode == "move":
            old = missing.pop(note_id)
            by_hash[old.revision] = [
                row for row in by_hash.get(old.revision, []) if row.id != note_id
            ]
            indexed.append(
                await _record(
                    ctx,
                    disk=disk,
                    note_id=note_id,
                    existing=existing,
                    id_in_file=disk.parsed.file_id == note_id,
                    op="move",
                    old_path=old.path,
                )
            )
            relink_keys |= note_keys(old.path) | note_keys(disk.path.value, disk.parsed.aliases)
            relink_notes.add(note_id)
            stats.moved += 1
        else:
            indexed.append(
                await _record(
                    ctx,
                    disk=disk,
                    note_id=note_id,
                    existing=existing,
                    id_in_file=disk.parsed.file_id == note_id,
                    op="restore" if mode == "revive" else "create",
                )
            )
            if mode == "revive":
                await _close_trash_entries(ctx, note_id)
                stats.revived += 1
            else:
                stats.created += 1
            relink_keys |= note_keys(disk.path.value, disk.parsed.aliases)
            relink_notes.add(note_id)

    for row in missing.values():
        await ctx.index.update_note(row.id, {"deleted_at": ctx.now})
        await ctx.change(
            entity_type="note", entity_id=row.id, op="delete", path=row.path, revision=row.revision
        )
        relink_notes.add(row.id)
        stats.deleted += 1

    attachment_keys_changed, attachment_ids_changed = await _reconcile_attachments(
        ctx, snapshot, stats
    )
    relink_keys |= attachment_keys_changed
    relink_attachments |= attachment_ids_changed

    if indexed:
        await write_links(ctx, indexed)
    if full_relink:
        await relink(ctx, everything=True)
    elif relink_keys or relink_notes or relink_attachments:
        await relink(
            ctx, keys=relink_keys, note_ids=relink_notes, attachment_ids=relink_attachments
        )
    if stats.deleted or stats.updated:
        await ctx.index.delete_unused_tags(ctx.vault_id)
    if stats.changed:
        log.info("vault.reconciled", vault_id=str(ctx.vault_id), **stats.as_dict())
    return stats


def _looks_unchanged(row: NoteRef, entry: WalkEntry) -> bool:
    return (
        row.path == entry.path.value
        and row.size_bytes == entry.size
        and row.file_mtime == mtime_datetime(entry.mtime_ns)
    )


async def _identify(
    ctx: WriteContext,
    disk: DiskNote,
    missing: dict[uuid.UUID, NoteRef],
    by_hash: dict[str, list[NoteRef]],
    hints: dict[str, uuid.UUID],
) -> tuple[uuid.UUID, str]:
    """(note id, "move" | "revive" | "new") for a file that has no index row at its path."""
    file_id = disk.parsed.file_id
    if file_id is not None:
        if file_id in missing:
            return file_id, "move"
        found = await ctx.index.note_exists(file_id)
        if found is None:
            return file_id, "new"
        if found.vault_id == ctx.vault_id and found.deleted_at is not None:
            return file_id, "revive"
        # Duplicate id (a copied file): the indexed note keeps it, this file gets a new one.
    hinted = hints.get(disk.path.key)
    if hinted is not None:
        found = await ctx.index.note_exists(hinted)
        if found is None:
            return hinted, "new"
        if found.vault_id == ctx.vault_id and found.deleted_at is not None:
            return hinted, "revive"
        if hinted in missing:
            return hinted, "move"
    candidates = by_hash.get(disk.sha, [])
    if candidates:
        same_name = [
            row
            for row in candidates
            if row.path_key.rsplit("/", 1)[-1] == disk.path.key.rsplit("/", 1)[-1]
        ]
        return (same_name or candidates)[0].id, "move"
    revived = await ctx.index.deleted_note_with_revision(ctx.vault_id, disk.sha)
    if revived is not None:
        return revived, "revive"
    if file_id is None:
        previous = await ctx.history.note_id_for_path(ctx.vault_id, disk.path.value)
        if previous is not None:
            found = await ctx.index.note_exists(previous)
            if found is None:
                return previous, "new"
            if found.vault_id == ctx.vault_id and found.deleted_at is not None:
                return previous, "revive"
    return uuid7(), "new"


async def _close_trash_entries(ctx: WriteContext, note_id: uuid.UUID) -> None:
    """A trashed note whose file was moved back out of `.trash/` by hand is restored."""
    for entry in await ctx.history.active_trash_for_entity(note_id):
        try:
            trash_path = VaultPath.from_disk(entry.trash_path)
        except InvalidPathError:
            continue
        if not await ctx.io(ctx.storage.exists, trash_path):
            await ctx.history.mark_trash(entry.id, restored_at=ctx.now)


async def _reconcile_folders(
    ctx: WriteContext, snapshot: VaultSnapshot, stats: ReconcileStats
) -> None:
    indexed = await ctx.index.folder_keys(ctx.vault_id)
    add = [
        (folder.value, folder.key)
        for key, folder in snapshot.folders.items()
        if indexed.get(key) != folder.value
    ]
    remove = [
        key for key in indexed if key and key not in snapshot.folders and snapshot.covers(key)
    ]
    if "" not in indexed:
        add.append(("", ""))
    if add:
        await ctx.index.ensure_folders(ctx.vault_id, add)
        for path, key in add:
            if key and key not in indexed:
                await ctx.change(entity_type="folder", entity_id=None, op="create", path=path)
                stats.folders_changed += 1
    if remove:
        await ctx.index.delete_folders(ctx.vault_id, remove)
        for key in remove:
            await ctx.change(entity_type="folder", entity_id=None, op="delete", path=indexed[key])
            stats.folders_changed += 1


async def _reconcile_attachments(
    ctx: WriteContext, snapshot: VaultSnapshot, stats: ReconcileStats
) -> tuple[set[str], set[uuid.UUID]]:
    rows = await ctx.index.attachment_refs(ctx.vault_id, snapshot.scope)
    by_key = {row.path_key: row for row in rows}
    missing = {row.id: row for row in rows if row.path_key not in snapshot.attachments}
    keys: set[str] = set()
    ids: set[uuid.UUID] = set()
    for key in sorted(snapshot.attachments):
        entry = snapshot.attachments[key]
        row = by_key.get(key)
        if row is not None and row.size_bytes == entry.size and row.path == entry.path.value:
            continue
        try:
            sha = await ctx.io(ctx.storage.file_sha256, entry.path)
        except UnsafePathError:
            continue
        if sha is None:
            continue
        values = {
            "path": entry.path.value,
            "path_key": entry.path.key,
            "filename_key": path_key(entry.path.name),
            "mime_type": mime_for_path(entry.path.name),
            "size_bytes": entry.size,
            "sha256": sha,
        }
        if row is not None:
            await ctx.index.update_attachment(row.id, values)
            await ctx.change(
                entity_type="attachment",
                entity_id=row.id,
                op="update",
                path=entry.path.value,
                revision=sha,
            )
            ids.add(row.id)
        else:
            moved = next((item for item in missing.values() if item.sha256 == sha), None)
            if moved is not None:
                missing.pop(moved.id)
                await ctx.index.update_attachment(moved.id, values)
                await ctx.change(
                    entity_type="attachment",
                    entity_id=moved.id,
                    op="move",
                    path=entry.path.value,
                    old_path=moved.path,
                    revision=sha,
                )
                keys |= attachment_keys(moved.path)
                ids.add(moved.id)
            else:
                attachment_id = uuid7()
                await ctx.index.insert_attachment(
                    {
                        "id": attachment_id,
                        "vault_id": ctx.vault_id,
                        "created_by": ctx.actor.user_id,
                        **values,
                    }
                )
                await ctx.change(
                    entity_type="attachment",
                    entity_id=attachment_id,
                    op="create",
                    path=entry.path.value,
                    revision=sha,
                )
        keys |= attachment_keys(entry.path.value)
        stats.attachments_changed += 1
    for row in missing.values():
        await ctx.index.delete_attachment_row(row.id)
        await ctx.change(entity_type="attachment", entity_id=row.id, op="delete", path=row.path)
        ids.add(row.id)
        stats.attachments_changed += 1
    if keys or ids:
        ctx.invalidate_links()
    return keys, ids


async def reconcile_paths(
    ctx: WriteContext, paths: list[str], *, hints: dict[str, uuid.UUID] | None = None
) -> ReconcileStats:
    snapshot = await ctx.io(scan_paths, ctx.storage, paths)
    return await reconcile(ctx, snapshot, hints=hints)


async def reconcile_all(ctx: WriteContext) -> ReconcileStats:
    snapshot = await ctx.io(scan_vault, ctx.storage)
    return await reconcile(ctx, snapshot)


async def rebuild_index(ctx: WriteContext) -> ReconcileStats:
    """Drop every derived row of the vault and index it again from the files. Revisions,
    trash entries and the change log are kept, so note ids and versions are recovered."""
    await ctx.index.clear_index(ctx.vault_id)
    ctx.invalidate_links()
    snapshot = await ctx.io(scan_vault, ctx.storage)
    return await reconcile(ctx, snapshot, full_relink=True)


async def sync_note_with_disk(ctx: WriteContext, note: Note) -> Note | None:
    """Before a write: if the file changed outside PromptOS since it was indexed, ingest
    that change first (origin `external`) so it is part of the history and the conflict
    check compares against it. Returns the current row, or None if the file is gone."""
    path = VaultPath.from_disk(note.path)
    sha = await ctx.io(ctx.storage.file_sha256, path)
    if sha == note.revision:
        return note
    with ctx.acting_as("external"):
        await reconcile_paths(ctx, [note.path])
    return await ctx.index.get_note(ctx.vault_id, note.id)

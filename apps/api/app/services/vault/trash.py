"""Trash (API_DESIGN.md §5.6): restore and permanent deletion. Deleted items live in the
vault's `.trash/` folder, as in Obsidian, until they are restored or purged."""

from __future__ import annotations

import uuid

from app.core.exceptions import NotFoundError
from app.models import TrashEntry
from app.repositories.identity_repository import IdentityRepository
from app.schemas.vault import RestoreTrashResponse
from app.services.vault.context import WriteContext
from app.services.vault.indexer import attachment_keys, relink
from app.services.vault.notes import note_path
from app.services.vault.reconcile import reconcile_paths
from app.vault.exceptions import InvalidPathError, VaultPathExistsError
from app.vault.path import TRASH_FOLDER, VaultPath, path_key


async def _entry(ctx: WriteContext, entry_id: uuid.UUID) -> TrashEntry:
    entry = await ctx.history.get_active_trash_entry(ctx.vault_id, entry_id)
    if entry is None:
        raise NotFoundError("The item is not in the trash")
    return entry


async def restore(
    ctx: WriteContext, entry_id: uuid.UUID, new_path: str | None
) -> RestoreTrashResponse:
    entry = await _entry(ctx, entry_id)
    trash_path = VaultPath.from_disk(entry.trash_path)
    if not await ctx.io(ctx.storage.exists, trash_path):
        await ctx.history.mark_trash(entry.id, purged_at=ctx.now)
        raise NotFoundError("The item's file is no longer in the trash folder")
    if new_path is not None:
        target = note_path(new_path) if entry.entity_type == "note" else VaultPath.parse(new_path)
    else:
        try:
            target = VaultPath.parse(entry.original_path)
        except InvalidPathError:
            raise InvalidPathError("The original path is no longer valid; pass new_path") from None
    if await ctx.io(ctx.storage.exists_ignore_case, target):
        raise VaultPathExistsError(
            "Something already exists at the original path; pass new_path to restore elsewhere"
        )
    await ctx.io(ctx.storage.move, trash_path, target)
    await ctx.io(
        ctx.storage.remove_empty_parents,
        trash_path.parent,
        stop_at=VaultPath.system(TRASH_FOLDER),
    )
    if entry.entity_type == "attachment" and entry.entity_id is not None:
        attachment = await ctx.index.get_attachment_any(ctx.vault_id, entry.entity_id)
        if attachment is not None and attachment.deleted_at is not None:
            await ctx.index.update_attachment(
                attachment.id,
                {
                    "path": target.value,
                    "path_key": target.key,
                    "filename_key": path_key(target.name),
                    "deleted_at": None,
                },
            )
            await ctx.change(
                entity_type="attachment", entity_id=attachment.id, op="restore", path=target.value
            )
            ctx.invalidate_links()
            await relink(ctx, keys=attachment_keys(target.value))
    if entry.entity_type == "folder":
        original = VaultPath.from_disk(entry.original_path)
        for attachment in await ctx.index.tombstoned_attachments_within(ctx.vault_id, original.key):
            if await ctx.index.get_attachment_by_key(ctx.vault_id, attachment.path_key) is not None:
                continue
            moved = VaultPath.from_disk(attachment.path).rebase(original, target)
            await ctx.index.update_attachment(
                attachment.id,
                {
                    "path": moved.value,
                    "path_key": moved.key,
                    "filename_key": path_key(moved.name),
                    "deleted_at": None,
                },
            )
        await ctx.change(entity_type="folder", entity_id=None, op="restore", path=target.value)
    hints = {target.key: entry.entity_id} if entry.entity_type == "note" and entry.entity_id else {}
    await reconcile_paths(ctx, [target.value], hints=hints)
    await ctx.history.mark_trash(entry.id, restored_at=ctx.now)
    return RestoreTrashResponse(
        entity_type=entry.entity_type,  # type: ignore[arg-type]
        entity_id=entry.entity_id,
        path=target.value,
    )


async def purge(ctx: WriteContext, entry_id: uuid.UUID, *, ip_address: str | None = None) -> None:
    entry = await _entry(ctx, entry_id)
    await _purge_entry(ctx, entry)
    IdentityRepository(ctx.session).audit(
        "trash.purge",
        user_id=ctx.actor.user_id,
        target=str(entry.id),
        ip_address=ip_address,
        details={"entity_type": entry.entity_type, "entity_id": str(entry.entity_id or "")},
    )


async def empty_trash(ctx: WriteContext, *, ip_address: str | None = None) -> int:
    entries = await ctx.history.list_trash(ctx.vault_id, after=None, limit=None)
    for entry in entries:
        await _purge_entry(ctx, entry)
    IdentityRepository(ctx.session).audit(
        "trash.empty",
        user_id=ctx.actor.user_id,
        target=str(ctx.vault_id),
        ip_address=ip_address,
        details={"count": len(entries)},
    )
    return len(entries)


async def _purge_entry(ctx: WriteContext, entry: TrashEntry) -> None:
    """Delete the item from `.trash/` for good. Revisions are kept (they are history, not
    the index) and are thinned by the retention policy."""
    try:
        trash_path = VaultPath.from_disk(entry.trash_path)
    except InvalidPathError:
        trash_path = None
    if trash_path is not None:
        await ctx.io(ctx.storage.purge, trash_path)
    await ctx.history.mark_trash(entry.id, purged_at=ctx.now)
    if entry.entity_type == "note" and entry.entity_id is not None:
        note = await ctx.index.get_note(ctx.vault_id, entry.entity_id, include_deleted=True)
        if note is not None and note.deleted_at is not None:
            await ctx.index.delete_note_row(note.id)
    elif entry.entity_type == "attachment" and entry.entity_id is not None:
        attachment = await ctx.index.get_attachment_any(ctx.vault_id, entry.entity_id)
        if attachment is not None and attachment.deleted_at is not None:
            await ctx.index.delete_attachment_row(attachment.id)
    elif entry.entity_type == "folder":
        try:
            original = VaultPath.from_disk(entry.original_path)
        except InvalidPathError:
            original = None
        if original is not None:
            await ctx.index.delete_tombstones_within(ctx.vault_id, original.key)
    await ctx.change(
        entity_type=entry.entity_type,
        entity_id=entry.entity_id,
        op="purge",
        path=entry.original_path,
    )

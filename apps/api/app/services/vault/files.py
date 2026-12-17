"""Folders and attachments (API_DESIGN.md §5.3 and §5.7)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from app.core.exceptions import FolderNotEmptyError, NotFoundError
from app.core.ids import uuid7
from app.markdown.links import Candidate
from app.models import Attachment, TrashEntry
from app.schemas.vault import FolderInfo, FolderListing, NoteSummary, TreeNode
from app.services.vault.context import ReadContext, WriteContext
from app.services.vault.indexer import attachment_keys, ensure_folder_rows, relink
from app.services.vault.notes import (
    MovedAttachment,
    MovedNote,
    apply_move,
    free_path,
    purge_after,
    update_links_default,
)
from app.services.vault.presenters import attachment_info, summaries
from app.services.vault.reconcile import reconcile_paths
from app.vault.exceptions import InvalidPathError, VaultEntryNotFoundError, VaultPathExistsError
from app.vault.filetypes import SNIFF_BYTES, check_upload, safe_filename
from app.vault.path import VaultPath, path_key
from app.vault.storage import WalkResult, is_ignored_name

DEFAULT_ATTACHMENT_FOLDER = "Attachments"


# --- reading ------------------------------------------------------------------------------


async def list_folder(ctx: ReadContext, folder: VaultPath) -> FolderListing:
    if not folder.is_root and await ctx.index.get_folder(ctx.vault.id, folder.key) is None:
        raise NotFoundError("The folder does not exist")
    folder_value = folder.value
    if not folder.is_root:
        row = await ctx.index.get_folder(ctx.vault.id, folder.key)
        folder_value = row.path if row else folder.value
    subfolders = await ctx.index.subfolders(ctx.vault.id, folder_value)
    notes = await ctx.index.notes_in_folder(ctx.vault.id, folder_value)
    attachments = await ctx.index.attachments_in_folder(ctx.vault.id, folder.key)
    return FolderListing(
        path=folder_value,
        folders=[FolderInfo(path=path, name=path.rsplit("/", 1)[-1]) for path in subfolders],
        notes=await summaries(ctx.index, notes),
        attachments=[attachment_info(item) for item in attachments],
    )


async def tree(ctx: ReadContext, folder: VaultPath, depth: int) -> TreeNode:
    folders = await ctx.index.folder_keys(ctx.vault.id)
    if not folder.is_root and folder.key not in folders:
        raise NotFoundError("The folder does not exist")
    start = folders.get(folder.key, folder.value)
    children: dict[str, list[str]] = {}
    for path in folders.values():
        if path:
            parent = path.rsplit("/", 1)[0] if "/" in path else ""
            children.setdefault(parent, []).append(path)
    for items in children.values():
        items.sort(key=lambda value: (value.casefold(), value))

    included: list[str] = []

    def collect(path: str, level: int) -> None:
        included.append(path)
        if level < depth:
            for child in children.get(path, []):
                collect(child, level + 1)

    collect(start, 0)
    notes = await ctx.index.notes_in_folders(ctx.vault.id, included)
    summary_list = await summaries(ctx.index, notes)
    by_folder: dict[str, list[NoteSummary]] = {}
    for item in summary_list:
        by_folder.setdefault(item.path.rsplit("/", 1)[0] if "/" in item.path else "", []).append(
            item
        )

    def build(path: str, level: int) -> TreeNode:
        subfolders = children.get(path, [])
        expand = level < depth
        return TreeNode(
            path=path,
            name=path.rsplit("/", 1)[-1] if path else "",
            folders=[build(child, level + 1) for child in subfolders] if expand else [],
            notes=by_folder.get(path, []),
            truncated=bool(subfolders) and not expand,
        )

    return build(start, 0)


# --- folders --------------------------------------------------------------------------------


async def create_folder(ctx: WriteContext, folder: VaultPath) -> FolderInfo:
    if folder.is_root:
        raise InvalidPathError("The vault root already exists")
    if await ctx.io(ctx.storage.exists_ignore_case, folder):
        raise VaultPathExistsError("A folder or file already exists at this path")
    await ctx.io(ctx.storage.make_dirs, folder)
    await ensure_folder_rows(ctx, folder)
    await ctx.change(entity_type="folder", entity_id=None, op="create", path=folder.value)
    return FolderInfo(path=folder.value, name=folder.name)


async def _existing_folder(ctx: WriteContext, folder: VaultPath) -> VaultPath:
    if folder.is_root:
        raise InvalidPathError("The vault root cannot be moved or deleted")
    entry = await ctx.io(ctx.storage.stat, folder)
    if entry is None or not entry.is_dir or entry.is_symlink:
        raise NotFoundError("The folder does not exist")
    # Bring the index in line with this folder first (edits made outside PromptOS).
    with ctx.acting_as("external"):
        await reconcile_paths(ctx, [folder.value])
    row = await ctx.index.get_folder(ctx.vault_id, folder.key)
    return VaultPath.from_disk(row.path) if row else folder


@dataclass(frozen=True)
class FolderMoveResult:
    path: str
    moved_notes: int
    moved_attachments: int
    updated_sources: list[tuple[uuid.UUID, str]]


async def move_folder(
    ctx: WriteContext, folder: VaultPath, new_path: VaultPath, update_links: bool | None
) -> FolderMoveResult:
    source = await _existing_folder(ctx, folder)
    if new_path.is_root:
        raise InvalidPathError("A folder cannot be moved to the vault root itself")
    if new_path.value == source.value:
        return FolderMoveResult(source.value, 0, 0, [])
    if new_path.key != source.key and new_path.is_within(source):
        raise InvalidPathError("A folder cannot be moved inside itself")
    if new_path.key != source.key and await ctx.io(ctx.storage.exists_ignore_case, new_path):
        raise VaultPathExistsError("A folder or file already exists at the new path")
    walk = await ctx.io(ctx.storage.walk, source)
    notes = [
        MovedNote(
            row,
            VaultPath.from_disk(row.path),
            VaultPath.from_disk(row.path).rebase(source, new_path),
        )
        for row in await ctx.index.live_notes_within(ctx.vault_id, source.key)
    ]
    attachments = [
        MovedAttachment(
            row,
            VaultPath.from_disk(row.path),
            VaultPath.from_disk(row.path).rebase(source, new_path),
        )
        for row in await ctx.index.attachments_within(ctx.vault_id, source.key)
    ]
    rebased = WalkResult(folders=[item.rebase(source, new_path) for item in walk.folders])
    rewritten = await apply_move(
        ctx,
        source=source,
        target=new_path,
        notes=notes,
        attachments=attachments,
        update_links=update_links_default(ctx, update_links),
        folder_walk=rebased,
    )
    return FolderMoveResult(new_path.value, len(notes), len(attachments), rewritten)


async def delete_folder(ctx: WriteContext, folder: VaultPath, *, recursive: bool) -> TrashEntry:
    source = await _existing_folder(ctx, folder)
    entries = await ctx.io(ctx.storage.list_dir, source)
    if not recursive and any(not is_ignored_name(entry.name) for entry in entries):
        raise FolderNotEmptyError("The folder is not empty; pass recursive=true to delete it")
    notes = await ctx.index.live_notes_within(ctx.vault_id, source.key)
    attachments = await ctx.index.attachments_within(ctx.vault_id, source.key)
    trash_path = await ctx.io(ctx.storage.move_to_trash, source)
    await ctx.index.mark_deleted_within(ctx.vault_id, source.key, ctx.now)
    await ctx.index.delete_folders_within(ctx.vault_id, source.key)
    entry = await ctx.history.add_trash_entry(
        vault_id=ctx.vault_id,
        entity_type="folder",
        entity_id=None,
        original_path=source.value,
        trash_path=trash_path.value,
        deleted_by=ctx.actor.user_id,
        purge_after=purge_after(ctx),
    )
    for note in notes:
        await ctx.change(
            entity_type="note",
            entity_id=note.id,
            op="delete",
            path=note.path,
            revision=note.revision,
            note_type=note.type,
        )
    for attachment in attachments:
        await ctx.change(
            entity_type="attachment", entity_id=attachment.id, op="delete", path=attachment.path
        )
    await ctx.change(entity_type="folder", entity_id=None, op="delete", path=source.value)
    ctx.invalidate_links()
    await relink(
        ctx,
        note_ids=[note.id for note in notes],
        attachment_ids=[attachment.id for attachment in attachments],
    )
    return entry


# --- attachments ----------------------------------------------------------------------------


def attachment_folder(ctx: WriteContext, requested: str | None) -> VaultPath:
    if requested is not None and requested.strip():
        return VaultPath.parse(requested, allow_root=True)
    setting = ctx.vault.settings.get("attachment_folder") if ctx.vault.settings else None
    if isinstance(setting, str):
        return VaultPath.parse(setting, allow_root=True)
    return VaultPath.parse(DEFAULT_ATTACHMENT_FOLDER)


@dataclass(frozen=True)
class UploadResult:
    attachment: Attachment
    embed: str


async def upload_attachment(
    ctx: WriteContext, *, filename: str, data: bytes, folder: VaultPath
) -> UploadResult:
    name = safe_filename(filename)
    extension = name.rsplit(".", 1)[-1] if "." in name else ""
    kind = check_upload(f".{extension}" if extension else "", data[:SNIFF_BYTES], data)
    target_folder_entry = await ctx.io(ctx.storage.stat, folder) if not folder.is_root else None
    if target_folder_entry is not None and not target_folder_entry.is_dir:
        raise InvalidPathError("The attachment folder path is a file")
    path = await free_path(ctx, folder.child(name))
    info = await ctx.io(
        ctx.storage.write_new, path, [data], max_bytes=ctx.settings.max_upload_bytes
    )
    attachment_id = uuid7()
    await ctx.index.insert_attachment(
        {
            "id": attachment_id,
            "vault_id": ctx.vault_id,
            "path": path.value,
            "path_key": path.key,
            "filename_key": path_key(path.name),
            "mime_type": kind.mime_type,
            "size_bytes": info.size,
            "sha256": info.sha256,
            "created_by": ctx.actor.user_id,
        }
    )
    await ensure_folder_rows(ctx, folder)
    await ctx.change(
        entity_type="attachment",
        entity_id=attachment_id,
        op="create",
        path=path.value,
        revision=info.sha256,
    )
    ctx.invalidate_links()
    await relink(ctx, keys=attachment_keys(path.value))
    links = await ctx.link_index()
    embed_target = links.shortest_attachment_link(Candidate(attachment_id, path.value, path.key))
    attachment = await ctx.index.get_attachment(ctx.vault_id, attachment_id)
    if attachment is None:  # pragma: no cover - inserted above in the same transaction
        raise VaultEntryNotFoundError("The attachment was not saved")
    return UploadResult(attachment, f"![[{embed_target}]]")


async def delete_attachment(ctx: WriteContext, attachment_id: uuid.UUID) -> TrashEntry:
    attachment = await ctx.index.get_attachment(ctx.vault_id, attachment_id)
    if attachment is None:
        raise NotFoundError("The attachment does not exist")
    path = VaultPath.from_disk(attachment.path)
    try:
        trash_path = await ctx.io(ctx.storage.move_to_trash, path)
    except VaultEntryNotFoundError:
        with ctx.acting_as("external"):
            await reconcile_paths(ctx, [attachment.path])
        raise NotFoundError("The attachment's file no longer exists") from None
    await ctx.index.update_attachment(attachment.id, {"deleted_at": ctx.now})
    entry = await ctx.history.add_trash_entry(
        vault_id=ctx.vault_id,
        entity_type="attachment",
        entity_id=attachment.id,
        original_path=attachment.path,
        trash_path=trash_path.value,
        deleted_by=ctx.actor.user_id,
        purge_after=purge_after(ctx),
    )
    await ctx.change(
        entity_type="attachment", entity_id=attachment.id, op="delete", path=attachment.path
    )
    ctx.invalidate_links()
    await relink(ctx, attachment_ids=[attachment.id])
    return entry

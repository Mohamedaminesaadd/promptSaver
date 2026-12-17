"""`VaultService`: the single entry point for vault reads and writes (CLAUDE.md rule 2).

Routers, the worker, setup and later phases (sync, workflows, agents, import) call these
methods with a `VaultAccess` that carries the vault, the role and the origin. Writes run
the pipeline in `context.VaultRuntime.write`; reads use their own session.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal

from app.core.cursor import decode_cursor, encode_cursor
from app.core.exceptions import BadRequestError, NotFoundError
from app.markdown.links import link_key, split_wikilink
from app.models import Attachment
from app.repositories.index_repository import SORT_COLUMNS, NoteListFilter
from app.repositories.job_repository import JobRepository
from app.repositories.workspace_repository import WorkspaceRepository
from app.schemas.vault import (
    AttachmentList,
    AttachmentUploadResponse,
    CreateNoteRequest,
    FolderInfo,
    FolderListing,
    MoveFolderResponse,
    MoveNoteResponse,
    Note,
    NoteList,
    ResolveResponse,
    RestoreTrashResponse,
    RevisionContent,
    RevisionDiff,
    RevisionInfo,
    RevisionList,
    TrashItem,
    TrashList,
    TreeNode,
    UpdatedSource,
    VaultCounts,
    VaultIndexInfo,
    VaultInfo,
    VaultStorageInfo,
)
from app.schemas.workspace import BacklinkList, RecentList, RecentNote, RelatedList, TagTree
from app.services.access import VaultAccess
from app.services.vault import files, insights, notes, revisions, trash
from app.services.vault.context import ReadContext, VaultRuntime, utc_now
from app.services.vault.indexer import resolve_target
from app.services.vault.presenters import (
    attachment_info,
    note_detail,
    revision_info,
    summaries,
    trash_item,
)
from app.services.vault.reconcile import (
    ReconcileStats,
    rebuild_index,
    reconcile_all,
    reconcile_paths,
)
from app.vault.exceptions import InvalidPathError
from app.vault.path import VaultPath

MAX_PAGE = 200
DEFAULT_PAGE = 50
# Opening the same note again within this window records no new `note.opened` event.
OPENED_COALESCE = timedelta(seconds=30)


def page_size(limit: int | None) -> int:
    if limit is None:
        return DEFAULT_PAGE
    if not 1 <= limit <= MAX_PAGE:
        raise BadRequestError(f"limit must be between 1 and {MAX_PAGE}")
    return limit


@dataclass(frozen=True)
class NoteFile:
    data: bytes
    filename: str
    revision: str


@dataclass(frozen=True)
class AttachmentContent:
    attachment: Attachment
    chunks: Iterator[bytes]


class VaultService:
    def __init__(self, runtime: VaultRuntime) -> None:
        self._runtime = runtime

    @property
    def runtime(self) -> VaultRuntime:
        return self._runtime

    # --- vault and folders ----------------------------------------------------------------

    async def vault_info(self, access: VaultAccess) -> VaultInfo:
        async with self._runtime.read(access) as ctx:
            by_type = await ctx.index.count_notes(ctx.vault.id)
            attachment_count, attachment_bytes = await ctx.index.attachment_totals(ctx.vault.id)
            jobs = JobRepository(ctx.session)
            reindex = "idle"
            pending = await jobs.find_pending(f"reindex:{ctx.vault.id}")
            if pending is not None:
                job = await jobs.get(pending)
                reindex = "running" if job and job.status == "running" else "queued"
            return VaultInfo(
                id=ctx.vault.id,
                name=ctx.vault.name,
                role=access.role,
                created_at=ctx.vault.created_at,
                counts=VaultCounts(
                    notes=sum(by_type.values()),
                    notes_by_type=by_type,
                    folders=await ctx.index.count_folders(ctx.vault.id),
                    attachments=attachment_count,
                    trash=await ctx.history.count_trash(ctx.vault.id),
                    open_conflicts=await ctx.history.count_open_conflicts(ctx.vault.id),
                ),
                storage=VaultStorageInfo(
                    notes_bytes=await ctx.index.note_bytes(ctx.vault.id),
                    attachments_bytes=attachment_bytes,
                ),
                index=VaultIndexInfo(
                    last_indexed_at=await ctx.index.last_indexed_at(ctx.vault.id),
                    last_change_seq=await ctx.history.latest_seq(ctx.vault.id),
                    reindex=reindex,  # type: ignore[arg-type]
                ),
                settings=dict(ctx.vault.settings or {}),
            )

    async def tree(self, access: VaultAccess, path: str | None, depth: int) -> TreeNode:
        folder = VaultPath.parse(path or "", allow_root=True)
        async with self._runtime.read(access) as ctx:
            return await files.tree(ctx, folder, depth)

    async def list_folder(self, access: VaultAccess, path: str | None) -> FolderListing:
        folder = VaultPath.parse(path or "", allow_root=True)
        async with self._runtime.read(access) as ctx:
            return await files.list_folder(ctx, folder)

    async def create_folder(self, access: VaultAccess, path: str) -> FolderInfo:
        folder = VaultPath.parse(path)
        async with self._runtime.write(access) as ctx:
            return await files.create_folder(ctx, folder)

    async def move_folder(
        self, access: VaultAccess, path: str, new_path: str, update_links: bool | None
    ) -> MoveFolderResponse:
        source, target = VaultPath.parse(path), VaultPath.parse(new_path)
        async with self._runtime.write(access) as ctx:
            result = await files.move_folder(ctx, source, target, update_links)
        return MoveFolderResponse(
            path=result.path,
            moved_notes=result.moved_notes,
            moved_attachments=result.moved_attachments,
            updated_sources=[UpdatedSource(id=i, path=p) for i, p in result.updated_sources],
        )

    async def delete_folder(self, access: VaultAccess, path: str, recursive: bool) -> TrashItem:
        folder = VaultPath.parse(path)
        async with self._runtime.write(access) as ctx:
            return trash_item(await files.delete_folder(ctx, folder, recursive=recursive))

    # --- notes: reads ---------------------------------------------------------------------

    async def list_notes(
        self,
        access: VaultAccess,
        filters: NoteListFilter,
        *,
        sort: str,
        cursor: str | None,
        limit: int | None,
    ) -> NoteList:
        descending = sort.startswith("-")
        column = sort.lstrip("-")
        if column not in SORT_COLUMNS:
            raise BadRequestError(f"sort must be one of: {', '.join(sorted(SORT_COLUMNS))}")
        size = page_size(limit)
        after: tuple[Any, uuid.UUID] | None = None
        payload = decode_cursor(cursor, kind="notes")
        if payload is not None:
            if payload.get("s") != sort:
                raise BadRequestError("The cursor was made for another sort order")
            try:
                value: Any = payload["v"]
                if column in {"updated_at", "created_at"}:
                    value = datetime.fromisoformat(value)
                after = (value, uuid.UUID(payload["id"]))
            except (KeyError, TypeError, ValueError):
                raise BadRequestError("The cursor is not valid") from None
        async with self._runtime.read(access) as ctx:
            rows = await ctx.index.list_notes(
                ctx.vault.id,
                filters,
                sort=column,
                descending=descending,
                after=after,
                limit=size + 1,
            )
            items = await summaries(ctx.index, rows[:size])
        next_cursor = None
        if len(rows) > size:
            last = rows[size - 1]
            last_value = {
                "updated_at": last.updated_at.isoformat(),
                "created_at": last.created_at.isoformat(),
                "title": last.title,
                "path": last.path_key,
            }[column]
            next_cursor = encode_cursor(
                {"k": "notes", "s": sort, "v": last_value, "id": str(last.id)}
            )
        return NoteList(items=items, next_cursor=next_cursor)

    async def get_note(self, access: VaultAccess, note_id: uuid.UUID) -> Note:
        async with self._runtime.read(access) as ctx:
            note = await ctx.index.get_note(ctx.vault.id, note_id)
            if note is None:
                raise NotFoundError("The note does not exist")
            return await note_detail(ctx, note)

    async def note_file(self, access: VaultAccess, note_id: uuid.UUID) -> NoteFile:
        async with self._runtime.read(access) as ctx:
            note = await ctx.index.get_note(ctx.vault.id, note_id)
            if note is None:
                raise NotFoundError("The note does not exist")
            path = VaultPath.from_disk(note.path)
            data, info = await ctx.io(ctx.storage.read_bytes, path)
            return NoteFile(data=data, filename=path.name, revision=info.sha256 or note.revision)

    async def resolve(
        self,
        access: VaultAccess,
        *,
        path: str | None,
        link: str | None,
        source_id: uuid.UUID | None,
    ) -> ResolveResponse:
        if (path is None) == (link is None):
            raise BadRequestError("Pass exactly one of path or link")
        async with self._runtime.read(access) as ctx:
            if path is not None:
                target = VaultPath.parse(path)
                keys = [target.key]
                if not target.suffix:
                    keys.append(target.key + ".md")
                for key in keys:
                    note = await ctx.index.get_live_note_by_key(ctx.vault.id, key)
                    if note is not None:
                        return ResolveResponse(
                            resolved=True, kind="note", id=note.id, path=note.path
                        )
                attachment = await ctx.index.get_attachment_by_key(ctx.vault.id, target.key)
                if attachment is not None:
                    return ResolveResponse(
                        resolved=True, kind="attachment", id=attachment.id, path=attachment.path
                    )
                query = target.stem
            else:
                raw_link = (link or "").strip().removeprefix("!")
                parts = split_wikilink(raw_link.removeprefix("[[").removesuffix("]]"))
                if not parts.target:
                    raise BadRequestError("The link has no target")
                folder_key = ""
                if source_id is not None:
                    source = await ctx.index.get_note(ctx.vault.id, source_id)
                    if source is None:
                        raise NotFoundError("The source note does not exist")
                    folder_key = VaultPath.from_disk(source.path).parent.key
                links = await ctx.link_index()
                note_id, attachment_id = resolve_target(
                    links, "wikilink", link_key(parts.target), folder_key
                )
                if note_id is not None:
                    note = await ctx.index.get_note(ctx.vault.id, note_id)
                    return ResolveResponse(
                        resolved=True,
                        kind="note",
                        id=note_id,
                        path=note.path if note else None,
                        fragment=parts.fragment,
                    )
                if attachment_id is not None:
                    attachment = await ctx.index.get_attachment(ctx.vault.id, attachment_id)
                    return ResolveResponse(
                        resolved=True,
                        kind="attachment",
                        id=attachment_id,
                        path=attachment.path if attachment else None,
                        fragment=parts.fragment,
                    )
                query = parts.target.rsplit("/", 1)[-1]
            suggestions = await ctx.index.suggest_notes(ctx.vault.id, query, 5)
            return ResolveResponse(
                resolved=False, suggestions=await summaries(ctx.index, suggestions)
            )

    # --- notes: workspace reads -------------------------------------------------------------

    async def backlinks(self, access: VaultAccess, note_id: uuid.UUID) -> BacklinkList:
        async with self._runtime.read(access) as ctx:
            return await insights.backlinks(ctx, note_id)

    async def related(self, access: VaultAccess, note_id: uuid.UUID, limit: int) -> RelatedList:
        async with self._runtime.read(access) as ctx:
            return await insights.related(ctx, note_id, limit)

    async def tag_tree(self, access: VaultAccess, prefix: str | None) -> TagTree:
        async with self._runtime.read(access) as ctx:
            rows = await WorkspaceRepository(ctx.session).tag_memberships(ctx.vault.id, prefix)
        return insights.tag_tree(rows)

    async def record_opened(self, access: VaultAccess, note_id: uuid.UUID) -> None:
        """Record a `note.opened` activity (app data, not a vault change)."""
        user_id = access.actor.user_id
        async with self._runtime.read(access) as ctx:
            if await ctx.index.get_note(ctx.vault.id, note_id) is None:
                raise NotFoundError("The note does not exist")
            if user_id is None:
                return
            repo = WorkspaceRepository(ctx.session)
            last = await repo.last_event_at(ctx.vault.id, user_id, "note.opened", note_id)
            if last is not None and utc_now() - last < OPENED_COALESCE:
                return
            repo.add_event(
                vault_id=ctx.vault.id,
                user_id=user_id,
                event_type="note.opened",
                entity_type="note",
                entity_id=note_id,
                device_id=access.actor.device_id,
            )
            await ctx.session.commit()

    async def recent(
        self, access: VaultAccess, kind: Literal["opened", "edited"], limit: int
    ) -> RecentList:
        user_id = access.actor.user_id
        if user_id is None:
            return RecentList(kind=kind, items=[])
        async with self._runtime.read(access) as ctx:
            repo = WorkspaceRepository(ctx.session)
            if kind == "opened":
                rows = await repo.recently_opened(ctx.vault.id, user_id, limit)
            else:
                rows = await repo.recently_edited(ctx.vault.id, user_id, limit)
            found = {
                row.id: row
                for row in await ctx.index.notes_by_ids(ctx.vault.id, [i for i, _ in rows])
            }
            ordered = [(found[i], at) for i, at in rows if i in found]
            items = await summaries(ctx.index, [row for row, _ in ordered])
        pairs = zip(items, ordered, strict=True)
        return RecentList(kind=kind, items=[RecentNote(note=n, at=at) for n, (_, at) in pairs])

    # --- notes: writes ----------------------------------------------------------------------

    async def create_note(
        self, access: VaultAccess, request: CreateNoteRequest, *, rename_on_conflict: bool = False
    ) -> tuple[Note, bool]:
        if request.path is not None:
            path = notes.note_path(request.path)
        elif request.title is not None and request.title.strip():
            folder = VaultPath.parse(request.folder or "", allow_root=True)
            path = notes.path_for_title(folder, request.title)
        else:
            raise BadRequestError("Pass a path, or a folder and a title")
        async with self._runtime.write(access) as ctx:
            template = None
            if request.template_id is not None and request.content is None:
                template = await ctx.index.get_note(ctx.vault_id, request.template_id)
                if template is None:
                    raise NotFoundError("The template does not exist")
            result = await notes.create_note(
                ctx,
                note_id=request.id,
                path=path,
                content=request.content,
                title=request.title,
                frontmatter=request.frontmatter,
                template=template,
                rename_on_conflict=rename_on_conflict,
            )
            return await note_detail(ctx, result.note), result.created

    async def update_note(
        self, access: VaultAccess, note_id: uuid.UUID, content: str, base_revision: str
    ) -> Note:
        async with self._runtime.write(access) as ctx:
            row = await notes.update_note(ctx, note_id, content, base_revision)
            detail = await note_detail(ctx, row) if row is not None else None
        return _required(detail)

    async def patch_metadata(
        self, access: VaultAccess, note_id: uuid.UUID, patch: dict[str, Any], base_revision: str
    ) -> Note:
        async with self._runtime.write(access) as ctx:
            row = await notes.patch_metadata(ctx, note_id, patch, base_revision)
            detail = await note_detail(ctx, row) if row is not None else None
        return _required(detail)

    async def move_note(
        self,
        access: VaultAccess,
        note_id: uuid.UUID,
        new_path: str,
        base_revision: str,
        update_links: bool | None,
    ) -> MoveNoteResponse:
        target = notes.note_path(new_path)
        response: MoveNoteResponse | None = None
        async with self._runtime.write(access) as ctx:
            result = await notes.move_note(ctx, note_id, target, base_revision, update_links)
            if result is not None:
                row, rewritten = result
                response = MoveNoteResponse(
                    note=await note_detail(ctx, row),
                    updated_sources=[UpdatedSource(id=i, path=p) for i, p in rewritten],
                )
        return _required(response)

    async def duplicate_note(
        self, access: VaultAccess, note_id: uuid.UUID, new_path: str | None
    ) -> Note:
        target = notes.note_path(new_path) if new_path else None
        async with self._runtime.write(access) as ctx:
            row = await notes.duplicate_note(ctx, note_id, target)
            return await note_detail(ctx, row)

    async def delete_note(
        self, access: VaultAccess, note_id: uuid.UUID, base_revision: str | None
    ) -> TrashItem:
        item: TrashItem | None = None
        async with self._runtime.write(access) as ctx:
            entry = await notes.delete_note(ctx, note_id, base_revision)
            if entry is not None:
                item = trash_item(entry)
        return _required(item)

    # --- revisions --------------------------------------------------------------------------

    async def list_revisions(
        self, access: VaultAccess, note_id: uuid.UUID, cursor: str | None, limit: int | None
    ) -> RevisionList:
        size = page_size(limit)
        payload = decode_cursor(cursor, kind="revisions")
        before = int(payload["v"]) if payload and isinstance(payload.get("v"), int) else None
        async with self._runtime.read(access) as ctx:
            await revisions.note_for_history(ctx, note_id)
            rows = await ctx.history.list_revisions(note_id, before_version=before, limit=size + 1)
        items = [revision_info(row, size_bytes) for row, size_bytes in rows[:size]]
        next_cursor = (
            encode_cursor({"k": "revisions", "v": rows[size - 1][0].version})
            if len(rows) > size
            else None
        )
        return RevisionList(items=items, next_cursor=next_cursor)

    async def get_revision(
        self, access: VaultAccess, note_id: uuid.UUID, version: int
    ) -> RevisionContent:
        async with self._runtime.read(access) as ctx:
            row = await revisions.revision(ctx, note_id, version)
        info = revision_info(row, len(row.content.encode()))
        return RevisionContent(**info.model_dump(), content=row.content)

    async def diff_revisions(
        self, access: VaultAccess, note_id: uuid.UUID, from_version: int, to_version: int | None
    ) -> RevisionDiff:
        async with self._runtime.read(access) as ctx:
            return await revisions.diff(ctx, note_id, from_version, to_version)

    async def restore_revision(
        self, access: VaultAccess, note_id: uuid.UUID, version: int, base_revision: str
    ) -> Note:
        async with self._runtime.write(access) as ctx:
            row = await revisions.restore_revision(ctx, note_id, version, base_revision)
            detail = await note_detail(ctx, row) if row is not None else None
        return _required(detail)

    async def name_revision(
        self, access: VaultAccess, note_id: uuid.UUID, version: int, name: str | None
    ) -> RevisionInfo:
        async with self._runtime.write(access) as ctx:
            row = await revisions.name_revision(ctx, note_id, version, name)
            return revision_info(row, len(row.content.encode()))

    # --- trash ------------------------------------------------------------------------------

    async def list_trash(
        self, access: VaultAccess, cursor: str | None, limit: int | None
    ) -> TrashList:
        size = page_size(limit)
        payload = decode_cursor(cursor, kind="trash")
        after = None
        if payload is not None:
            try:
                after = (datetime.fromisoformat(payload["v"]), uuid.UUID(payload["id"]))
            except (KeyError, TypeError, ValueError):
                raise BadRequestError("The cursor is not valid") from None
        async with self._runtime.read(access) as ctx:
            rows = await ctx.history.list_trash(ctx.vault.id, after=after, limit=size + 1)
        next_cursor = None
        if len(rows) > size:
            last = rows[size - 1]
            next_cursor = encode_cursor(
                {"k": "trash", "v": last.deleted_at.isoformat(), "id": str(last.id)}
            )
        return TrashList(items=[trash_item(row) for row in rows[:size]], next_cursor=next_cursor)

    async def restore_trash(
        self, access: VaultAccess, entry_id: uuid.UUID, new_path: str | None
    ) -> RestoreTrashResponse:
        async with self._runtime.write(access) as ctx:
            return await trash.restore(ctx, entry_id, new_path)

    async def purge_trash_entry(
        self, access: VaultAccess, entry_id: uuid.UUID, *, ip_address: str | None
    ) -> None:
        async with self._runtime.write(access) as ctx:
            await trash.purge(ctx, entry_id, ip_address=ip_address)

    async def empty_trash(self, access: VaultAccess, *, ip_address: str | None) -> int:
        async with self._runtime.write(access) as ctx:
            return await trash.empty_trash(ctx, ip_address=ip_address)

    # --- attachments ------------------------------------------------------------------------

    async def upload_attachment(
        self, access: VaultAccess, *, filename: str, data: bytes, folder: str | None
    ) -> AttachmentUploadResponse:
        async with self._runtime.write(access) as ctx:
            target = files.attachment_folder(ctx, folder)
            result = await files.upload_attachment(ctx, filename=filename, data=data, folder=target)
            return AttachmentUploadResponse(
                id=result.attachment.id,
                path=result.attachment.path,
                mime_type=result.attachment.mime_type,
                size_bytes=result.attachment.size_bytes,
                embed=result.embed,
            )

    async def list_attachments(
        self,
        access: VaultAccess,
        *,
        folder: str | None,
        mime: str | None,
        cursor: str | None,
        limit: int | None,
    ) -> AttachmentList:
        size = page_size(limit)
        folder_key = VaultPath.parse(folder, allow_root=True).key if folder else None
        payload = decode_cursor(cursor, kind="attachments")
        after = None
        if payload is not None:
            try:
                after = (str(payload["v"]), uuid.UUID(payload["id"]))
            except (KeyError, TypeError, ValueError):
                raise BadRequestError("The cursor is not valid") from None
        async with self._runtime.read(access) as ctx:
            rows = await ctx.index.list_attachments(
                ctx.vault.id,
                folder_key=folder_key or None,
                mime_prefix=mime,
                after=after,
                limit=size + 1,
            )
        next_cursor = None
        if len(rows) > size:
            last = rows[size - 1]
            next_cursor = encode_cursor(
                {"k": "attachments", "v": last.path_key, "id": str(last.id)}
            )
        return AttachmentList(
            items=[attachment_info(row) for row in rows[:size]], next_cursor=next_cursor
        )

    async def attachment_content(
        self,
        access: VaultAccess,
        *,
        attachment_id: uuid.UUID | None = None,
        path: str | None = None,
    ) -> AttachmentContent:
        async with self._runtime.read(access) as ctx:
            attachment: Attachment | None
            if attachment_id is not None:
                attachment = await ctx.index.get_attachment(ctx.vault.id, attachment_id)
            elif path is not None:
                target = VaultPath.parse(path)
                if target.is_markdown:
                    raise InvalidPathError("Use the notes API for Markdown files")
                attachment = await ctx.index.get_attachment_by_key(ctx.vault.id, target.key)
            else:
                raise BadRequestError("Pass an attachment id or path")
            if attachment is None:
                raise NotFoundError("The attachment does not exist")
            chunks = await ctx.io(ctx.storage.iter_chunks, VaultPath.from_disk(attachment.path))
            return AttachmentContent(attachment, chunks)

    async def delete_attachment(self, access: VaultAccess, attachment_id: uuid.UUID) -> TrashItem:
        async with self._runtime.write(access) as ctx:
            return trash_item(await files.delete_attachment(ctx, attachment_id))

    # --- reconciliation (worker, setup, admin) -----------------------------------------------

    async def reconcile_paths(self, access: VaultAccess, paths: Sequence[str]) -> ReconcileStats:
        async with self._runtime.write(access) as ctx:
            return await reconcile_paths(ctx, list(paths))

    async def reconcile_all(self, access: VaultAccess) -> ReconcileStats:
        async with self._runtime.write(access) as ctx:
            return await reconcile_all(ctx)

    async def rebuild_index(self, access: VaultAccess) -> ReconcileStats:
        async with self._runtime.write(access) as ctx:
            return await rebuild_index(ctx)


def _required[T](value: T | None) -> T:
    """After a write context exits, a missing value means a deferred error was raised."""
    if value is None:  # pragma: no cover - the context raised before reaching this line
        raise RuntimeError("The operation produced no result")
    return value


__all__ = ["AttachmentContent", "NoteFile", "ReadContext", "VaultService", "page_size"]

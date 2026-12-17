"""Notes and their revisions (API_DESIGN.md §5.4, §5.5 and §6).

Every write carries `base_revision`; a mismatch answers 409 `revision_conflict` with the
current state, and the losing content is kept as a sync conflict.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal
from urllib.parse import quote

from fastapi import APIRouter, Path, Query, Request, Response, status

from app.api.deps import ReadAccess, VaultServiceDep, WriteAccess
from app.core.exceptions import BadRequestError
from app.markdown.tags import clean_tag
from app.repositories.index_repository import NoteListFilter
from app.schemas.vault import (
    CreateNoteRequest,
    DuplicateNoteRequest,
    MetadataPatchRequest,
    MoveNoteRequest,
    MoveNoteResponse,
    NameRevisionRequest,
    Note,
    NoteList,
    ResolveResponse,
    RestoreRevisionRequest,
    RevisionContent,
    RevisionDiff,
    RevisionInfo,
    RevisionList,
    TrashItem,
    UpdateNoteRequest,
)
from app.schemas.workspace import BacklinkList, RelatedList
from app.vault.path import VaultPath

router = APIRouter(prefix="/notes", tags=["notes"])

MARKDOWN_MEDIA_TYPE = "text/markdown; charset=utf-8"
_REVALIDATE = "private, no-cache"
_CONFLICT: dict[int | str, dict[str, Any]] = {
    409: {"description": "`revision_conflict` (with the current note) or `path_exists`."},
}
_CREATED_OR_EXISTING: dict[int | str, dict[str, Any]] = {
    200: {"model": Note, "description": "The note already existed (same client id)."},
    **_CONFLICT,
}
_NOTE_BODY: dict[int | str, dict[str, Any]] = {
    200: {
        "content": {"text/markdown": {"schema": {"type": "string"}}},
        "description": "The note as JSON, or the raw file with `Accept: text/markdown`.",
    },
    304: {"description": "Not modified (If-None-Match matched the current revision)."},
}


def etag(revision: str) -> str:
    return f'"{revision}"'


def _not_modified(request: Request, revision: str) -> bool:
    header = request.headers.get("if-none-match")
    if not header:
        return False
    tags = {part.strip().removeprefix("W/") for part in header.split(",")}
    return "*" in tags or etag(revision) in tags


def _wants_markdown(request: Request) -> bool:
    accept = request.headers.get("accept", "")
    return "text/markdown" in accept and "application/json" not in accept


def attachment_disposition(filename: str, *, inline: bool = False) -> str:
    """RFC 6266 header with an ASCII fallback and the UTF-8 name."""
    fallback = filename.encode("ascii", "replace").decode("ascii").replace('"', "")
    fallback = fallback.replace("?", "_").replace("\\", "_")
    kind = "inline" if inline else "attachment"
    return f"{kind}; filename=\"{fallback}\"; filename*=UTF-8''{quote(filename, safe='')}"


# --- list, create, resolve ---------------------------------------------------------------


@router.get("", name="list_notes", response_model=NoteList)
async def list_notes(
    access: ReadAccess,
    vault: VaultServiceDep,
    folder: Annotated[str | None, Query(max_length=1024)] = None,
    recursive: bool = False,
    type: Annotated[str | None, Query(max_length=64)] = None,
    tag: Annotated[str | None, Query(max_length=200)] = None,
    favorite: bool | None = None,
    updated_after: datetime | None = None,
    updated_before: datetime | None = None,
    sort: Annotated[str, Query(max_length=20)] = "-updated_at",
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int | None, Query(ge=1, le=200)] = None,
) -> Any:
    """Note summaries, filtered and sorted (`-` prefix for descending)."""
    folder_key = None
    if folder is not None:
        folder_key = VaultPath.parse(folder, allow_root=True).key
    tag_name = None
    if tag:
        tag_name = clean_tag(tag.lstrip("#"))
        if tag_name is None:
            raise BadRequestError("The tag is not valid.")
    filters = NoteListFilter(
        folder=folder_key,
        recursive=recursive,
        type=type,
        tag=tag_name,
        favorite=favorite,
        updated_after=updated_after,
        updated_before=updated_before,
    )
    return await vault.list_notes(access, filters, sort=sort, cursor=cursor, limit=limit)


@router.post(
    "",
    name="create_note",
    response_model=Note,
    status_code=status.HTTP_201_CREATED,
    responses=_CREATED_OR_EXISTING,
)
async def create_note(
    body: CreateNoteRequest,
    response: Response,
    access: WriteAccess,
    vault: VaultServiceDep,
    on_conflict: Literal["fail", "rename"] = "fail",
) -> Any:
    """Create a note from `content`, a template, or minimal frontmatter. A client id makes
    the call idempotent: repeating it returns 200 with the existing note."""
    note, created = await vault.create_note(
        access, body, rename_on_conflict=on_conflict == "rename"
    )
    if not created:
        response.status_code = status.HTTP_200_OK
    response.headers["ETag"] = etag(note.revision)
    return note


@router.get("/resolve", name="resolve_note", response_model=ResolveResponse)
async def resolve_note(
    access: ReadAccess,
    vault: VaultServiceDep,
    path: Annotated[str | None, Query(max_length=1024)] = None,
    link: Annotated[str | None, Query(max_length=1024)] = None,
    source_id: uuid.UUID | None = None,
) -> Any:
    """Resolve a vault path or link text (`Note#Heading`) as seen from `source_id`."""
    if (path is None) == (link is None):
        raise BadRequestError("Give exactly one of `path` or `link`.")
    return await vault.resolve(access, path=path, link=link, source_id=source_id)


# --- one note ----------------------------------------------------------------------------


@router.get("/{note_id}", name="get_note", response_model=Note, responses=_NOTE_BODY)
async def get_note(
    note_id: uuid.UUID, request: Request, access: ReadAccess, vault: VaultServiceDep
) -> Any:
    """The note with parsed metadata, or the raw file with `Accept: text/markdown`.
    Carries an ETag and answers 304 to a matching If-None-Match."""
    if _wants_markdown(request):
        file = await vault.note_file(access, note_id)
        headers = {"ETag": etag(file.revision), "Cache-Control": _REVALIDATE}
        if _not_modified(request, file.revision):
            return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
        return Response(file.data, media_type=MARKDOWN_MEDIA_TYPE, headers=headers)
    note = await vault.get_note(access, note_id)
    headers = {"ETag": etag(note.revision), "Cache-Control": _REVALIDATE}
    if _not_modified(request, note.revision):
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    return Response(
        note.model_dump_json().encode("utf-8"), media_type="application/json", headers=headers
    )


@router.put("/{note_id}", name="update_note", response_model=Note, responses=_CONFLICT)
async def update_note(
    note_id: uuid.UUID,
    body: UpdateNoteRequest,
    response: Response,
    access: WriteAccess,
    vault: VaultServiceDep,
) -> Any:
    """Replace the whole file content."""
    note = await vault.update_note(access, note_id, body.content, body.base_revision)
    response.headers["ETag"] = etag(note.revision)
    return note


@router.patch(
    "/{note_id}/metadata", name="patch_note_metadata", response_model=Note, responses=_CONFLICT
)
async def patch_note_metadata(
    note_id: uuid.UUID,
    body: MetadataPatchRequest,
    response: Response,
    access: WriteAccess,
    vault: VaultServiceDep,
) -> Any:
    """JSON Merge Patch on the frontmatter; formatting of untouched keys is preserved."""
    note = await vault.patch_metadata(access, note_id, body.patch, body.base_revision)
    response.headers["ETag"] = etag(note.revision)
    return note


@router.post(
    "/{note_id}/move", name="move_note", response_model=MoveNoteResponse, responses=_CONFLICT
)
async def move_note(
    note_id: uuid.UUID, body: MoveNoteRequest, access: WriteAccess, vault: VaultServiceDep
) -> Any:
    """Rename or move a note; links to it are rewritten when `update_links` allows."""
    return await vault.move_note(
        access, note_id, body.new_path, body.base_revision, body.update_links
    )


@router.post(
    "/{note_id}/duplicate",
    name="duplicate_note",
    response_model=Note,
    status_code=status.HTTP_201_CREATED,
    responses=_CONFLICT,
)
async def duplicate_note(
    note_id: uuid.UUID, body: DuplicateNoteRequest, access: WriteAccess, vault: VaultServiceDep
) -> Any:
    """Copy a note under a new id (`Name copy.md` unless `new_path` is given)."""
    return await vault.duplicate_note(access, note_id, body.new_path)


@router.delete("/{note_id}", name="delete_note", response_model=TrashItem, responses=_CONFLICT)
async def delete_note(
    note_id: uuid.UUID,
    access: WriteAccess,
    vault: VaultServiceDep,
    base_revision: Annotated[str | None, Query(max_length=128)] = None,
) -> Any:
    """Move a note to `.trash/`. With `base_revision`, refuse if the note changed."""
    return await vault.delete_note(access, note_id, base_revision)


@router.get(
    "/{note_id}/download",
    name="download_note",
    response_class=Response,
    responses={200: {"content": {"text/markdown": {"schema": {"type": "string"}}}}},
)
async def download_note(note_id: uuid.UUID, access: ReadAccess, vault: VaultServiceDep) -> Any:
    """The `.md` file as a download."""
    file = await vault.note_file(access, note_id)
    return Response(
        file.data,
        media_type=MARKDOWN_MEDIA_TYPE,
        headers={
            "Content-Disposition": attachment_disposition(file.filename),
            "ETag": etag(file.revision),
        },
    )


# --- around a note -----------------------------------------------------------------------


@router.get("/{note_id}/backlinks", name="list_backlinks", response_model=BacklinkList)
async def list_backlinks(note_id: uuid.UUID, access: ReadAccess, vault: VaultServiceDep) -> Any:
    """Live notes linking here, each with the line of every link as context."""
    return await vault.backlinks(access, note_id)


@router.get("/{note_id}/related", name="list_related", response_model=RelatedList)
async def list_related(
    note_id: uuid.UUID,
    access: ReadAccess,
    vault: VaultServiceDep,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
) -> Any:
    """Related notes by shared tags, links both ways, co-links and similar titles."""
    return await vault.related(access, note_id, limit)


@router.post("/{note_id}/opened", name="record_note_opened", status_code=status.HTTP_204_NO_CONTENT)
async def record_note_opened(
    note_id: uuid.UUID, access: ReadAccess, vault: VaultServiceDep
) -> Response:
    """Record that the current user opened the note (recent files, analytics)."""
    await vault.record_opened(access, note_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- revisions ---------------------------------------------------------------------------


@router.get("/{note_id}/revisions", name="list_revisions", response_model=RevisionList)
async def list_revisions(
    note_id: uuid.UUID,
    access: ReadAccess,
    vault: VaultServiceDep,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int | None, Query(ge=1, le=200)] = None,
) -> Any:
    """Revisions, newest first. Trashed notes keep their history."""
    return await vault.list_revisions(access, note_id, cursor, limit)


@router.get("/{note_id}/revisions/diff", name="diff_revisions", response_model=RevisionDiff)
async def diff_revisions(
    note_id: uuid.UUID,
    access: ReadAccess,
    vault: VaultServiceDep,
    from_version: Annotated[int, Query(alias="from", ge=1)],
    to_version: Annotated[int | None, Query(alias="to", ge=1)] = None,
) -> Any:
    """Unified and structured diff between two versions (`to` defaults to the file now)."""
    return await vault.diff_revisions(access, note_id, from_version, to_version)


@router.get("/{note_id}/revisions/{version}", name="get_revision", response_model=RevisionContent)
async def get_revision(
    note_id: uuid.UUID,
    version: Annotated[int, Path(ge=1)],
    access: ReadAccess,
    vault: VaultServiceDep,
) -> Any:
    return await vault.get_revision(access, note_id, version)


@router.post(
    "/{note_id}/revisions/{version}/restore",
    name="restore_revision",
    response_model=Note,
    responses=_CONFLICT,
)
async def restore_revision(
    note_id: uuid.UUID,
    version: Annotated[int, Path(ge=1)],
    body: RestoreRevisionRequest,
    access: WriteAccess,
    vault: VaultServiceDep,
) -> Any:
    """Write an old version's content as a new revision (origin `restore`)."""
    return await vault.restore_revision(access, note_id, version, body.base_revision)


@router.patch("/{note_id}/revisions/{version}", name="name_revision", response_model=RevisionInfo)
async def name_revision(
    note_id: uuid.UUID,
    version: Annotated[int, Path(ge=1)],
    body: NameRevisionRequest,
    access: WriteAccess,
    vault: VaultServiceDep,
) -> Any:
    """Name a version (or clear its name). Named versions are never thinned."""
    return await vault.name_revision(access, note_id, version, body.name)

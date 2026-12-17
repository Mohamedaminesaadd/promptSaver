"""Attachments: upload, list, content and delete (API_DESIGN.md §5.7, ARCHITECTURE.md §14).

Uploads are checked for size, extension and magic bytes before anything touches the vault.
Content responses are sandboxed: `nosniff`, `Content-Security-Policy: sandbox` and an
explicit `Content-Disposition`. SVG is always sent as a download, never inline.
"""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, File, Form, Query, Request, Response, UploadFile, status
from fastapi.responses import StreamingResponse

from app.api.deps import ReadAccess, SettingsDep, VaultServiceDep, WriteAccess
from app.api.v1.notes import attachment_disposition, etag
from app.core.exceptions import PayloadTooLargeError
from app.schemas.vault import AttachmentList, AttachmentUploadResponse, TrashItem
from app.services.vault.service import AttachmentContent
from app.vault.filetypes import kind_for_extension
from app.vault.path import VaultPath

router = APIRouter(prefix="/attachments", tags=["attachments"])

CONTENT_SECURITY_POLICY = "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"
_READ_CHUNK = 1024 * 1024
_BINARY_RESPONSE: dict[int | str, dict[str, Any]] = {
    200: {
        "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}},
        "description": "The file bytes with their stored media type.",
    },
    304: {"description": "Not modified."},
}


async def _read_limited(upload: UploadFile, limit: int) -> bytes:
    parts: list[bytes] = []
    total = 0
    while chunk := await upload.read(_READ_CHUNK):
        total += len(chunk)
        if total > limit:
            raise PayloadTooLargeError(f"Attachments may be at most {limit // (1024 * 1024)} MB.")
        parts.append(chunk)
    return b"".join(parts)


def _content_response(request: Request, content: AttachmentContent) -> Response:
    attachment = content.attachment
    name = VaultPath.from_disk(attachment.path).name
    extension = f".{name.rsplit('.', 1)[-1].lower()}" if "." in name else ""
    kind = kind_for_extension(extension)
    inline = kind is not None and kind.inline
    headers = {
        "Content-Disposition": attachment_disposition(name, inline=inline),
        "Content-Security-Policy": CONTENT_SECURITY_POLICY,
        "X-Content-Type-Options": "nosniff",
        "ETag": etag(attachment.sha256),
        "Cache-Control": "private, no-cache",
        "Content-Length": str(attachment.size_bytes),
    }
    if request.headers.get("if-none-match") == etag(attachment.sha256):
        close = getattr(content.chunks, "close", None)
        if callable(close):
            close()
        headers.pop("Content-Length")
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    # The stored type comes from the extension check, never from the client. Types that
    # may not render inline (SVG) still go out as a download, sandboxed.
    return StreamingResponse(content.chunks, media_type=attachment.mime_type, headers=headers)


@router.post(
    "",
    name="upload_attachment",
    response_model=AttachmentUploadResponse,
    status_code=status.HTTP_201_CREATED,
    responses={
        413: {"description": "`payload_too_large`"},
        415: {"description": "`file_type_not_allowed`: extension or content not accepted."},
    },
)
async def upload_attachment(
    access: WriteAccess,
    vault: VaultServiceDep,
    settings: SettingsDep,
    file: Annotated[UploadFile, File(description="The file to store")],
    folder: Annotated[str | None, Form(max_length=1024)] = None,
) -> Any:
    """Store a file in the attachment folder (or `folder`) and return its embed text."""
    data = await _read_limited(file, settings.max_upload_bytes)
    return await vault.upload_attachment(
        access, filename=file.filename or "attachment", data=data, folder=folder
    )


@router.get("", name="list_attachments", response_model=AttachmentList)
async def list_attachments(
    access: ReadAccess,
    vault: VaultServiceDep,
    folder: Annotated[str | None, Query(max_length=1024)] = None,
    mime: Annotated[str | None, Query(max_length=100)] = None,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int | None, Query(ge=1, le=200)] = None,
) -> Any:
    return await vault.list_attachments(
        access, folder=folder, mime=mime, cursor=cursor, limit=limit
    )


@router.get(
    "/content",
    name="get_attachment_content_by_path",
    response_class=Response,
    responses=_BINARY_RESPONSE,
)
async def get_attachment_content_by_path(
    request: Request,
    access: ReadAccess,
    vault: VaultServiceDep,
    path: Annotated[str, Query(min_length=1, max_length=1024)],
) -> Response:
    """Bytes of the attachment at a vault path (used by the embed renderer)."""
    return _content_response(request, await vault.attachment_content(access, path=path))


@router.get(
    "/{attachment_id}/content",
    name="get_attachment_content",
    response_class=Response,
    responses=_BINARY_RESPONSE,
)
async def get_attachment_content(
    attachment_id: uuid.UUID, request: Request, access: ReadAccess, vault: VaultServiceDep
) -> Response:
    """Bytes of an attachment. Cookie authentication works for `<img>` tags."""
    content = await vault.attachment_content(access, attachment_id=attachment_id)
    return _content_response(request, content)


@router.delete("/{attachment_id}", name="delete_attachment", response_model=TrashItem)
async def delete_attachment(
    attachment_id: uuid.UUID, access: WriteAccess, vault: VaultServiceDep
) -> Any:
    """Move an attachment to the trash."""
    return await vault.delete_attachment(access, attachment_id)

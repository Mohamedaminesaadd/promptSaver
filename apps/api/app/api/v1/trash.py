"""Trash: list, restore and permanent deletion (API_DESIGN.md §5.6).

Permanent deletion is irreversible, so it needs the `X-Confirm: purge` header on top of
the usual CSRF protection; without it the API answers 428 `confirmation_required`.
"""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Header, Query, Request, Response, status

from app.api.deps import ReadAccess, VaultServiceDep, WriteAccess
from app.core.exceptions import ConfirmationRequiredError
from app.schemas.vault import PurgeResponse, RestoreTrashRequest, RestoreTrashResponse, TrashList

router = APIRouter(prefix="/trash", tags=["trash"])

PURGE_CONFIRMATION = "purge"
_CONFIRM: dict[int | str, dict[str, Any]] = {
    428: {"description": "`confirmation_required`: send `X-Confirm: purge`."},
}

ConfirmHeader = Annotated[
    str | None, Header(alias="X-Confirm", description="Must be `purge`", max_length=20)
]


def _require_purge_confirmation(confirm: str | None) -> None:
    if confirm != PURGE_CONFIRMATION:
        raise ConfirmationRequiredError(
            "Permanent deletion cannot be undone. Send the header `X-Confirm: purge`."
        )


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("", name="list_trash", response_model=TrashList)
async def list_trash(
    access: ReadAccess,
    vault: VaultServiceDep,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int | None, Query(ge=1, le=200)] = None,
) -> Any:
    """Trashed notes, attachments and folders with their purge dates, newest first."""
    return await vault.list_trash(access, cursor, limit)


@router.post("/{entry_id}/restore", name="restore_trash_entry", response_model=RestoreTrashResponse)
async def restore_trash_entry(
    entry_id: uuid.UUID, body: RestoreTrashRequest, access: WriteAccess, vault: VaultServiceDep
) -> Any:
    """Put an entry back. 409 `path_exists` if the original path is taken and no
    `new_path` is given."""
    return await vault.restore_trash(access, entry_id, body.new_path)


@router.delete(
    "/{entry_id}",
    name="purge_trash_entry",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_CONFIRM,
)
async def purge_trash_entry(
    entry_id: uuid.UUID,
    request: Request,
    access: WriteAccess,
    vault: VaultServiceDep,
    confirm: ConfirmHeader = None,
) -> Response:
    """Delete one entry permanently. Audited."""
    _require_purge_confirmation(confirm)
    await vault.purge_trash_entry(access, entry_id, ip_address=_client_ip(request))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("", name="empty_trash", response_model=PurgeResponse, responses=_CONFIRM)
async def empty_trash(
    request: Request,
    access: WriteAccess,
    vault: VaultServiceDep,
    confirm: ConfirmHeader = None,
) -> Any:
    """Delete everything in the trash permanently. Audited."""
    _require_purge_confirmation(confirm)
    return PurgeResponse(purged=await vault.empty_trash(access, ip_address=_client_ip(request)))

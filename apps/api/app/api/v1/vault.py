"""Vault information, the explorer tree and folders (API_DESIGN.md §5.3).

Paths travel in query strings or bodies, never as URL path segments.
"""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Query, status

from app.api.deps import ReadAccess, VaultServiceDep, WriteAccess
from app.schemas.vault import (
    CreateFolderRequest,
    FolderInfo,
    FolderListing,
    MoveFolderRequest,
    MoveFolderResponse,
    TrashItem,
    TreeNode,
    VaultInfo,
)

router = APIRouter(tags=["vault"])

PathQuery = Annotated[str | None, Query(max_length=1024, description="Vault-relative path")]


@router.get("/vault", name="get_vault", response_model=VaultInfo)
async def get_vault(access: ReadAccess, vault: VaultServiceDep) -> Any:
    """Name, counts, storage use, index state and settings of the vault."""
    return await vault.vault_info(access)


@router.get("/vault/tree", name="get_vault_tree", response_model=TreeNode)
async def get_vault_tree(
    access: ReadAccess,
    vault: VaultServiceDep,
    path: PathQuery = None,
    depth: Annotated[int, Query(ge=1, le=10)] = 1,
) -> Any:
    """Folders and note summaries below `path`, `depth` levels deep."""
    return await vault.tree(access, path, depth)


@router.get("/folders", name="list_folder", response_model=FolderListing)
async def list_folder(access: ReadAccess, vault: VaultServiceDep, path: PathQuery = None) -> Any:
    """Direct children of a folder (the root when `path` is empty)."""
    return await vault.list_folder(access, path)


@router.post(
    "/folders", name="create_folder", response_model=FolderInfo, status_code=status.HTTP_201_CREATED
)
async def create_folder(
    body: CreateFolderRequest, access: WriteAccess, vault: VaultServiceDep
) -> Any:
    """Create a folder. 409 `path_exists` when it exists (case-insensitively)."""
    return await vault.create_folder(access, body.path)


@router.post("/folders/move", name="move_folder", response_model=MoveFolderResponse)
async def move_folder(body: MoveFolderRequest, access: WriteAccess, vault: VaultServiceDep) -> Any:
    """Rename or move a folder with everything inside it, updating links when asked."""
    return await vault.move_folder(access, body.path, body.new_path, body.update_links)


@router.delete("/folders", name="delete_folder", response_model=TrashItem)
async def delete_folder(
    access: WriteAccess,
    vault: VaultServiceDep,
    path: Annotated[str, Query(min_length=1, max_length=1024)],
    recursive: bool = False,
) -> Any:
    """Move a folder to the trash. A non-empty folder needs `recursive=true`."""
    return await vault.delete_folder(access, path, recursive)

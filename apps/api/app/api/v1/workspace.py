"""Recent files and the tag tree (API_DESIGN.md §5.8)."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query

from app.api.deps import ReadAccess, VaultServiceDep
from app.core.exceptions import BadRequestError
from app.markdown.tags import clean_tag
from app.schemas.workspace import RecentList, TagTree

router = APIRouter(tags=["workspace"])


@router.get("/recent", name="list_recent", response_model=RecentList)
async def list_recent(
    access: ReadAccess,
    vault: VaultServiceDep,
    kind: Literal["opened", "edited"] = "opened",
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> Any:
    """The current user's recently opened (activity) or edited (revisions) notes."""
    return await vault.recent(access, kind, limit)


@router.get("/tags", name="get_tag_tree", response_model=TagTree)
async def get_tag_tree(
    access: ReadAccess,
    vault: VaultServiceDep,
    prefix: Annotated[str | None, Query(max_length=200)] = None,
) -> Any:
    """Nested tags with the number of live notes under each."""
    name = None
    if prefix:
        name = clean_tag(prefix.lstrip("#"))
        if name is None:
            raise BadRequestError("The tag prefix is not valid.")
    return await vault.tag_tree(access, name)

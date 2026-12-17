"""Full-text search over the vault (API_DESIGN.md §5.8 and §7)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query

from app.api.deps import ReadAccess, SearchServiceDep
from app.schemas.search import SearchResponse

router = APIRouter(prefix="/search", tags=["search"])


@router.get("", name="search_notes", response_model=SearchResponse)
async def search_notes(
    access: ReadAccess,
    search: SearchServiceDep,
    q: Annotated[str, Query(max_length=500, description='Words, "phrases", -exclusions, filters')],
    field: Annotated[Literal["all", "title", "content"], Query(alias="in")] = "all",
    folder: Annotated[str | None, Query(max_length=1024)] = None,
    type: Annotated[str | None, Query(max_length=64)] = None,
    tag: Annotated[str | None, Query(max_length=200)] = None,
    favorite: bool | None = None,
    created_from: datetime | None = None,
    created_to: datetime | None = None,
    updated_from: datetime | None = None,
    updated_to: datetime | None = None,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int | None, Query(ge=1, le=200)] = None,
) -> Any:
    """Ranked notes with plain-text snippets and match ranges. `q` understands `tag:`,
    `path:`, `type:`, `is:favorite`, `"phrase"` and `-term`."""
    return await search.search(
        access,
        q=q,
        field_name=field,
        folder=folder,
        type=type,
        tag=tag,
        favorite=favorite,
        created_from=created_from,
        created_to=created_to,
        updated_from=updated_from,
        updated_to=updated_to,
        cursor=cursor,
        limit=limit,
    )

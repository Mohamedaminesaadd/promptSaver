"""Prompts (API_DESIGN.md §5.9). Create, edit, duplicate, favorite, versions and export
use the note endpoints; a prompt is a note with `type: prompt`.

`POST /prompts/{id}/render` only substitutes variables: it never calls an AI provider.
Execution arrives with the AI assistant (Phase 9).
"""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Query

from app.api.deps import PromptServiceDep, ReadAccess
from app.core.exceptions import BadRequestError
from app.markdown.tags import clean_tag
from app.schemas.prompts import (
    PromptDetail,
    PromptFacets,
    PromptList,
    PromptSort,
    PromptStats,
    PromptUsageRequest,
    RenderPromptRequest,
    RenderPromptResponse,
)
from app.services.prompt_service import PromptFilter

router = APIRouter(prefix="/prompts", tags=["prompts"])


@router.get("", name="list_prompts", response_model=PromptList)
async def list_prompts(
    access: ReadAccess,
    prompts: PromptServiceDep,
    q: Annotated[str | None, Query(max_length=200)] = None,
    category: Annotated[str | None, Query(max_length=200)] = None,
    tag: Annotated[str | None, Query(max_length=200)] = None,
    model: Annotated[str | None, Query(max_length=200)] = None,
    favorite: bool | None = None,
    sort: PromptSort = "-last_used",
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int | None, Query(ge=1, le=200)] = None,
) -> Any:
    """Prompt notes with usage statistics, filtered and sorted."""
    tag_name = None
    if tag:
        tag_name = clean_tag(tag.lstrip("#"))
        if tag_name is None:
            raise BadRequestError("The tag is not valid.")
    filters = PromptFilter(
        query=q.strip() or None if q else None,
        category=category.strip() or None if category else None,
        tag=tag_name,
        model=model.strip() or None if model else None,
        favorite=favorite,
    )
    return await prompts.list_prompts(access, filters, sort=sort, cursor=cursor, limit=limit)


@router.get("/facets", name="get_prompt_facets", response_model=PromptFacets)
async def get_prompt_facets(access: ReadAccess, prompts: PromptServiceDep) -> Any:
    """Categories, tags and models used by prompts, with counts (for the filters)."""
    return await prompts.facets(access)


@router.get("/{note_id}", name="get_prompt", response_model=PromptDetail)
async def get_prompt(note_id: uuid.UUID, access: ReadAccess, prompts: PromptServiceDep) -> Any:
    """The prompt note with its prompt text, variables and statistics."""
    return await prompts.get_prompt(access, note_id)


@router.post("/{note_id}/render", name="render_prompt", response_model=RenderPromptResponse)
async def render_prompt(
    note_id: uuid.UUID,
    body: RenderPromptRequest,
    access: ReadAccess,
    prompts: PromptServiceDep,
) -> Any:
    """Substitute variables (values, then defaults). Pure: no AI call and nothing stored."""
    return await prompts.render(access, note_id, body.variables)


@router.post("/{note_id}/usage", name="record_prompt_usage", response_model=PromptStats)
async def record_prompt_usage(
    note_id: uuid.UUID,
    body: PromptUsageRequest,
    access: ReadAccess,
    prompts: PromptServiceDep,
) -> Any:
    """Record a copy or an export; statistics live in PostgreSQL, never in the file."""
    return await prompts.record_usage(access, note_id, body)

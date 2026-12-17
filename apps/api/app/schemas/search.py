"""Search results (API_DESIGN.md §5.8)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.vault import NoteSummary


class Highlight(BaseModel):
    field: Literal["title", "content"]
    snippet: str = Field(description="Plain text; never HTML")
    ranges: list[list[int]] = Field(
        description="[start, end) character ranges of matches inside `snippet`"
    )


class SearchHit(BaseModel):
    note: NoteSummary
    score: float
    highlights: list[Highlight]


class SearchResponse(BaseModel):
    items: list[SearchHit]
    next_cursor: str | None

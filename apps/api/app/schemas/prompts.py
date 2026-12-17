"""Prompts (API_DESIGN.md §5.9, PROJECT_SPECIFICATION.md §6.7).

A prompt is a note with `type: prompt`; create, edit, duplicate, favorite, versions and
export use the note endpoints. These endpoints add the parsed view, rendering (pure, no AI
call) and usage statistics, which live in PostgreSQL and never in the `.md` file.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.vault import Note, NoteSummary

PromptSort = Literal["-last_used", "-uses", "title", "-updated_at"]
VariableType = Literal["text", "multiline", "number", "select"]

MAX_VARIABLES = 200
MAX_VALUE_CHARS = 100_000


class PromptStats(BaseModel):
    uses: int = Field(description="Copies, exports and executions together")
    copies: int
    exports: int
    executions: int
    last_used_at: datetime | None


class PromptSummary(BaseModel):
    note: NoteSummary
    description: str | None
    category: str | None
    model: str | None
    stats: PromptStats


class PromptList(BaseModel):
    items: list[PromptSummary]
    next_cursor: str | None


class FacetCount(BaseModel):
    name: str
    count: int


class PromptFacets(BaseModel):
    categories: list[FacetCount]
    tags: list[FacetCount]
    models: list[FacetCount]
    total: int


class PromptVariable(BaseModel):
    name: str
    type: VariableType
    default: str | None
    description: str | None
    required: bool
    options: list[str]


class PromptDetail(BaseModel):
    note: Note
    description: str | None
    category: str | None
    model: str | None
    prompt_text: str = Field(description="The ```prompt block, or the whole body")
    from_block: bool = Field(description="True when `prompt_text` comes from a ```prompt block")
    variables: list[PromptVariable]
    warnings: list[str] = Field(description="Problems in the frontmatter `variables` list")
    stats: PromptStats


class RenderPromptRequest(BaseModel):
    variables: dict[str, str | None] = Field(default_factory=dict, max_length=MAX_VARIABLES)


class InvalidValue(BaseModel):
    name: str
    message: str


class RenderPromptResponse(BaseModel):
    rendered: str
    missing: list[str] = Field(description="Variables with neither a value nor a default")
    missing_required: list[str] = Field(description="Missing variables marked `required`")
    invalid: list[InvalidValue]
    revision: str = Field(description="The note revision that was rendered")


class PromptUsageRequest(BaseModel):
    action: Literal["copy", "export"]
    revision: str | None = Field(
        default=None, max_length=128, description="The revision the client used, if known"
    )
    variables: dict[str, str | None] | None = Field(default=None, max_length=MAX_VARIABLES)


__all__ = [
    "FacetCount",
    "InvalidValue",
    "PromptDetail",
    "PromptFacets",
    "PromptList",
    "PromptSort",
    "PromptStats",
    "PromptSummary",
    "PromptUsageRequest",
    "PromptVariable",
    "RenderPromptRequest",
    "RenderPromptResponse",
]

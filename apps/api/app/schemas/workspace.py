"""Workspace reads around a note: backlinks, related notes, recent files and the tag tree
(API_DESIGN.md §5.4 and §5.8)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.vault import LinkKind, NoteSummary

RelatedReason = Literal["shared_tags", "links_to", "linked_from", "co_linked", "similar_title"]


class BacklinkReference(BaseModel):
    kind: LinkKind
    line: int = Field(description="1-based line of the link in the source file")
    context: str = Field(description="The source line, trimmed around the link")
    display_text: str | None
    fragment: str | None


class Backlink(BaseModel):
    note: NoteSummary
    references: list[BacklinkReference]


class BacklinkList(BaseModel):
    items: list[Backlink]
    total: int = Field(description="Linking notes, including any beyond `items`")


class RelatedNote(BaseModel):
    note: NoteSummary
    score: float
    reasons: list[RelatedReason]
    shared_tags: list[str]


class RelatedList(BaseModel):
    items: list[RelatedNote]


class RecentNote(BaseModel):
    note: NoteSummary
    at: datetime


class RecentList(BaseModel):
    kind: Literal["opened", "edited"]
    items: list[RecentNote]


class TagNode(BaseModel):
    name: str = Field(description="Full normalized name, e.g. `project/alpha`")
    display: str = Field(description="Last segment as written in the files")
    count: int = Field(description="Live notes with this tag or a nested one")
    children: list[TagNode]


class TagTree(BaseModel):
    items: list[TagNode]


__all__ = [
    "Backlink",
    "BacklinkList",
    "BacklinkReference",
    "RecentList",
    "RecentNote",
    "RelatedList",
    "RelatedNote",
    "RelatedReason",
    "TagNode",
    "TagTree",
]

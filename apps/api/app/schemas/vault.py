"""Vault, notes, folders, revisions, trash and attachments (API_DESIGN.md §3 and §5.3-§5.7).
Paths are always vault-relative; the API never returns absolute filesystem paths."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

NoteType = Literal["note", "prompt", "project", "collection", "template"]
LinkKind = Literal["wikilink", "embed", "markdown", "property"]
EntityType = Literal["note", "attachment", "folder"]
Origin = Literal["web", "sync", "external", "workflow", "agent", "import", "restore", "system"]

MAX_NOTE_CHARS = 10 * 1024 * 1024


class NoteSummary(BaseModel):
    id: uuid.UUID
    path: str
    title: str
    type: NoteType
    tags: list[str]
    aliases: list[str]
    favorite: bool
    revision: str = Field(description="sha256 of the file bytes; send it back as base_revision")
    version: int
    word_count: int
    excerpt: str | None
    created_at: datetime
    updated_at: datetime


class OutgoingLink(BaseModel):
    kind: LinkKind
    target_raw: str
    target_note_id: uuid.UUID | None
    target_attachment_id: uuid.UUID | None
    fragment: str | None
    display_text: str | None
    line: int
    resolved: bool


class HeadingInfo(BaseModel):
    level: int
    text: str
    anchor: str
    line: int


class Note(NoteSummary):
    content: str = Field(description="The complete raw file, frontmatter included")
    frontmatter: dict[str, Any]
    frontmatter_error: str | None
    body_offset: int = Field(description="Character offset where the body starts in `content`")
    outgoing_links: list[OutgoingLink]
    headings: list[HeadingInfo]


class NoteList(BaseModel):
    items: list[NoteSummary]
    next_cursor: str | None


class CreateNoteRequest(BaseModel):
    id: uuid.UUID | None = Field(
        default=None, description="Client-generated UUIDv7; makes the create idempotent"
    )
    path: str | None = Field(default=None, max_length=1024)
    folder: str | None = Field(default=None, max_length=1024)
    title: str | None = Field(default=None, max_length=500)
    content: str | None = Field(default=None, max_length=MAX_NOTE_CHARS)
    frontmatter: dict[str, Any] | None = None
    template_id: uuid.UUID | None = None


class UpdateNoteRequest(BaseModel):
    content: str = Field(max_length=MAX_NOTE_CHARS)
    base_revision: str = Field(min_length=1, max_length=128)


class MetadataPatchRequest(BaseModel):
    patch: dict[str, Any] = Field(
        description="JSON Merge Patch applied to the frontmatter (null removes a key)"
    )
    base_revision: str = Field(min_length=1, max_length=128)


class MoveNoteRequest(BaseModel):
    new_path: str = Field(max_length=1024)
    base_revision: str = Field(min_length=1, max_length=128)
    update_links: bool | None = Field(
        default=None, description="Rewrite links to this note; defaults to the vault setting"
    )


class UpdatedSource(BaseModel):
    id: uuid.UUID
    path: str


class MoveNoteResponse(BaseModel):
    note: Note
    updated_sources: list[UpdatedSource]


class DuplicateNoteRequest(BaseModel):
    new_path: str | None = Field(default=None, max_length=1024)


class ResolveResponse(BaseModel):
    resolved: bool
    kind: Literal["note", "attachment"] | None = None
    id: uuid.UUID | None = None
    path: str | None = None
    fragment: str | None = None
    suggestions: list[NoteSummary] = Field(default_factory=list)


# --- folders and tree ---------------------------------------------------------------------


class FolderInfo(BaseModel):
    path: str
    name: str


class AttachmentInfo(BaseModel):
    id: uuid.UUID
    path: str
    mime_type: str
    size_bytes: int
    sha256: str
    created_at: datetime


class FolderListing(BaseModel):
    path: str
    folders: list[FolderInfo]
    notes: list[NoteSummary]
    attachments: list[AttachmentInfo]


class TreeNode(BaseModel):
    path: str
    name: str
    folders: list[TreeNode]
    notes: list[NoteSummary]
    truncated: bool = Field(description="True when subfolders exist below the requested depth")


class CreateFolderRequest(BaseModel):
    path: str = Field(max_length=1024)


class MoveFolderRequest(BaseModel):
    path: str = Field(max_length=1024)
    new_path: str = Field(max_length=1024)
    update_links: bool | None = None


class MoveFolderResponse(BaseModel):
    path: str
    moved_notes: int
    moved_attachments: int
    updated_sources: list[UpdatedSource]


# --- trash ------------------------------------------------------------------------------


class TrashItem(BaseModel):
    id: uuid.UUID
    entity_type: EntityType
    entity_id: uuid.UUID | None
    original_path: str
    deleted_at: datetime
    deleted_by: uuid.UUID | None
    purge_after: datetime


class TrashList(BaseModel):
    items: list[TrashItem]
    next_cursor: str | None


class RestoreTrashRequest(BaseModel):
    new_path: str | None = Field(default=None, max_length=1024)


class RestoreTrashResponse(BaseModel):
    entity_type: EntityType
    entity_id: uuid.UUID | None
    path: str


class PurgeResponse(BaseModel):
    purged: int


# --- attachments --------------------------------------------------------------------------


class AttachmentUploadResponse(BaseModel):
    id: uuid.UUID
    path: str
    mime_type: str
    size_bytes: int
    embed: str = Field(description="Ready-to-insert embed, e.g. ![[diagram.png]]")


class AttachmentList(BaseModel):
    items: list[AttachmentInfo]
    next_cursor: str | None


# --- revisions ----------------------------------------------------------------------------


class RevisionInfo(BaseModel):
    version: int
    revision: str
    parent_revision: str | None
    path: str
    origin: Origin
    origin_ref: str | None
    author_id: uuid.UUID | None
    device_id: uuid.UUID | None
    name: str | None
    size: int
    created_at: datetime


class RevisionList(BaseModel):
    items: list[RevisionInfo]
    next_cursor: str | None


class RevisionContent(RevisionInfo):
    content: str


class DiffOp(BaseModel):
    op: Literal["equal", "insert", "delete", "replace"]
    from_start: int
    from_end: int
    to_start: int
    to_end: int


class RevisionDiff(BaseModel):
    from_version: int
    to_version: int | None = Field(description="None when compared with the current file")
    unified: str
    ops: list[DiffOp] = Field(description="Line ranges (0-based, end exclusive) of each change")


class RestoreRevisionRequest(BaseModel):
    base_revision: str = Field(min_length=1, max_length=128)


class NameRevisionRequest(BaseModel):
    name: str | None = Field(max_length=200)


# --- vault ------------------------------------------------------------------------------


class VaultCounts(BaseModel):
    notes: int
    notes_by_type: dict[str, int]
    folders: int
    attachments: int
    trash: int
    open_conflicts: int


class VaultStorageInfo(BaseModel):
    notes_bytes: int
    attachments_bytes: int


class VaultIndexInfo(BaseModel):
    last_indexed_at: datetime | None
    last_change_seq: int
    reindex: Literal["idle", "queued", "running"]


class VaultInfo(BaseModel):
    id: uuid.UUID
    name: str
    role: Literal["owner", "editor", "viewer"]
    created_at: datetime
    counts: VaultCounts
    storage: VaultStorageInfo
    index: VaultIndexInfo
    settings: dict[str, Any]

"""Vault index (DATABASE_SCHEMA.md §6). Derived tables: `reindex` rebuilds every row from
the Markdown files, so they can be truncated safely."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Folder(Base):
    __tablename__ = "folders"

    vault_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("vaults.id", ondelete="CASCADE"), primary_key=True
    )
    path: Mapped[str] = mapped_column(Text)
    path_key: Mapped[str] = mapped_column(Text, primary_key=True)
    parent_path: Mapped[str | None] = mapped_column(Text)
    indexed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Note(Base):
    __tablename__ = "notes"
    __table_args__ = (
        CheckConstraint("type IN ('note','prompt','project','collection','template')", name="type"),
        Index(
            "notes_live_path",
            "vault_id",
            "path_key",
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index(
            "notes_basename",
            "vault_id",
            "basename_key",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index("notes_folder", "vault_id", "folder", postgresql_where=text("deleted_at IS NULL")),
        Index(
            "notes_type_updated",
            "vault_id",
            "type",
            text("updated_at DESC"),
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index(
            "notes_favorite", "vault_id", postgresql_where=text("favorite AND deleted_at IS NULL")
        ),
        Index("notes_search", "search_vector", postgresql_using="gin"),
        Index(
            "notes_title_trgm",
            "title",
            postgresql_using="gin",
            postgresql_ops={"title": "gin_trgm_ops"},
        ),
        Index(
            "notes_frontmatter",
            "frontmatter",
            postgresql_using="gin",
            postgresql_ops={"frontmatter": "jsonb_path_ops"},
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    vault_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vaults.id", ondelete="CASCADE"))
    path: Mapped[str] = mapped_column(Text)
    path_key: Mapped[str] = mapped_column(Text)
    folder: Mapped[str] = mapped_column(Text)
    basename: Mapped[str] = mapped_column(Text)
    basename_key: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    type: Mapped[str] = mapped_column(Text, server_default=text("'note'"))
    frontmatter: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    frontmatter_error: Mapped[str | None] = mapped_column(Text)
    id_in_file: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    favorite: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    ai_excluded: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    revision: Mapped[str] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, server_default=text("1"))
    size_bytes: Mapped[int] = mapped_column(Integer)
    word_count: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    excerpt: Mapped[str | None] = mapped_column(Text)
    plain_text: Mapped[str] = mapped_column(Text, server_default=text("''"))
    search_vector: Mapped[Any | None] = mapped_column(TSVECTOR)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    file_mtime: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    indexed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class NoteAlias(Base):
    __tablename__ = "note_aliases"
    __table_args__ = (
        Index("note_aliases_lookup", "vault_id", "alias_key"),
        Index(
            "note_aliases_trgm",
            "alias",
            postgresql_using="gin",
            postgresql_ops={"alias": "gin_trgm_ops"},
        ),
    )

    note_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("notes.id", ondelete="CASCADE"), primary_key=True
    )
    vault_id: Mapped[uuid.UUID] = mapped_column()
    alias: Mapped[str] = mapped_column(Text)
    alias_key: Mapped[str] = mapped_column(Text, primary_key=True)


class Tag(Base):
    __tablename__ = "tags"
    __table_args__ = (
        UniqueConstraint("vault_id", "name"),
        Index("tags_trgm", "name", postgresql_using="gin", postgresql_ops={"name": "gin_trgm_ops"}),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    vault_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vaults.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(Text)
    display: Mapped[str] = mapped_column(Text)


class NoteTag(Base):
    __tablename__ = "note_tags"
    __table_args__ = (
        CheckConstraint("source IN ('frontmatter','inline')", name="source"),
        Index("note_tags_tag", "tag_id"),
    )

    note_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("notes.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True
    )
    source: Mapped[str] = mapped_column(Text, primary_key=True)


class Attachment(Base):
    __tablename__ = "attachments"
    __table_args__ = (
        Index(
            "attachments_live_path",
            "vault_id",
            "path_key",
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index(
            "attachments_filename",
            "vault_id",
            "filename_key",
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    vault_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vaults.id", ondelete="CASCADE"))
    path: Mapped[str] = mapped_column(Text)
    path_key: Mapped[str] = mapped_column(Text)
    filename_key: Mapped[str] = mapped_column(Text)
    mime_type: Mapped[str] = mapped_column(Text)
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    sha256: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Link(Base):
    __tablename__ = "links"
    __table_args__ = (
        CheckConstraint("kind IN ('wikilink','embed','markdown','property')", name="kind"),
        Index("links_source", "source_note_id"),
        Index(
            "links_target", "target_note_id", postgresql_where=text("target_note_id IS NOT NULL")
        ),
        Index(
            "links_unresolved",
            "vault_id",
            "target_key",
            postgresql_where=text("target_note_id IS NULL AND target_attachment_id IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    vault_id: Mapped[uuid.UUID] = mapped_column()
    source_note_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("notes.id", ondelete="CASCADE"))
    target_note_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("notes.id", ondelete="SET NULL")
    )
    target_attachment_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("attachments.id", ondelete="SET NULL")
    )
    kind: Mapped[str] = mapped_column(Text)
    target_raw: Mapped[str] = mapped_column(Text)
    target_key: Mapped[str] = mapped_column(Text)
    fragment: Mapped[str | None] = mapped_column(Text)
    display_text: Mapped[str | None] = mapped_column(Text)
    ordinal: Mapped[int] = mapped_column(Integer)
    line: Mapped[int] = mapped_column(Integer)


class NoteChunk(Base):
    __tablename__ = "note_chunks"
    __table_args__ = (
        UniqueConstraint("note_id", "ordinal"),
        Index("note_chunks_search", "search_vector", postgresql_using="gin"),
        Index("note_chunks_vault", "vault_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    note_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("notes.id", ondelete="CASCADE"))
    vault_id: Mapped[uuid.UUID] = mapped_column()
    ordinal: Mapped[int] = mapped_column(Integer)
    heading_path: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default=text("'{}'"))
    text: Mapped[str] = mapped_column(Text)
    token_estimate: Mapped[int] = mapped_column(Integer)
    content_hash: Mapped[str] = mapped_column(Text)
    search_vector: Mapped[Any] = mapped_column(TSVECTOR)

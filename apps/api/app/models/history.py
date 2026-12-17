"""History, trash and sync (DATABASE_SCHEMA.md §7). Authoritative tables. Note ids are
stored without foreign keys, so history survives index rebuilds and hard deletes."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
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
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

ORIGINS = ("web", "sync", "external", "workflow", "agent", "import", "restore", "system")
_ORIGIN_CHECK = "origin IN (" + ",".join(f"'{item}'" for item in ORIGINS) + ")"


class Revision(Base):
    __tablename__ = "revisions"
    __table_args__ = (
        UniqueConstraint("note_id", "version"),
        CheckConstraint(_ORIGIN_CHECK, name="origin"),
        Index("revisions_note_time", "note_id", text("created_at DESC")),
        Index("revisions_hash", "note_id", "revision"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    vault_id: Mapped[uuid.UUID] = mapped_column()
    note_id: Mapped[uuid.UUID] = mapped_column()
    version: Mapped[int] = mapped_column(Integer)
    revision: Mapped[str] = mapped_column(Text)
    parent_revision: Mapped[str | None] = mapped_column(Text)
    path: Mapped[str] = mapped_column(Text)
    content: Mapped[str] = mapped_column(Text)
    origin: Mapped[str] = mapped_column(Text)
    origin_ref: Mapped[str | None] = mapped_column(Text)
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    device_id: Mapped[uuid.UUID | None] = mapped_column()
    name: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class TrashEntry(Base):
    __tablename__ = "trash_entries"
    __table_args__ = (
        CheckConstraint("entity_type IN ('note','attachment','folder')", name="entity_type"),
        Index(
            "trash_active",
            "vault_id",
            text("deleted_at DESC"),
            postgresql_where=text("restored_at IS NULL AND purged_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    vault_id: Mapped[uuid.UUID] = mapped_column()
    entity_type: Mapped[str] = mapped_column(Text)
    entity_id: Mapped[uuid.UUID | None] = mapped_column()
    original_path: Mapped[str] = mapped_column(Text)
    trash_path: Mapped[str] = mapped_column(Text)
    deleted_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    deleted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    purge_after: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    restored_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    purged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ChangeLog(Base):
    __tablename__ = "change_log"
    __table_args__ = (
        CheckConstraint("entity_type IN ('note','folder','attachment')", name="entity_type"),
        CheckConstraint("op IN ('create','update','move','delete','restore','purge')", name="op"),
        Index("change_log_vault_seq", "vault_id", "seq"),
    )

    seq: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    vault_id: Mapped[uuid.UUID] = mapped_column()
    entity_type: Mapped[str] = mapped_column(Text)
    entity_id: Mapped[uuid.UUID | None] = mapped_column()
    op: Mapped[str] = mapped_column(Text)
    path: Mapped[str | None] = mapped_column(Text)
    old_path: Mapped[str | None] = mapped_column(Text)
    revision: Mapped[str | None] = mapped_column(Text)
    note_type: Mapped[str | None] = mapped_column(Text)
    origin: Mapped[str] = mapped_column(Text)
    origin_ref: Mapped[str | None] = mapped_column(Text)
    device_id: Mapped[uuid.UUID | None] = mapped_column()
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class ConsumerOffset(Base):
    __tablename__ = "consumer_offsets"

    consumer: Mapped[str] = mapped_column(Text, primary_key=True)
    last_seq: Mapped[int] = mapped_column(BigInteger, server_default=text("0"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SyncConflict(Base):
    __tablename__ = "sync_conflicts"
    __table_args__ = (
        CheckConstraint(
            "resolution IN ('kept_server','kept_client','merged','kept_both','discarded')",
            name="resolution",
        ),
        Index(
            "sync_conflicts_open",
            "vault_id",
            text("created_at DESC"),
            postgresql_where=text("resolved_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    vault_id: Mapped[uuid.UUID] = mapped_column()
    note_id: Mapped[uuid.UUID] = mapped_column()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    device_id: Mapped[uuid.UUID | None] = mapped_column()
    base_revision: Mapped[str] = mapped_column(Text)
    server_revision: Mapped[str] = mapped_column(Text)
    client_content: Mapped[str] = mapped_column(Text)
    client_path: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    resolution: Mapped[str | None] = mapped_column(Text)

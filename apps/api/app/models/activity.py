"""Activity and prompt usage (DATABASE_SCHEMA.md §8 and §11). Authoritative app data:
these rows are never derived from the vault, so `reindex` leaves them alone. Note ids are
stored without foreign keys, so statistics survive index rebuilds."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

PROMPT_ACTIONS = ("copy", "execute", "export")


class PromptExecution(Base):
    __tablename__ = "prompt_executions"
    __table_args__ = (
        CheckConstraint("action IN ('copy','execute','export')", name="action"),
        Index("prompt_executions_prompt", "prompt_note_id", text("created_at DESC")),
        Index("prompt_executions_vault", "vault_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    vault_id: Mapped[uuid.UUID] = mapped_column()
    prompt_note_id: Mapped[uuid.UUID] = mapped_column()
    prompt_revision: Mapped[str] = mapped_column(Text)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(Text)
    variables: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    rendered_prompt: Mapped[str | None] = mapped_column(Text)
    ai_request_id: Mapped[uuid.UUID | None] = mapped_column()
    conversation_id: Mapped[uuid.UUID | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ActivityEvent(Base):
    __tablename__ = "activity_events"
    __table_args__ = (
        Index("activity_events_vault_time", "vault_id", "occurred_at"),
        Index("activity_events_type_time", "vault_id", "event_type", "occurred_at"),
        Index("activity_events_recent", "user_id", "event_type", text("occurred_at DESC")),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    vault_id: Mapped[uuid.UUID] = mapped_column()
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    event_type: Mapped[str] = mapped_column(Text)
    entity_type: Mapped[str | None] = mapped_column(Text)
    entity_id: Mapped[uuid.UUID | None] = mapped_column()
    device_id: Mapped[uuid.UUID | None] = mapped_column()
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata", JSONB, server_default=text("'{}'::jsonb")
    )
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

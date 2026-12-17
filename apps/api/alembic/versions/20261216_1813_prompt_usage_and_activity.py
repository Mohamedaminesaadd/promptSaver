"""Prompt usage and activity (DATABASE_SCHEMA.md §8 and §11).

Tables: prompt_executions (copy and export counts and the last use, kept out of the .md
files), activity_events (note.opened and the "Recent" list). Both are app data, not
derived from the vault, so `reindex` does not touch them.

Revision ID: 7c1e5a2f9d30
Revises: 434d5a0954a6
Create Date: 2026-12-16 18:13:20.363725
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "7c1e5a2f9d30"
down_revision: str | Sequence[str] | None = "434d5a0954a6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "activity_events",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("vault_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("event_type", sa.Text(), nullable=False),
        sa.Column("entity_type", sa.Text(), nullable=True),
        sa.Column("entity_id", sa.Uuid(), nullable=True),
        sa.Column("device_id", sa.Uuid(), nullable=True),
        sa.Column(
            "metadata",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "occurred_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_activity_events_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_activity_events")),
    )
    op.create_index(
        "activity_events_recent",
        "activity_events",
        ["user_id", "event_type", sa.literal_column("occurred_at DESC")],
        unique=False,
    )
    op.create_index(
        "activity_events_type_time",
        "activity_events",
        ["vault_id", "event_type", "occurred_at"],
        unique=False,
    )
    op.create_index(
        "activity_events_vault_time", "activity_events", ["vault_id", "occurred_at"], unique=False
    )
    op.create_table(
        "prompt_executions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("vault_id", sa.Uuid(), nullable=False),
        sa.Column("prompt_note_id", sa.Uuid(), nullable=False),
        sa.Column("prompt_revision", sa.Text(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("variables", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("rendered_prompt", sa.Text(), nullable=True),
        sa.Column("ai_request_id", sa.Uuid(), nullable=True),
        sa.Column("conversation_id", sa.Uuid(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "action IN ('copy','execute','export')", name=op.f("ck_prompt_executions_action")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_prompt_executions_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_prompt_executions")),
    )
    op.create_index(
        "prompt_executions_prompt",
        "prompt_executions",
        ["prompt_note_id", sa.literal_column("created_at DESC")],
        unique=False,
    )
    op.create_index(
        "prompt_executions_vault", "prompt_executions", ["vault_id", "created_at"], unique=False
    )


def downgrade() -> None:
    op.drop_index("prompt_executions_vault", table_name="prompt_executions")
    op.drop_index("prompt_executions_prompt", table_name="prompt_executions")
    op.drop_table("prompt_executions")
    op.drop_index("activity_events_vault_time", table_name="activity_events")
    op.drop_index("activity_events_type_time", table_name="activity_events")
    op.drop_index("activity_events_recent", table_name="activity_events")
    op.drop_table("activity_events")

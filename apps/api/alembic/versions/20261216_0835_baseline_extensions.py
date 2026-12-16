"""Baseline: PostgreSQL extensions and the `promptos` text search configuration.

Mirrors infrastructure/postgres/init/01-extensions.sql (both are idempotent) so that
databases not created by the Docker image get the same setup. See
docs/DATABASE_SCHEMA.md §3. No tables yet: they arrive with the phases that use them.

Revision ID: b8b7bec6549d
Revises:
Create Date: 2026-12-16 08:35:18.970105
"""

from collections.abc import Sequence

from alembic import op

revision: str = "b8b7bec6549d"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

EXTENSIONS: tuple[str, ...] = ("citext", "pg_trgm", "unaccent", "vector")


def upgrade() -> None:
    for extension in EXTENSIONS:
        op.execute(f'CREATE EXTENSION IF NOT EXISTS "{extension}"')
    # Language-agnostic full-text search: no stemming, accents folded (English, French, code).
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'promptos') THEN
                CREATE TEXT SEARCH CONFIGURATION promptos (COPY = simple);
                ALTER TEXT SEARCH CONFIGURATION promptos
                    ALTER MAPPING FOR hword, hword_part, word WITH unaccent, simple;
            END IF;
        END
        $$;
        """
    )


def downgrade() -> None:
    op.execute("DROP TEXT SEARCH CONFIGURATION IF EXISTS promptos")
    for extension in reversed(EXTENSIONS):
        op.execute(f'DROP EXTENSION IF EXISTS "{extension}"')

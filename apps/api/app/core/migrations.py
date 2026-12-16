"""Alembic metadata used at runtime (readiness checks)."""

from __future__ import annotations

from functools import lru_cache

from alembic.config import Config
from alembic.script import ScriptDirectory

from app.core.config import API_DIR

ALEMBIC_INI = API_DIR / "alembic.ini"


def alembic_config() -> Config:
    return Config(str(ALEMBIC_INI))


@lru_cache
def migration_heads() -> frozenset[str]:
    """Head revision(s) the running code expects the database to be at."""
    return frozenset(ScriptDirectory.from_config(alembic_config()).get_heads())

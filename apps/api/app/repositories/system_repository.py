"""Database introspection queries used by health checks (SQL only, no business rules)."""

from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


class SystemRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def ping(self) -> None:
        await self._session.execute(text("SELECT 1"))

    async def installed_extensions(self) -> set[str]:
        result = await self._session.execute(text("SELECT extname FROM pg_extension"))
        return {str(name) for name in result.scalars()}

    async def text_search_config_exists(self, name: str) -> bool:
        result = await self._session.execute(
            text("SELECT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = :name)"),
            {"name": name},
        )
        return bool(result.scalar_one())

    async def applied_migrations(self) -> set[str] | None:
        """Alembic revisions recorded in the database, or None if never migrated."""
        table = await self._session.execute(text("SELECT to_regclass('alembic_version')"))
        if table.scalar_one() is None:
            return None
        result = await self._session.execute(text("SELECT version_num FROM alembic_version"))
        return {str(revision) for revision in result.scalars()}

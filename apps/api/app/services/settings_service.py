"""User preferences (`user_settings.settings`, API_DESIGN.md §5.16).

The stored document is read leniently: a section that no longer validates falls back to
its defaults instead of failing the request. Writes validate the merged result and store
only keys the schema knows.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel, ValidationError

from app.core.db import Database
from app.models import UserSettings
from app.repositories.identity_repository import IdentityRepository
from app.schemas.settings import (
    EditorPreferences,
    PreviewPreferences,
    UserPreferences,
    UserPreferencesPatch,
)


def _section[M: BaseModel](model: type[M], raw: Any) -> M:
    if isinstance(raw, dict):
        try:
            return model.model_validate(raw)
        except ValidationError:
            pass
    return model()


def read_preferences(stored: dict[str, Any] | None) -> UserPreferences:
    data = stored or {}
    theme = data.get("theme")
    return UserPreferences(
        theme=theme if theme in ("light", "dark", "system") else "system",
        editor=_section(EditorPreferences, data.get("editor")),
        preview=_section(PreviewPreferences, data.get("preview")),
    )


def apply_patch(current: UserPreferences, patch: UserPreferencesPatch) -> UserPreferences:
    merged = current.model_dump()
    for key, value in patch.model_dump(exclude_unset=True, exclude_none=True).items():
        if isinstance(value, dict):
            merged[key].update(value)
        else:
            merged[key] = value
    return UserPreferences.model_validate(merged)


class SettingsService:
    def __init__(self, database: Database) -> None:
        self._database = database

    async def get(self, user_id: uuid.UUID) -> UserPreferences:
        async with self._database.sessionmaker() as session:
            row = await IdentityRepository(session).get_user_settings(user_id)
        return read_preferences(row.settings if row else None)

    async def patch(self, user_id: uuid.UUID, patch: UserPreferencesPatch) -> UserPreferences:
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            row = await repo.lock_user_settings(user_id)
            updated = apply_patch(read_preferences(row.settings if row else None), patch)
            if row is None:
                repo.add(UserSettings(user_id=user_id, settings=updated.model_dump()))
            else:
                # Keep keys other features may store later; replace the ones we own.
                row.settings = {**(row.settings or {}), **updated.model_dump()}
                row.updated_at = datetime.now(UTC)
        return updated


__all__ = ["SettingsService", "apply_patch", "read_preferences"]

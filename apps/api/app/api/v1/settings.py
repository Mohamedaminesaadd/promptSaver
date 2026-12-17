"""User preferences (API_DESIGN.md §5.16)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.api.deps import PrincipalDep, SettingsServiceDep
from app.core.exceptions import InsufficientScopeError
from app.schemas.settings import UserPreferences, UserPreferencesPatch

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("", name="get_preferences", response_model=UserPreferences)
async def get_preferences(principal: PrincipalDep, preferences: SettingsServiceDep) -> Any:
    """The signed-in user's preferences, with defaults for anything not set."""
    return await preferences.get(principal.user_id)


@router.patch("", name="update_preferences", response_model=UserPreferences)
async def update_preferences(
    body: UserPreferencesPatch, principal: PrincipalDep, preferences: SettingsServiceDep
) -> Any:
    """Change some preferences; fields left out keep their value."""
    if not principal.has_scope("vault:write"):
        raise InsufficientScopeError("This access token needs the vault:write scope.")
    return await preferences.patch(principal.user_id, body)

"""User preferences (API_DESIGN.md §5.16): `GET /settings` and `PATCH /settings`.

Stored in `user_settings.settings`. Unknown keys are refused, so the stored document only
ever holds what this schema knows; defaults fill anything not stored yet.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

EditorMode = Literal["edit", "preview", "split"]
Theme = Literal["light", "dark", "system"]


class EditorPreferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_numbers: bool = False
    default_mode: EditorMode = "edit"
    wrap_lines: bool = True


class PreviewPreferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    external_images: bool = Field(
        default=False, description="Load images from other sites in the Markdown preview"
    )


class UserPreferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    theme: Theme = "system"
    editor: EditorPreferences = Field(default_factory=EditorPreferences)
    preview: PreviewPreferences = Field(default_factory=PreviewPreferences)


class EditorPreferencesPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_numbers: bool | None = None
    default_mode: EditorMode | None = None
    wrap_lines: bool | None = None


class PreviewPreferencesPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    external_images: bool | None = None


class UserPreferencesPatch(BaseModel):
    """Only the fields present change; `null` is not a value here."""

    model_config = ConfigDict(extra="forbid")

    theme: Theme | None = None
    editor: EditorPreferencesPatch | None = None
    preview: PreviewPreferencesPatch | None = None


__all__ = [
    "EditorMode",
    "EditorPreferences",
    "EditorPreferencesPatch",
    "PreviewPreferences",
    "PreviewPreferencesPatch",
    "Theme",
    "UserPreferences",
    "UserPreferencesPatch",
]

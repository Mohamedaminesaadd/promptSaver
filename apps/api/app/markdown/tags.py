"""Tags (spec §6.6): inline `#tag` and `#nested/tag`, plus frontmatter `tags`.

Allowed characters are Unicode letters and digits, `_`, `-` and `/`, with at least one
character that is not a digit. Matching is case-insensitive; the display keeps the casing
first seen.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Any

from app.vault.path import path_key

TAG_BODY = re.compile(r"[\w/-]+")
_VALID = re.compile(r"^[\w/-]+$")


def clean_tag(raw: Any) -> str | None:
    """The tag as written (without `#`), or None when it is not a valid tag."""
    if not isinstance(raw, str):
        return None
    text = unicodedata.normalize("NFC", raw).strip().lstrip("#").strip().strip("/")
    if not text or not _VALID.match(text):
        return None
    if all(char.isdigit() for char in text if char not in "/-_"):
        return None
    if "//" in text:
        return None
    return text


def tag_key(display: str) -> str:
    return path_key(display)


def frontmatter_list(value: Any) -> list[str]:
    """Obsidian accepts a YAML list or a comma/space separated string."""
    if value is None:
        return []
    if isinstance(value, list):
        return [str(item) for item in value if isinstance(item, str | int | float)]
    if isinstance(value, str):
        return [item for item in re.split(r"[,\s]+", value) if item]
    return []


def frontmatter_aliases(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, list):
        items = [str(item).strip() for item in value if isinstance(item, str | int | float)]
    elif isinstance(value, str):
        items = [item.strip() for item in value.split(",")]
    else:
        return []
    return [unicodedata.normalize("NFC", item) for item in items if item]

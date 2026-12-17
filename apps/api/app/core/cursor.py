"""Opaque pagination cursors (API_DESIGN.md §1): base64url JSON the client never inspects."""

from __future__ import annotations

import base64
import binascii
import json
from typing import Any

from app.core.exceptions import BadRequestError


class InvalidCursorError(BadRequestError):
    code = "invalid_cursor"
    title = "Invalid pagination cursor"


def encode_cursor(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":"), default=str).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode_cursor(cursor: str | None, *, kind: str) -> dict[str, Any] | None:
    if not cursor:
        return None
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode()))
    except (binascii.Error, ValueError, UnicodeDecodeError):
        raise InvalidCursorError("The cursor is not valid") from None
    if not isinstance(payload, dict) or payload.get("k") != kind:
        raise InvalidCursorError("The cursor does not belong to this listing")
    return payload

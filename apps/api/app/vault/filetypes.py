"""Attachment types: extension allowlist and magic-byte checks (PROJECT_SPECIFICATION.md §6.11).

The signatures are few and stable, so they are checked here instead of through a
dependency. A file is accepted only when its extension is allowed *and* its first bytes
match that extension. Text formats must be valid UTF-8 without NUL bytes; JSON must parse
and SVG must contain an `<svg` root.
"""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass

from app.vault.exceptions import UnsupportedFileError
from app.vault.path import RESERVED_NAMES

SNIFF_BYTES = 4096


@dataclass(frozen=True)
class FileKind:
    extension: str
    mime_type: str
    text: bool = False
    inline: bool = True  # may be displayed inline (SVG never is)


KINDS: dict[str, FileKind] = {
    ".png": FileKind(".png", "image/png"),
    ".jpg": FileKind(".jpg", "image/jpeg"),
    ".jpeg": FileKind(".jpeg", "image/jpeg"),
    ".gif": FileKind(".gif", "image/gif"),
    ".webp": FileKind(".webp", "image/webp"),
    ".svg": FileKind(".svg", "image/svg+xml", text=True, inline=False),
    ".pdf": FileKind(".pdf", "application/pdf"),
    ".txt": FileKind(".txt", "text/plain", text=True),
    ".csv": FileKind(".csv", "text/csv", text=True),
    ".json": FileKind(".json", "application/json", text=True),
    ".mp3": FileKind(".mp3", "audio/mpeg"),
    ".m4a": FileKind(".m4a", "audio/mp4"),
    ".wav": FileKind(".wav", "audio/wav"),
}
ALLOWED_EXTENSIONS = frozenset(KINDS)
_M4A_BRANDS = (b"M4A ", b"M4B ", b"M4P ", b"mp41", b"mp42", b"isom", b"iso2", b"dash")
_SVG_ROOT = re.compile(rb"<svg[\s>/]", re.IGNORECASE)


def kind_for_extension(extension: str) -> FileKind | None:
    return KINDS.get(extension.lower())


def mime_for_path(name: str) -> str:
    """MIME type for an indexed file found on disk (no content check)."""
    dot = name.rfind(".")
    kind = KINDS.get(name[dot:].lower()) if dot > 0 else None
    return kind.mime_type if kind else "application/octet-stream"


def _binary_signature_ok(extension: str, head: bytes) -> bool:
    match extension:
        case ".png":
            return head.startswith(b"\x89PNG\r\n\x1a\n")
        case ".jpg" | ".jpeg":
            return head.startswith(b"\xff\xd8\xff")
        case ".gif":
            return head.startswith((b"GIF87a", b"GIF89a"))
        case ".webp":
            return head[:4] == b"RIFF" and head[8:12] == b"WEBP"
        case ".wav":
            return head[:4] == b"RIFF" and head[8:12] == b"WAVE"
        case ".pdf":
            return b"%PDF-" in head[:1024]
        case ".mp3":
            return head.startswith(b"ID3") or (
                len(head) >= 2 and head[0] == 0xFF and head[1] & 0xE0 == 0xE0
            )
        case ".m4a":
            return head[4:8] == b"ftyp" and head[8:12] in _M4A_BRANDS
    return False


def _text_problem(data: bytes) -> str | None:
    if b"\x00" in data:
        return "Text files may not contain NUL bytes"
    try:
        data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return "Text files must be UTF-8"
    return None


def check_upload(extension: str, head: bytes, full: bytes | None = None) -> FileKind:
    """Validate an upload. `head` is its first bytes; `full` is the whole content for
    text formats (needed to check encoding and structure). Raises UnsupportedFileError."""
    kind = kind_for_extension(extension)
    if kind is None:
        allowed = ", ".join(sorted(ext.lstrip(".") for ext in ALLOWED_EXTENSIONS))
        raise UnsupportedFileError(f"Files of this type are not allowed. Allowed: {allowed}.")
    if not kind.text:
        if not _binary_signature_ok(kind.extension, head):
            raise UnsupportedFileError(
                f"The file content does not match the {extension.lstrip('.')} format."
            )
        return kind
    data = full if full is not None else head
    problem = _text_problem(data)
    if problem:
        raise UnsupportedFileError(problem)
    if kind.extension == ".json":
        try:
            json.loads(data.decode("utf-8-sig"))
        except ValueError:
            raise UnsupportedFileError("The file is not valid JSON.") from None
    if kind.extension == ".svg" and not _SVG_ROOT.search(data[:65536]):
        raise UnsupportedFileError("The file content does not match the svg format.")
    return kind


_UNSAFE_NAME = re.compile(r'[\\/:*?"<>|#^\[\]\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]')


def safe_filename(raw: str, *, max_stem: int = 120) -> str:
    """A vault-safe filename from an uploaded name: directory parts dropped, forbidden
    characters replaced, no leading dot, extension lowercased. May still need a free name."""
    name = unicodedata.normalize("NFC", raw).replace("\\", "/").rsplit("/", 1)[-1]
    name = _UNSAFE_NAME.sub("-", name)
    name = " ".join(name.split()).lstrip(". ")
    stem, dot, extension = name.rpartition(".")
    if not dot:
        stem, extension = name, ""
    stem = stem.rstrip(" .")[:max_stem].rstrip(" .") or "attachment"
    if stem.split(".", 1)[0].upper() in RESERVED_NAMES:
        stem = f"{stem}-file"  # CON.png is not a valid name on Windows (Obsidian sync)
    return f"{stem}.{extension.lower()}" if extension else stem

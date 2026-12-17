"""Errors raised by the vault filesystem subsystem.

They subclass the domain errors in `app.core.exceptions`, so they render as Problem
Details. Messages never contain absolute filesystem paths.
"""

from __future__ import annotations

from app.core.exceptions import (
    ConflictError,
    FileTypeNotAllowedError,
    ForbiddenError,
    InvalidPathError,
    NotFoundError,
    PathExistsError,
    PayloadTooLargeError,
)

__all__ = [
    "FileChangedOnDiskError",
    "FileTooLargeError",
    "InvalidPathError",
    "UnsafePathError",
    "UnsupportedFileError",
    "VaultEntryNotFoundError",
    "VaultPathExistsError",
]


class VaultPathExistsError(PathExistsError):
    """The target exists, compared case-insensitively after NFC normalization."""


class VaultEntryNotFoundError(NotFoundError):
    pass


class UnsafePathError(ForbiddenError):
    code = "unsafe_path"
    title = "Unsafe path"


class FileChangedOnDiskError(ConflictError):
    """The file's bytes differ from the revision the write was based on."""

    code = "file_changed_on_disk"
    title = "The file changed on disk"


class FileTooLargeError(PayloadTooLargeError):
    pass


class UnsupportedFileError(FileTypeNotAllowedError):
    pass

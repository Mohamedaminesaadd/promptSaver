"""`VaultStorage`: the only code that touches files inside a vault (CLAUDE.md rule 2).

Every operation walks from the vault root with directory file descriptors, opening each
segment with `O_NOFOLLOW`. A symbolic link anywhere in a path is refused for reads and
writes alike, and swapping a folder for a symlink while an operation runs cannot redirect
it outside the vault (no check-then-use race on the path string).

Writes are atomic: a temporary file in the same folder, flushed and fsynced, then
`os.replace`, then an fsync of the folder. Paths that exist on disk in NFD form (for
example files copied from macOS) are found from their NFC `VaultPath`. Uniqueness is
case-insensitive, like on macOS and Windows.

This class is synchronous; services call it through `asyncio.to_thread`.
"""

from __future__ import annotations

import errno
import hashlib
import os
import secrets
import shutil
import stat
import tarfile
import unicodedata
from collections.abc import Iterable, Iterator
from contextlib import contextmanager, suppress
from dataclasses import dataclass, field
from pathlib import Path
from typing import BinaryIO, Final

from app.vault.exceptions import (
    FileChangedOnDiskError,
    FileTooLargeError,
    InvalidPathError,
    UnsafePathError,
    VaultEntryNotFoundError,
    VaultPathExistsError,
)
from app.vault.path import TRASH_FOLDER, VaultPath, path_key

_DIR_FLAGS: Final = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
_READ_FLAGS: Final = os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK
_TMP_FLAGS: Final = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC
TEMP_SUFFIX: Final = ".promptos-tmp"
_CHUNK: Final = 1024 * 1024


class _Unset:
    pass


ANY_REVISION: Final = _Unset()
"""Pass as `expected_sha256` to skip the on-disk revision check."""


@dataclass(frozen=True)
class FileInfo:
    size: int
    mtime_ns: int
    sha256: str | None = None


@dataclass(frozen=True)
class DirEntry:
    name: str  # NFC
    is_dir: bool
    is_file: bool
    is_symlink: bool
    size: int
    mtime_ns: int


@dataclass(frozen=True)
class WalkEntry:
    path: VaultPath
    size: int
    mtime_ns: int


@dataclass
class WalkResult:
    files: list[WalkEntry] = field(default_factory=list)
    folders: list[VaultPath] = field(default_factory=list)
    skipped: list[tuple[str, str]] = field(default_factory=list)  # (relative path, reason)


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def is_ignored_name(name: str) -> bool:
    """Hidden entries (`.trash`, `.obsidian`, `.git`, temporary files) are never indexed."""
    return name.startswith(".")


class VaultStorage:
    def __init__(self, root: Path) -> None:
        resolved = Path(os.path.realpath(root))
        if not resolved.is_dir():
            raise FileNotFoundError("The vault directory does not exist")
        self._root = resolved

    @classmethod
    def open(cls, root: Path, *, create: bool = False) -> VaultStorage:
        if create:
            root.mkdir(parents=True, exist_ok=True)
        return cls(root)

    @property
    def root(self) -> Path:
        """Absolute root; for logs and process wiring only, never for API responses."""
        return self._root

    # --- descriptor walking ------------------------------------------------------------

    def _open_root(self) -> int:
        return os.open(self._root, os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)

    @staticmethod
    def _actual_name(dir_fd: int, name: str) -> str | None:
        """The on-disk spelling of `name` (NFC or NFD), or None when absent."""
        try:
            os.stat(name, dir_fd=dir_fd, follow_symlinks=False)
        except FileNotFoundError:
            pass
        else:
            return name
        with os.scandir(dir_fd) as entries:
            for entry in entries:
                if unicodedata.normalize("NFC", entry.name) == name:
                    return entry.name
        return None

    @staticmethod
    def _same_key_entries(dir_fd: int, name: str) -> list[str]:
        """On-disk names in the folder that equal `name` case-insensitively."""
        key = path_key(name)
        with os.scandir(dir_fd) as entries:
            return [entry.name for entry in entries if path_key(entry.name) == key]

    @staticmethod
    def _open_subdir(dir_fd: int, name: str) -> int:
        try:
            return os.open(name, _DIR_FLAGS, dir_fd=dir_fd)
        except NotADirectoryError:
            raise InvalidPathError("A file is in the way of this folder path") from None
        except OSError as exc:
            if exc.errno == errno.ELOOP:
                raise UnsafePathError("Paths may not go through a symbolic link") from None
            raise

    @contextmanager
    def _dir_fd(self, folder: VaultPath, *, create: bool = False) -> Iterator[int]:
        fd = self._open_root()
        try:
            for segment in folder.parts:
                actual = self._actual_name(fd, segment)
                if actual is None:
                    if not create:
                        raise VaultEntryNotFoundError("The folder does not exist")
                    if self._same_key_entries(fd, segment):
                        raise VaultPathExistsError(
                            "A folder with the same name in different case exists"
                        )
                    try:
                        os.mkdir(segment, 0o755, dir_fd=fd)
                    except FileExistsError:
                        pass
                    else:
                        os.fsync(fd)
                    actual = segment
                next_fd = self._open_subdir(fd, actual)
                os.close(fd)
                fd = next_fd
            yield fd
        finally:
            os.close(fd)

    @staticmethod
    def _lstat(dir_fd: int, name: str) -> os.stat_result:
        return os.stat(name, dir_fd=dir_fd, follow_symlinks=False)

    def _open_regular(self, dir_fd: int, name: str) -> int:
        try:
            info = self._lstat(dir_fd, name)
        except FileNotFoundError:
            raise VaultEntryNotFoundError("The file does not exist") from None
        if stat.S_ISLNK(info.st_mode):
            raise UnsafePathError("Paths may not go through a symbolic link")
        if not stat.S_ISREG(info.st_mode):
            raise InvalidPathError("The path is not a regular file")
        try:
            fd = os.open(name, _READ_FLAGS, dir_fd=dir_fd)
        except OSError as exc:
            if exc.errno == errno.ELOOP:
                raise UnsafePathError("Paths may not go through a symbolic link") from None
            raise
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            os.close(fd)
            raise InvalidPathError("The path is not a regular file")
        return fd

    # --- reading ------------------------------------------------------------------------

    def stat(self, path: VaultPath) -> DirEntry | None:
        try:
            with self._dir_fd(path.parent) as dir_fd:
                actual = self._actual_name(dir_fd, path.name)
                if actual is None:
                    return None
                info = self._lstat(dir_fd, actual)
        except VaultEntryNotFoundError:
            return None
        return DirEntry(
            name=path.name,
            is_dir=stat.S_ISDIR(info.st_mode),
            is_file=stat.S_ISREG(info.st_mode),
            is_symlink=stat.S_ISLNK(info.st_mode),
            size=info.st_size,
            mtime_ns=info.st_mtime_ns,
        )

    def exists(self, path: VaultPath) -> bool:
        return path.is_root or self.stat(path) is not None

    def exists_ignore_case(self, path: VaultPath) -> bool:
        """True when an entry with the same name in any letter case exists (the uniqueness
        rule of the vault, as on macOS and Windows)."""
        return path.is_root or self._case_variant_exists(path)

    def read_bytes(self, path: VaultPath) -> tuple[bytes, FileInfo]:
        with self._dir_fd(path.parent) as dir_fd:
            actual = self._actual_name(dir_fd, path.name)
            if actual is None:
                raise VaultEntryNotFoundError("The file does not exist")
            fd = self._open_regular(dir_fd, actual)
            with os.fdopen(fd, "rb") as handle:
                info = os.fstat(handle.fileno())
                data = handle.read()
        return data, FileInfo(len(data), info.st_mtime_ns, sha256_hex(data))

    def file_sha256(self, path: VaultPath) -> str | None:
        """Hash of the file on disk, or None when it does not exist."""
        try:
            with self._dir_fd(path.parent) as dir_fd:
                actual = self._actual_name(dir_fd, path.name)
                if actual is None:
                    return None
                fd = self._open_regular(dir_fd, actual)
                with os.fdopen(fd, "rb") as handle:
                    digest = hashlib.sha256()
                    while chunk := handle.read(_CHUNK):
                        digest.update(chunk)
                    return digest.hexdigest()
        except VaultEntryNotFoundError:
            return None

    def iter_chunks(self, path: VaultPath, chunk_size: int = 64 * 1024) -> Iterator[bytes]:
        """Stream a file. The descriptor is opened before the first chunk is produced."""
        with self._dir_fd(path.parent) as dir_fd:
            actual = self._actual_name(dir_fd, path.name)
            if actual is None:
                raise VaultEntryNotFoundError("The file does not exist")
            fd = self._open_regular(dir_fd, actual)
        handle = os.fdopen(fd, "rb")

        def generate() -> Iterator[bytes]:
            with handle:
                while chunk := handle.read(chunk_size):
                    yield chunk

        return generate()

    def list_dir(self, folder: VaultPath) -> list[DirEntry]:
        entries: list[DirEntry] = []
        with self._dir_fd(folder) as dir_fd, os.scandir(dir_fd) as scan:
            for entry in scan:
                info = entry.stat(follow_symlinks=False)
                entries.append(
                    DirEntry(
                        name=unicodedata.normalize("NFC", entry.name),
                        is_dir=stat.S_ISDIR(info.st_mode),
                        is_file=stat.S_ISREG(info.st_mode),
                        is_symlink=stat.S_ISLNK(info.st_mode),
                        size=info.st_size,
                        mtime_ns=info.st_mtime_ns,
                    )
                )
        return sorted(entries, key=lambda item: item.name)

    def walk(self, folder: VaultPath | None = None) -> WalkResult:
        """Every indexable file and folder under `folder` (default: the whole vault).

        Hidden entries are pruned, symbolic links and names that break the path rules are
        reported in `skipped`, and of two names equal case-insensitively only the first (in
        sorted order) is kept.
        """
        start = folder or VaultPath.root()
        result = WalkResult()
        with self._dir_fd(start) as start_fd:
            self._walk_dir(start_fd, start, result)
        return result

    def _walk_dir(self, dir_fd: int, folder: VaultPath, result: WalkResult) -> None:
        with os.scandir(dir_fd) as scan:
            names = sorted(entry.name for entry in scan)
        seen: set[str] = set()
        subfolders: list[tuple[str, VaultPath]] = []
        for raw_name in names:
            if is_ignored_name(raw_name):
                continue
            relative = f"{folder.value}/{raw_name}" if folder.value else raw_name
            try:
                child = folder.child(unicodedata.normalize("NFC", raw_name))
            except InvalidPathError as exc:
                result.skipped.append((relative, exc.detail or "invalid name"))
                continue
            name_key = path_key(child.name)
            if name_key in seen:
                result.skipped.append((child.value, "case-insensitive duplicate name"))
                continue
            seen.add(name_key)
            info = self._lstat(dir_fd, raw_name)
            if stat.S_ISLNK(info.st_mode):
                result.skipped.append((child.value, "symbolic link"))
            elif stat.S_ISDIR(info.st_mode):
                result.folders.append(child)
                subfolders.append((raw_name, child))
            elif stat.S_ISREG(info.st_mode):
                result.files.append(WalkEntry(child, info.st_size, info.st_mtime_ns))
            else:
                result.skipped.append((child.value, "not a regular file"))
        for raw_name, child in subfolders:
            sub_fd = self._open_subdir(dir_fd, raw_name)
            try:
                self._walk_dir(sub_fd, child, result)
            finally:
                os.close(sub_fd)

    # --- writing ------------------------------------------------------------------------

    def write_atomic(
        self,
        path: VaultPath,
        data: bytes,
        *,
        expected_sha256: str | _Unset | None = ANY_REVISION,
    ) -> FileInfo:
        """Write a whole file atomically.

        `expected_sha256` is the revision the write is based on: a hash means the file must
        currently have exactly that content, None means it must not exist yet. A mismatch
        raises `FileChangedOnDiskError` and leaves the file untouched.
        """
        if path.is_root:
            raise InvalidPathError("Cannot write to the vault root")
        with self._dir_fd(path.parent, create=True) as dir_fd:
            actual = self._actual_name(dir_fd, path.name)
            if actual is None:
                if self._same_key_entries(dir_fd, path.name):
                    raise VaultPathExistsError("A file with the same name in different case exists")
            else:
                existing = self._lstat(dir_fd, actual)
                if stat.S_ISLNK(existing.st_mode):
                    raise UnsafePathError("Paths may not go through a symbolic link")
                if not stat.S_ISREG(existing.st_mode):
                    raise VaultPathExistsError("A folder exists at this path")
            if not isinstance(expected_sha256, _Unset):
                current = self._hash_entry(dir_fd, actual) if actual else None
                if current != expected_sha256:
                    if expected_sha256 is None:
                        raise VaultPathExistsError("A file already exists at this path")
                    raise FileChangedOnDiskError("The file changed on disk since it was read")
            target = actual or path.name
            mode = stat.S_IMODE(self._lstat(dir_fd, actual).st_mode) if actual else None
            self._replace_with(dir_fd, target, [data], mode=mode)
            info = self._lstat(dir_fd, target)
        return FileInfo(info.st_size, info.st_mtime_ns, sha256_hex(data))

    def write_new(
        self, path: VaultPath, chunks: Iterable[bytes], *, max_bytes: int | None = None
    ) -> FileInfo:
        """Stream a new file (attachments). Fails if the path exists case-insensitively."""
        with self._dir_fd(path.parent, create=True) as dir_fd:
            if self._same_key_entries(dir_fd, path.name):
                raise VaultPathExistsError("A file with this name already exists")
            digest, size = self._replace_with(dir_fd, path.name, chunks, max_bytes=max_bytes)
            info = self._lstat(dir_fd, path.name)
        return FileInfo(size, info.st_mtime_ns, digest)

    def _hash_entry(self, dir_fd: int, name: str) -> str:
        fd = self._open_regular(dir_fd, name)
        with os.fdopen(fd, "rb") as handle:
            digest = hashlib.sha256()
            while chunk := handle.read(_CHUNK):
                digest.update(chunk)
            return digest.hexdigest()

    def _replace_with(
        self,
        dir_fd: int,
        target: str,
        chunks: Iterable[bytes],
        *,
        mode: int | None = None,
        max_bytes: int | None = None,
    ) -> tuple[str, int]:
        temp = f".{target[:180]}.{secrets.token_hex(6)}{TEMP_SUFFIX}"
        fd = os.open(temp, _TMP_FLAGS, 0o644, dir_fd=dir_fd)
        digest = hashlib.sha256()
        size = 0
        try:
            with os.fdopen(fd, "wb") as handle:
                if mode is not None:
                    os.fchmod(handle.fileno(), mode)
                for chunk in chunks:
                    size += len(chunk)
                    if max_bytes is not None and size > max_bytes:
                        raise FileTooLargeError(
                            f"The file is larger than the {max_bytes // (1024 * 1024)} MB limit."
                        )
                    digest.update(chunk)
                    handle.write(chunk)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temp, target, src_dir_fd=dir_fd, dst_dir_fd=dir_fd)
        except BaseException:
            with suppress(FileNotFoundError):
                os.unlink(temp, dir_fd=dir_fd)
            raise
        os.fsync(dir_fd)
        return digest.hexdigest(), size

    def make_dirs(self, folder: VaultPath) -> bool:
        """Create a folder and its parents. Returns False when it already existed."""
        if folder.is_root:
            return False
        existed = self.exists(folder)
        with self._dir_fd(folder, create=True):
            pass
        return not existed

    def move(self, source: VaultPath, target: VaultPath) -> None:
        """Rename or move a file or folder. Never overwrites; a change of case only is
        done through a temporary name, so it also works on case-insensitive filesystems."""
        if source.is_root or target.is_root:
            raise InvalidPathError("The vault root cannot be moved")
        if target.key != source.key and target.is_within(source):
            raise InvalidPathError("A folder cannot be moved inside itself")
        with self._dir_fd(source.parent) as src_fd:
            src_name = self._actual_name(src_fd, source.name)
            if src_name is None:
                raise VaultEntryNotFoundError("The source does not exist")
            if stat.S_ISLNK(self._lstat(src_fd, src_name).st_mode):
                raise UnsafePathError("Paths may not go through a symbolic link")
            with self._dir_fd(target.parent, create=True) as dst_fd:
                clashes = self._same_key_entries(dst_fd, target.name)
                same_entry = target.key == source.key
                if clashes and not same_entry:
                    raise VaultPathExistsError("Something already exists at the target path")
                if same_entry:
                    if src_name == target.name:
                        return
                    temp = f".{secrets.token_hex(8)}{TEMP_SUFFIX}"
                    os.rename(src_name, temp, src_dir_fd=src_fd, dst_dir_fd=src_fd)
                    os.rename(temp, target.name, src_dir_fd=src_fd, dst_dir_fd=dst_fd)
                else:
                    os.rename(src_name, target.name, src_dir_fd=src_fd, dst_dir_fd=dst_fd)
                os.fsync(dst_fd)
            os.fsync(src_fd)

    def free_trash_path(self, original: VaultPath, *, is_dir: bool) -> VaultPath:
        """`.trash/<original path>`, with ` 2`, ` 3`… (before a file's extension) when an
        earlier deletion already used that name."""
        candidate = VaultPath.system(TRASH_FOLDER, original)
        counter = 2
        while self._case_variant_exists(candidate):
            if is_dir or not original.suffix:
                name = f"{original.name} {counter}"
            else:
                name = f"{original.stem} {counter}{original.name[len(original.stem) :]}"
            candidate = VaultPath.system(TRASH_FOLDER, original.with_name(name))
            counter += 1
        return candidate

    def _case_variant_exists(self, path: VaultPath) -> bool:
        try:
            with self._dir_fd(path.parent) as dir_fd:
                return bool(self._same_key_entries(dir_fd, path.name))
        except VaultEntryNotFoundError:
            return False

    def move_to_trash(self, path: VaultPath) -> VaultPath:
        entry = self.stat(path)
        if entry is None:
            raise VaultEntryNotFoundError("The item does not exist")
        target = self.free_trash_path(path, is_dir=entry.is_dir)
        self.move(path, target)
        return target

    def purge(self, path: VaultPath) -> None:
        """Permanently delete a file or folder inside `.trash/`."""
        if not path.is_system or path.parts[0] != TRASH_FOLDER or len(path.parts) < 2:
            raise InvalidPathError("Only items in the trash can be deleted permanently")
        with self._dir_fd(path.parent) as dir_fd:
            actual = self._actual_name(dir_fd, path.name)
            if actual is None:
                return
            info = self._lstat(dir_fd, actual)
            if stat.S_ISDIR(info.st_mode):
                shutil.rmtree(actual, dir_fd=dir_fd)
            else:
                os.unlink(actual, dir_fd=dir_fd)
            os.fsync(dir_fd)
        self.remove_empty_parents(path.parent, stop_at=VaultPath.system(TRASH_FOLDER))

    def remove_empty_parents(self, folder: VaultPath, *, stop_at: VaultPath) -> None:
        current = folder
        while not current.is_root and current.key != stop_at.key and current.is_within(stop_at):
            try:
                with self._dir_fd(current.parent) as dir_fd:
                    actual = self._actual_name(dir_fd, current.name)
                    if actual is None:
                        return
                    os.rmdir(actual, dir_fd=dir_fd)
            except (OSError, VaultEntryNotFoundError):
                return
            current = current.parent

    # --- archives -----------------------------------------------------------------------

    def add_to_tar(self, archive: tarfile.TarFile, prefix: str) -> tuple[int, int]:
        """Add the whole vault (system folders included, temporary files and symbolic
        links excluded) under `prefix/`. Returns (file count, total bytes)."""
        count = 0
        total = 0
        for dirpath, dirnames, filenames, dir_fd in os.fwalk(self._root, follow_symlinks=False):
            relative = os.path.relpath(dirpath, self._root)
            base = prefix if relative == "." else f"{prefix}/{relative}"
            dirnames.sort()
            for name in sorted(filenames):
                if name.endswith(TEMP_SUFFIX):
                    continue
                info = os.stat(name, dir_fd=dir_fd, follow_symlinks=False)
                if not stat.S_ISREG(info.st_mode):
                    continue
                fd = os.open(name, _READ_FLAGS, dir_fd=dir_fd)
                with os.fdopen(fd, "rb") as handle:
                    member = tarfile.TarInfo(f"{base}/{name}")
                    member.size = info.st_size
                    member.mtime = int(info.st_mtime)
                    member.mode = stat.S_IMODE(info.st_mode)
                    archive.addfile(member, _LimitedReader(handle, info.st_size))
                count += 1
                total += info.st_size
        return count, total


class _LimitedReader:
    """Reads at most `size` bytes, so a file growing during the backup stays consistent
    with the size recorded in its tar header."""

    def __init__(self, handle: BinaryIO, size: int) -> None:
        self._handle = handle
        self._remaining = size

    def read(self, size: int = -1) -> bytes:
        if self._remaining <= 0:
            return b""
        wanted = self._remaining if size < 0 else min(size, self._remaining)
        data = self._handle.read(wanted)
        self._remaining -= len(data)
        return data

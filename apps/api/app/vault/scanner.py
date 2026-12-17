"""Snapshots of what is on disk, compared against the index by the reconciliation service
(ARCHITECTURE.md §8.5). Pure filesystem reads through `VaultStorage`."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field

from app.vault.exceptions import InvalidPathError
from app.vault.path import SYSTEM_FOLDERS, VaultPath
from app.vault.storage import VaultStorage, WalkEntry, WalkResult, is_ignored_name


@dataclass
class VaultSnapshot:
    notes: dict[str, WalkEntry] = field(default_factory=dict)  # path key → entry
    attachments: dict[str, WalkEntry] = field(default_factory=dict)
    folders: dict[str, VaultPath] = field(default_factory=dict)
    skipped: list[tuple[str, str]] = field(default_factory=list)
    # Keys (with their subtrees) this snapshot is authoritative for. None = the whole vault.
    scope: set[str] | None = None

    def covers(self, key: str) -> bool:
        if self.scope is None:
            return True
        return any(key == item or key.startswith(item + "/") for item in self.scope)

    def add(self, walk: WalkResult) -> None:
        for entry in walk.files:
            target = self.notes if entry.path.is_markdown else self.attachments
            target[entry.path.key] = entry
        for folder in walk.folders:
            self.folders[folder.key] = folder
        self.skipped.extend(walk.skipped)


def scan_vault(storage: VaultStorage) -> VaultSnapshot:
    snapshot = VaultSnapshot()
    snapshot.add(storage.walk())
    return snapshot


def _is_indexable(path: VaultPath) -> bool:
    return not any(is_ignored_name(part) for part in path.parts)


def scan_paths(storage: VaultStorage, relative_paths: Iterable[str]) -> VaultSnapshot:
    """Snapshot limited to the given paths (watcher batches). A folder covers its whole
    subtree; a path that no longer exists stays in scope so its index rows are removed."""
    scope: set[str] = set()
    snapshot = VaultSnapshot(scope=scope)
    for raw in sorted(set(relative_paths)):
        try:
            path = VaultPath.from_disk(raw)
        except InvalidPathError:
            continue
        if path.parts[0] in SYSTEM_FOLDERS or not _is_indexable(path):
            continue
        scope.add(path.key)
        entry = storage.stat(path)
        if entry is None or entry.is_symlink:
            continue
        if entry.is_dir:
            snapshot.folders[path.key] = path
            snapshot.add(storage.walk(path))
        elif entry.is_file:
            target = snapshot.notes if path.is_markdown else snapshot.attachments
            target[path.key] = WalkEntry(path, entry.size, entry.mtime_ns)
    return snapshot

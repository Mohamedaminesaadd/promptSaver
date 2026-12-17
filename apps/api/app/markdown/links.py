"""Link targets: parsing, normalization and deterministic resolution (ARCHITECTURE.md §8.4).

Pure functions. The resolver works on candidate lists the service loads from the index:

1. A target with `/` matches the exact path, then paths ending with `/target`.
2. Otherwise the basename (filename without `.md`).
3. Otherwise an alias (PromptOS extension, spec §6.5).
Ties go to the candidate closest to the source note's folder, then the shortest path,
then alphabetical order.
"""

from __future__ import annotations

import posixpath
import re
import unicodedata
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from urllib.parse import unquote
from uuid import UUID

from app.vault.path import path_key

_SCHEME = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*:")


@dataclass(frozen=True)
class WikiTarget:
    target: str
    fragment: str | None
    display: str | None


def split_wikilink(inner: str) -> WikiTarget:
    """`Folder/Note#Heading|Display` → (`Folder/Note`, `Heading`, `Display`)."""
    head, bar, display = inner.partition("|")
    target, hash_mark, fragment = head.partition("#")
    return WikiTarget(
        target=unicodedata.normalize("NFC", target.strip()),
        fragment=(fragment.strip() or None) if hash_mark else None,
        display=(display.strip() or None) if bar else None,
    )


def strip_markdown_suffix(target: str) -> str:
    return target[:-3] if target.lower().endswith(".md") else target


def link_key(target: str) -> str:
    """Normalized lookup key: NFC, casefolded, without `.md` or surrounding slashes."""
    cleaned = unicodedata.normalize("NFC", target.strip()).strip("/")
    return path_key(strip_markdown_suffix(cleaned))


def is_note_target(target: str) -> bool:
    """`[[Note]]`, `[[Folder/Note]]` and `[[Note.md]]` point at notes; `[[a.png]]` does not."""
    name = target.rsplit("/", 1)[-1]
    dot = name.rfind(".")
    return dot <= 0 or name[dot:].lower() == ".md"


def local_markdown_target(href: str, source_folder: str) -> tuple[str, str | None] | None:
    """Vault path (and fragment) of a local Markdown link, or None for external links."""
    if not href or href.startswith(("#", "//")) or _SCHEME.match(href):
        return None
    path, _, fragment = href.partition("#")
    path = unquote(path.split("?", 1)[0])
    if not path:
        return None
    if path.startswith("/"):
        joined = posixpath.normpath(path.lstrip("/"))
    else:
        joined = posixpath.normpath(posixpath.join(source_folder, path) if source_folder else path)
    if joined in {".", ""} or joined == ".." or joined.startswith("../"):
        return None
    return unicodedata.normalize("NFC", joined), (unquote(fragment) or None)


@dataclass(frozen=True)
class Candidate:
    id: UUID
    path: str  # vault path of the note or attachment
    key: str  # path key without the `.md` suffix for notes, full key for attachments


def _common_segments(left: Sequence[str], right: Sequence[str]) -> int:
    count = 0
    for a, b in zip(left, right, strict=False):
        if a != b:
            break
        count += 1
    return count


def _folder_parts(key: str) -> tuple[str, ...]:
    head = posixpath.dirname(key)
    return tuple(head.split("/")) if head else ()


def choose(source_folder_key: str, candidates: Iterable[Candidate]) -> Candidate | None:
    source = tuple(source_folder_key.split("/")) if source_folder_key else ()
    best: tuple[tuple[int, int, int, str], Candidate] | None = None
    for candidate in candidates:
        rank = (
            -_common_segments(source, _folder_parts(candidate.key)),
            candidate.key.count("/"),
            len(candidate.path),
            candidate.key,
        )
        if best is None or rank < best[0]:
            best = (rank, candidate)
    return best[1] if best else None


@dataclass
class LinkIndex:
    """In-memory lookup tables for resolving many links at once."""

    by_path: dict[str, Candidate]
    by_basename: dict[str, list[Candidate]]
    by_alias: dict[str, list[Candidate]]
    attachments_by_path: dict[str, Candidate]
    attachments_by_name: dict[str, list[Candidate]]

    @classmethod
    def empty(cls) -> LinkIndex:
        return cls({}, {}, {}, {}, {})

    def add_note(self, candidate: Candidate, aliases: Iterable[str] = ()) -> None:
        self.by_path[candidate.key] = candidate
        basename = candidate.key.rsplit("/", 1)[-1]
        self.by_basename.setdefault(basename, []).append(candidate)
        for alias in aliases:
            self.by_alias.setdefault(path_key(alias), []).append(candidate)

    def add_attachment(self, candidate: Candidate) -> None:
        self.attachments_by_path[candidate.key] = candidate
        name = candidate.key.rsplit("/", 1)[-1]
        self.attachments_by_name.setdefault(name, []).append(candidate)

    def resolve_note(
        self, key: str, source_folder_key: str, *, exact_only: bool = False
    ) -> Candidate | None:
        if "/" in key:
            exact = self.by_path.get(key)
            if exact or exact_only:
                return exact
            basename = key.rsplit("/", 1)[-1]
            suffix = "/" + key
            matches = [
                item for item in self.by_basename.get(basename, []) if item.key.endswith(suffix)
            ]
            return choose(source_folder_key, matches)
        found = choose(source_folder_key, self.by_basename.get(key, []))
        if found:
            return found
        return choose(source_folder_key, self.by_alias.get(key, []))

    def resolve_attachment(
        self, key: str, source_folder_key: str, *, exact_only: bool = False
    ) -> Candidate | None:
        if "/" in key:
            exact = self.attachments_by_path.get(key)
            if exact or exact_only:
                return exact
            name = key.rsplit("/", 1)[-1]
            suffix = "/" + key
            matches = [
                item for item in self.attachments_by_name.get(name, []) if item.key.endswith(suffix)
            ]
            return choose(source_folder_key, matches)
        return choose(source_folder_key, self.attachments_by_name.get(key, []))

    def shortest_note_link(self, candidate: Candidate) -> str:
        """Shortest link text that resolves to `candidate` from anywhere: the filename
        when it is unique, otherwise the shortest unique path suffix (spec §6.5)."""
        path = strip_markdown_suffix(candidate.path)
        parts = path.split("/")
        basename = candidate.key.rsplit("/", 1)[-1]
        others = [item for item in self.by_basename.get(basename, []) if item.id != candidate.id]
        for size in range(1, len(parts) + 1):
            suffix_key = "/".join(candidate.key.split("/")[-size:])
            if not any(
                item.key == suffix_key or item.key.endswith("/" + suffix_key) for item in others
            ):
                return "/".join(parts[-size:])
        return path

    def shortest_attachment_link(self, candidate: Candidate) -> str:
        parts = candidate.path.split("/")
        name = candidate.key.rsplit("/", 1)[-1]
        others = [
            item for item in self.attachments_by_name.get(name, []) if item.id != candidate.id
        ]
        for size in range(1, len(parts) + 1):
            suffix_key = "/".join(candidate.key.split("/")[-size:])
            if not any(
                item.key == suffix_key or item.key.endswith("/" + suffix_key) for item in others
            ):
                return "/".join(parts[-size:])
        return candidate.path


def note_lookup_key(path: str) -> str:
    """Key of a note in the link index: path without `.md`, casefolded."""
    return path_key(strip_markdown_suffix(path))


def path_suffix_keys(path: str) -> set[str]:
    """Every key a link could use to reach this note: `c`, `b/c`, `a/b/c`."""
    parts = note_lookup_key(path).split("/")
    return {"/".join(parts[index:]) for index in range(len(parts))}


def format_wikilink(target: str, fragment: str | None, display: str | None, *, embed: bool) -> str:
    text = target + (f"#{fragment}" if fragment else "") + (f"|{display}" if display else "")
    return f"{'!' if embed else ''}[[{text}]]"

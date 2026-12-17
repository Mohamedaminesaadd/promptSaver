"""Turns a note file into index rows, and keeps link targets resolved (ARCHITECTURE.md §8.3
and §8.4). Every write path (web, external, import, restore, rebuild) indexes through here.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from app.markdown.links import LinkIndex, path_suffix_keys
from app.markdown.parser import LinkRef, ParsedNote, parse_note
from app.models import Note
from app.repositories.index_repository import note_search_vector
from app.services.vault.context import WriteContext, mtime_datetime
from app.vault.path import VaultPath, path_key
from app.vault.storage import FileInfo

_FILE_EXTENSION = re.compile(r"\.([A-Za-z0-9]{1,10})$")


def has_file_extension(target_key: str) -> bool:
    """`image.png` names a file; `Note`, `Note.md` and `v1.2 release` name notes."""
    name = target_key.rsplit("/", 1)[-1]
    match = _FILE_EXTENSION.search(name)
    if match is None:
        return False
    return match.start() > 0 and match.group(1).lower() != "md"


def resolve_target(
    links: LinkIndex, kind: str, target_key: str, source_folder_key: str
) -> tuple[uuid.UUID | None, uuid.UUID | None]:
    """(note id, attachment id) a link points at. Markdown links resolve by exact path;
    wikilinks and embeds by path, then filename (closest folder, then shortest path), then
    alias (DATABASE_SCHEMA.md §6, ARCHITECTURE.md §8.4)."""
    exact = kind == "markdown"
    if has_file_extension(target_key):
        attachment = links.resolve_attachment(target_key, source_folder_key, exact_only=exact)
        if attachment is not None:
            return None, attachment.id
    note = links.resolve_note(target_key, source_folder_key, exact_only=exact)
    return (note.id if note else None), None


def resolve_ref(links: LinkIndex, ref: LinkRef, source_folder_key: str) -> uuid.UUID | None:
    note_id, attachment_id = resolve_target(links, ref.kind, ref.target_key, source_folder_key)
    return note_id or attachment_id


def note_keys(path: str, aliases: Iterable[str] = ()) -> set[str]:
    """Link keys that could reach a note at `path` (path suffixes and aliases)."""
    return path_suffix_keys(path) | {path_key(alias) for alias in aliases}


def attachment_keys(path: str) -> set[str]:
    parts = path_key(path).split("/")
    return {"/".join(parts[index:]) for index in range(len(parts))}


@dataclass(frozen=True)
class IndexedNote:
    id: uuid.UUID
    path: VaultPath
    parsed: ParsedNote
    revision: str


def parse_for(path: VaultPath, text: str) -> ParsedNote:
    return parse_note(text, basename=path.stem, folder=path.parent.value)


async def upsert_note_row(
    ctx: WriteContext,
    *,
    note_id: uuid.UUID,
    path: VaultPath,
    text: str,
    info: FileInfo,
    existing: Note | None,
    version: int,
    id_in_file: bool,
    created_fallback: datetime | None = None,
    parsed: ParsedNote | None = None,
) -> IndexedNote:
    """Insert or update the note row, its aliases, tags and chunks. Links are written by
    `write_links` once every changed note of the operation has a row."""
    if info.sha256 is None:
        raise ValueError("The file hash is required to index a note")
    parsed = parsed or parse_for(path, text)
    mtime = mtime_datetime(info.mtime_ns)
    created = parsed.created or (existing.created_at if existing else None) or created_fallback
    meta_text = " ".join([*parsed.aliases, *(tag.display.replace("/", " ") for tag in parsed.tags)])
    values: dict[str, Any] = {
        "vault_id": ctx.vault_id,
        "path": path.value,
        "path_key": path.key,
        "folder": path.parent.value,
        "basename": path.stem,
        "basename_key": path_key(path.stem),
        "title": parsed.title,
        "type": parsed.type,
        "frontmatter": parsed.frontmatter,
        "frontmatter_error": parsed.frontmatter_error,
        "id_in_file": id_in_file,
        "favorite": parsed.favorite,
        "ai_excluded": parsed.ai_excluded or _excluded_by_path(ctx, path),
        "revision": info.sha256,
        "version": version,
        "size_bytes": info.size,
        "word_count": parsed.word_count,
        "excerpt": parsed.excerpt,
        "plain_text": parsed.plain_text,
        "search_vector": note_search_vector(parsed.title, meta_text, parsed.plain_text),
        "created_at": created or mtime,
        "updated_at": parsed.updated or mtime,
        "file_mtime": mtime,
        "indexed_at": ctx.now,
        "deleted_at": None,
    }
    if existing is None:
        await ctx.index.insert_note({"id": note_id, **values})
    else:
        await ctx.index.update_note(note_id, values)
    await ctx.index.replace_aliases(
        ctx.vault_id, note_id, [(alias, path_key(alias)) for alias in parsed.aliases]
    )
    await ctx.index.replace_tags(
        ctx.vault_id, note_id, [(tag.name, tag.display, tag.source) for tag in parsed.tags]
    )
    await ctx.index.replace_chunks(
        ctx.vault_id,
        note_id,
        [
            (
                chunk.ordinal,
                chunk.heading_path,
                chunk.text,
                chunk.token_estimate,
                chunk.content_hash,
            )
            for chunk in parsed.chunks
        ],
    )
    await ensure_folder_rows(ctx, path.parent)
    ctx.invalidate_links()
    return IndexedNote(note_id, path, parsed, info.sha256)


def _excluded_by_path(ctx: WriteContext, path: VaultPath) -> bool:
    excluded = ctx.vault.settings.get("ai_excluded_paths") if ctx.vault.settings else None
    if not isinstance(excluded, list):
        return False
    for item in excluded:
        if isinstance(item, str) and item.strip():
            key = path_key(item.strip().strip("/"))
            if path.key == key or path.key.startswith(key + "/"):
                return True
    return False


async def write_links(ctx: WriteContext, notes: Iterable[IndexedNote]) -> None:
    links = await ctx.link_index()
    for note in notes:
        folder_key = note.path.parent.key
        rows = []
        for ref in note.parsed.links:
            target_note, target_attachment = resolve_target(
                links, ref.kind, ref.target_key, folder_key
            )
            rows.append(
                {
                    "target_note_id": target_note,
                    "target_attachment_id": target_attachment,
                    "kind": ref.kind,
                    "target_raw": ref.target_raw[:2000],
                    "target_key": ref.target_key[:2000],
                    "fragment": ref.fragment[:2000] if ref.fragment else None,
                    "display_text": ref.display[:2000] if ref.display else None,
                    "ordinal": ref.ordinal,
                    "line": ref.line,
                }
            )
        await ctx.index.replace_links(ctx.vault_id, note.id, rows)


async def relink(
    ctx: WriteContext,
    *,
    keys: Iterable[str] = (),
    note_ids: Iterable[uuid.UUID] = (),
    attachment_ids: Iterable[uuid.UUID] = (),
    everything: bool = False,
) -> int:
    """Re-resolve the links that could change after notes or attachments appeared, moved
    or disappeared. Returns how many links changed target."""
    rows = await ctx.index.links_to_reresolve(
        ctx.vault_id,
        keys=set(keys),
        note_ids=set(note_ids),
        attachment_ids=set(attachment_ids),
        everything=everything,
    )
    if not rows:
        return 0
    links = await ctx.link_index()
    changed = 0
    for row in rows:
        target = resolve_target(links, row.kind, row.target_key, path_key(row.source_folder))
        if target != (row.target_note_id, row.target_attachment_id):
            await ctx.index.set_link_target(row.id, *target)
            changed += 1
    return changed


async def ensure_folder_rows(ctx: WriteContext, folder: VaultPath) -> None:
    """Folder rows for `folder` and every parent, plus the root."""
    rows = [("", "")]
    current = folder
    while not current.is_root:
        rows.append((current.value, current.key))
        current = current.parent
    await ctx.index.ensure_folders(ctx.vault_id, rows)

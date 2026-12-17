"""Deterministic Markdown indexer (ARCHITECTURE.md §8.3). Pure: text in, data out.

`parse_note` reads an Obsidian note and extracts what the index needs: frontmatter
properties, headings and anchors, block ids, wikilinks, embeds, local Markdown links,
frontmatter links, inline and frontmatter tags, tasks, plain text, word count, an excerpt
and heading-based chunks of about 400 to 800 tokens. Links and tags inside code are ignored.
"""

from __future__ import annotations

import hashlib
import math
import re
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from markdown_it.token import Token

from app.core.ids import parse_uuid
from app.markdown.frontmatter import parse_frontmatter, timestamp_value
from app.markdown.inline import build_markdown
from app.markdown.links import (
    is_note_target,
    link_key,
    local_markdown_target,
    split_wikilink,
)
from app.markdown.tags import clean_tag, frontmatter_aliases, frontmatter_list, tag_key

NOTE_TYPES = ("note", "prompt", "project", "collection", "template")
NoteType = Literal["note", "prompt", "project", "collection", "template"]
LinkKind = Literal["wikilink", "embed", "markdown", "property"]

CHUNK_MIN_TOKENS = 400
CHUNK_MAX_TOKENS = 800
EXCERPT_CHARS = 200
UTF8_BOM = "﻿"

_MD = build_markdown()
_BLOCK_ID = re.compile(r"(?:^|\s)\^([A-Za-z0-9-]+)\s*$")
_TASK = re.compile(r"^\[( |x|X)\]\s+")
_WORD = re.compile(r"\w+(?:['\u2019-]\w+)*")
_WIKILINK_IN_TEXT = re.compile(r"(!?)\[\[([^\[\]\n]+?)\]\]")
_WHITESPACE = re.compile(r"\s+")
_SPACES = re.compile(r"[ \t]{2,}")
_ANCHOR_DROP = re.compile(r"[^\w\- ]")


@dataclass(frozen=True)
class Heading:
    level: int
    text: str
    anchor: str
    line: int


@dataclass(frozen=True)
class BlockId:
    id: str
    line: int


@dataclass(frozen=True)
class LinkRef:
    kind: LinkKind
    target_raw: str  # as written inside the brackets or parentheses
    target: str  # path or name part, without fragment and display text
    target_key: str
    fragment: str | None
    display: str | None
    line: int
    ordinal: int
    to_note: bool  # False for embeds and links of non-Markdown files
    exact_path: bool  # Markdown links resolve by exact path only


@dataclass(frozen=True)
class Task:
    text: str
    checked: bool
    line: int


@dataclass(frozen=True)
class TagRef:
    name: str  # normalized key
    display: str
    source: Literal["frontmatter", "inline"]


@dataclass(frozen=True)
class Chunk:
    ordinal: int
    heading_path: tuple[str, ...]
    text: str
    token_estimate: int
    content_hash: str


@dataclass(frozen=True)
class ParsedNote:
    has_frontmatter: bool
    frontmatter: dict[str, Any]
    frontmatter_error: str | None
    body_offset: int
    newline: str
    file_id: UUID | None
    title: str
    type: NoteType
    favorite: bool
    ai_excluded: bool
    created: datetime | None
    updated: datetime | None
    aliases: tuple[str, ...]
    tags: tuple[TagRef, ...]
    headings: tuple[Heading, ...]
    block_ids: tuple[BlockId, ...]
    links: tuple[LinkRef, ...]
    tasks: tuple[Task, ...]
    plain_text: str
    word_count: int
    excerpt: str | None
    chunks: tuple[Chunk, ...]


def decode_note(data: bytes) -> tuple[str, bool]:
    """UTF-8 text without BOM, and whether a BOM was present. Raises UnicodeDecodeError."""
    text = data.decode("utf-8")
    if text.startswith(UTF8_BOM):
        return text[1:], True
    return text, False


def encode_note(text: str, *, bom: bool) -> bytes:
    return ((UTF8_BOM if bom else "") + text).encode("utf-8")


def heading_anchor(text: str) -> str:
    slug = _ANCHOR_DROP.sub("", unicodedata.normalize("NFC", text).casefold()).strip()
    return re.sub(r"[\s]+", "-", slug)


def estimate_tokens(text: str) -> int:
    return math.ceil(len(text) / 4) if text else 0


# --- token walking -------------------------------------------------------------------------


@dataclass
class _Section:
    heading_path: tuple[str, ...]
    blocks: list[str] = field(default_factory=list)


@dataclass
class _Walk:
    line_base: int
    source_folder: str
    headings: list[Heading] = field(default_factory=list)
    block_ids: list[BlockId] = field(default_factory=list)
    links: list[LinkRef] = field(default_factory=list)
    tasks: list[Task] = field(default_factory=list)
    inline_tags: list[str] = field(default_factory=list)
    paragraphs: list[str] = field(default_factory=list)
    sections: list[_Section] = field(default_factory=lambda: [_Section(())])
    stack: list[tuple[int, str]] = field(default_factory=list)
    anchors: dict[str, int] = field(default_factory=dict)

    def line(self, token_map: list[int] | None, offset: int = 0) -> int:
        start = token_map[0] if token_map else 0
        return self.line_base + start + offset + 1

    def add_link(self, ref: LinkRef) -> None:
        self.links.append(ref)


def _inline_text(walk: _Walk, inline: Token, block_map: list[int] | None) -> str:
    pieces: list[str] = []
    offset = 0  # line breaks seen so far inside this inline block
    for child in inline.children or []:
        kind = child.type
        meta = child.meta or {}
        if kind in {"text", "code_inline"}:
            pieces.append(child.content)
        elif kind in {"softbreak", "hardbreak"}:
            offset += 1
            pieces.append(" " if kind == "softbreak" else "\n")
        elif kind == "image":
            pieces.append(child.content)
            src = str(child.attrGet("src") or "")
            _add_markdown_link(walk, src, embed=True, line=walk.line(block_map, offset))
        elif kind == "link_open":
            href = str(child.attrGet("href") or "")
            _add_markdown_link(walk, href, embed=False, line=walk.line(block_map, offset))
        elif kind == "wikilink":
            target = split_wikilink(child.content)
            embed = bool(meta.get("embed"))
            line = walk.line(block_map, int(meta.get("line_offset", offset)))
            _add_wikilink(walk, child.content, embed=embed, line=line, kind=None)
            if not embed:
                pieces.append(target.display or target.target)
        elif kind == "tag":
            walk.inline_tags.append(child.content)
            pieces.append(f"#{child.content}")
    return _SPACES.sub(" ", "".join(pieces))


def _add_wikilink(
    walk: _Walk, inner: str, *, embed: bool, line: int, kind: LinkKind | None
) -> None:
    parts = split_wikilink(inner)
    if not parts.target and parts.fragment:
        return  # [[#Heading]] links inside the same note
    to_note = is_note_target(parts.target)
    walk.add_link(
        LinkRef(
            kind=kind or ("embed" if embed else "wikilink"),
            target_raw=inner,
            target=parts.target,
            target_key=link_key(parts.target),
            fragment=parts.fragment,
            display=parts.display,
            line=line,
            ordinal=len(walk.links),
            to_note=to_note,
            exact_path=False,
        )
    )


def _add_markdown_link(walk: _Walk, href: str, *, embed: bool, line: int) -> None:
    resolved = local_markdown_target(href, walk.source_folder)
    if resolved is None:
        return
    path, fragment = resolved
    to_note = is_note_target(path) and not embed
    # Markdown links and images both resolve by exact path, so both are kind "markdown"
    # ("embed" is reserved for `![[…]]`, which resolves like a wikilink).
    walk.add_link(
        LinkRef(
            kind="markdown",
            target_raw=href,
            target=path,
            target_key=link_key(path),
            fragment=fragment,
            display=None,
            line=line,
            ordinal=len(walk.links),
            to_note=to_note,
            exact_path=True,
        )
    )


def _walk_tokens(walk: _Walk, tokens: list[Token]) -> None:
    pending_heading: int | None = None
    for index, token in enumerate(tokens):
        kind = token.type
        if kind == "heading_open":
            pending_heading = int(token.tag[1])
            continue
        if kind == "inline":
            block_map = token.map or _nearest_map(tokens, index)
            text = _inline_text(walk, token, block_map)
            if pending_heading is not None:
                _open_heading(walk, pending_heading, text.strip(), walk.line(block_map))
                pending_heading = None
                continue
            text = _strip_block_id(walk, token, text, block_map)
            if (
                index >= 2
                and tokens[index - 1].type == "paragraph_open"
                and tokens[index - 2].type == "list_item_open"
            ):
                match = _TASK.match(text)
                if match:
                    text = text[match.end() :]
                    walk.tasks.append(
                        Task(text.strip(), match.group(1) != " ", walk.line(block_map))
                    )
            stripped = text.strip()
            if stripped:
                walk.sections[-1].blocks.append(stripped)
            if stripped and index and tokens[index - 1].type == "paragraph_open":
                walk.paragraphs.append(stripped)
        elif kind in {"fence", "code_block"} and token.content.strip():
            walk.sections[-1].blocks.append(token.content.rstrip("\n"))


def _nearest_map(tokens: list[Token], index: int) -> list[int] | None:
    for position in range(index, -1, -1):
        if tokens[position].map:
            return tokens[position].map
    return None


def _strip_block_id(walk: _Walk, token: Token, text: str, block_map: list[int] | None) -> str:
    match = _BLOCK_ID.search(token.content)
    if not match:
        return text
    end_line = (block_map[1] - 1) if block_map else 0
    walk.block_ids.append(BlockId(match.group(1), walk.line_base + end_line + 1))
    marker = f"^{match.group(1)}"
    stripped = text.rstrip()
    return stripped[: -len(marker)].rstrip() if stripped.endswith(marker) else text


def _open_heading(walk: _Walk, level: int, text: str, line: int) -> None:
    anchor = heading_anchor(text) or "section"
    count = walk.anchors.get(anchor, 0)
    walk.anchors[anchor] = count + 1
    unique = anchor if count == 0 else f"{anchor}-{count}"
    walk.headings.append(Heading(level, text, unique, line))
    while walk.stack and walk.stack[-1][0] >= level:
        walk.stack.pop()
    walk.stack.append((level, text))
    section = _Section(tuple(item[1] for item in walk.stack))
    if text:
        section.blocks.append(text)
    walk.sections.append(section)


# --- chunks ----------------------------------------------------------------------------------


def _split_large(blocks: list[str]) -> list[list[str]]:
    pieces: list[list[str]] = []
    current: list[str] = []
    size = 0
    max_chars = CHUNK_MAX_TOKENS * 4
    for block in blocks:
        if len(block) > max_chars:
            if current:
                pieces.append(current)
                current, size = [], 0
            words = block.split(" ")
            part: list[str] = []
            part_size = 0
            for word in words:
                if part and part_size + len(word) + 1 > max_chars:
                    pieces.append([" ".join(part)])
                    part, part_size = [], 0
                part.append(word)
                part_size += len(word) + 1
            if part:
                pieces.append([" ".join(part)])
            continue
        if current and size + len(block) + 2 > max_chars:
            pieces.append(current)
            current, size = [], 0
        current.append(block)
        size += len(block) + 2
    if current:
        pieces.append(current)
    return pieces


def build_chunks(sections: list[_Section]) -> list[Chunk]:
    merged: list[_Section] = []
    for section in sections:
        if not section.blocks:
            continue
        if merged:
            previous = merged[-1]
            text_size = estimate_tokens("\n\n".join(previous.blocks))
            next_size = estimate_tokens("\n\n".join(section.blocks))
            descendant = section.heading_path[: len(previous.heading_path)] == previous.heading_path
            if (
                descendant
                and text_size < CHUNK_MIN_TOKENS
                and text_size + next_size <= CHUNK_MAX_TOKENS
            ):
                previous.blocks.extend(section.blocks)
                continue
        merged.append(_Section(section.heading_path, list(section.blocks)))
    chunks: list[Chunk] = []
    for section in merged:
        for blocks in _split_large(section.blocks):
            text = "\n\n".join(blocks)
            digest = hashlib.sha256(
                ("\x1f".join(section.heading_path) + "\x1e" + text).encode("utf-8")
            ).hexdigest()
            chunks.append(
                Chunk(len(chunks), section.heading_path, text, estimate_tokens(text), digest)
            )
    return chunks


# --- frontmatter-derived fields ----------------------------------------------------------------


def _property_links(walk: _Walk, data: Any) -> None:
    if isinstance(data, str):
        for match in _WIKILINK_IN_TEXT.finditer(data):
            _add_wikilink(walk, match.group(2), embed=bool(match.group(1)), line=1, kind="property")
    elif isinstance(data, dict):
        for key, value in data.items():
            if key not in {"id", "title", "created", "updated", "type"}:
                _property_links(walk, value)
    elif isinstance(data, list):
        for item in data:
            _property_links(walk, item)


def _excerpt(paragraphs: list[str]) -> str | None:
    text = _WHITESPACE.sub(" ", " ".join(paragraphs)).strip()
    if not text:
        return None
    if len(text) <= EXCERPT_CHARS:
        return text
    cut = text[:EXCERPT_CHARS]
    space = cut.rfind(" ")
    return (cut[:space] if space > EXCERPT_CHARS // 2 else cut).rstrip(" ,;:") + "…"


def parse_note(text: str, *, basename: str, folder: str = "") -> ParsedNote:
    """Index a note. `text` has no BOM; `basename` is the filename without `.md`;
    `folder` is the note's vault folder (for relative Markdown links)."""
    frontmatter, span = parse_frontmatter(text)
    body_start = span.body_start if span else 0
    body = text[body_start:]
    walk = _Walk(line_base=text.count("\n", 0, body_start), source_folder=folder)
    data = frontmatter.data

    if not frontmatter.error:
        _property_links(walk, data)
    _walk_tokens(walk, _MD.parse(body))

    title_value = data.get("title")
    title = (
        unicodedata.normalize("NFC", title_value).strip()
        if isinstance(title_value, str) and title_value.strip()
        else basename
    )
    type_value = data.get("type")
    note_type: NoteType = type_value if type_value in NOTE_TYPES else "note"

    tags: dict[tuple[str, str], TagRef] = {}
    raw_tags = frontmatter_list(data.get("tags")) + frontmatter_list(data.get("tag"))
    for raw in raw_tags:
        cleaned = clean_tag(raw)
        if cleaned:
            tags.setdefault(
                (tag_key(cleaned), "frontmatter"), TagRef(tag_key(cleaned), cleaned, "frontmatter")
            )
    for raw in walk.inline_tags:
        tags.setdefault((tag_key(raw), "inline"), TagRef(tag_key(raw), raw, "inline"))

    aliases: list[str] = []
    for alias in frontmatter_aliases(data.get("aliases")) + frontmatter_aliases(data.get("alias")):
        if alias not in aliases:
            aliases.append(alias)

    plain_text = "\n\n".join(block for section in walk.sections for block in section.blocks)
    ai_value = data.get("ai")
    return ParsedNote(
        has_frontmatter=frontmatter.present,
        frontmatter=data,
        frontmatter_error=frontmatter.error,
        body_offset=body_start,
        newline="\r\n" if "\r\n" in text else "\n",
        file_id=parse_uuid(data.get("id")),
        title=title,
        type=note_type,
        favorite=data.get("favorite") is True,
        ai_excluded=isinstance(ai_value, str) and ai_value.strip().lower() == "exclude",
        created=timestamp_value(data.get("created")),
        updated=timestamp_value(data.get("updated")),
        aliases=tuple(aliases),
        tags=tuple(tags.values()),
        headings=tuple(walk.headings),
        block_ids=tuple(walk.block_ids),
        links=tuple(walk.links),
        tasks=tuple(walk.tasks),
        plain_text=plain_text,
        word_count=len(_WORD.findall(plain_text)),
        excerpt=_excerpt(walk.paragraphs),
        chunks=tuple(build_chunks(walk.sections)),
    )

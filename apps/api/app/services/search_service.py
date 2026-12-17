"""Full-text search (API_DESIGN.md §5.8 and §7, Phase 3 subset).

The query text supports words (matched as prefixes), "quoted phrases", `-excluded` terms,
and the filters `tag:`, `path:`, `type:` and `is:favorite`. Query-string filters are
combined with the ones written in the text. Phase 5 extends the grammar.
"""

from __future__ import annotations

import re
import shlex
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal

from app.core.cursor import decode_cursor, encode_cursor
from app.core.exceptions import BadRequestError
from app.markdown.tags import clean_tag, tag_key
from app.repositories.search_repository import (
    HIGHLIGHT_START,
    HIGHLIGHT_STOP,
    SearchFilters,
    SearchRepository,
    SearchTerms,
)
from app.schemas.search import Highlight, SearchHit, SearchResponse
from app.services.access import VaultAccess
from app.services.vault.context import VaultRuntime
from app.services.vault.presenters import summaries
from app.services.vault.service import page_size
from app.vault.path import VaultPath

MAX_QUERY_CHARS = 500
MAX_TERMS = 20
_WORD = re.compile(r"\w", re.UNICODE)
_NOTE_TYPES = {"note", "prompt", "project", "collection", "template"}


class InvalidQueryError(BadRequestError):
    code = "invalid_query"
    title = "Invalid search query"


@dataclass
class ParsedQuery:
    terms: SearchTerms
    tags: list[str] = field(default_factory=list)
    folder: str | None = None
    type: str | None = None
    favorite: bool | None = None


def _split(text: str) -> list[str]:
    try:
        return shlex.split(text, posix=True)
    except ValueError:  # unbalanced quotes: treat them as plain characters
        return text.replace('"', " ").replace("'", " ").split()


def parse_query(text: str) -> ParsedQuery:
    if len(text) > MAX_QUERY_CHARS:
        raise InvalidQueryError(f"Search queries may have at most {MAX_QUERY_CHARS} characters")
    words: list[str] = []
    phrases: list[str] = []
    excluded: list[str] = []
    parsed = ParsedQuery(terms=SearchTerms())
    # shlex drops quotes, so phrases are found first and replaced by placeholders.
    phrase_pattern = re.compile(r'(-?)"([^"]+)"')
    for negative, phrase in phrase_pattern.findall(text):
        if _WORD.search(phrase):
            (excluded if negative else phrases).append(phrase.strip())
    remainder = phrase_pattern.sub(" ", text)
    for token in _split(remainder):
        negative = token.startswith("-") and len(token) > 1
        body = token[1:] if negative else token
        name, colon, value = body.partition(":")
        lowered = name.lower()
        if colon and value and lowered in {"tag", "path", "type", "is"}:
            if lowered == "tag":
                cleaned = clean_tag(value.lstrip("#"))
                if cleaned:
                    parsed.tags.append(tag_key(cleaned))
            elif lowered == "path":
                parsed.folder = VaultPath.parse(value.strip("/"), allow_root=True).key
            elif lowered == "type":
                if value.lower() not in _NOTE_TYPES:
                    raise InvalidQueryError(f"Unknown note type {value!r}")
                parsed.type = value.lower()
            elif lowered == "is" and value.lower() == "favorite":
                parsed.favorite = not negative
            continue
        if not _WORD.search(body):
            continue
        (excluded if negative else words).append(body)
    if len(words) + len(phrases) + len(excluded) > MAX_TERMS:
        raise InvalidQueryError(f"Search queries may have at most {MAX_TERMS} terms")
    parsed.terms = SearchTerms(words=words, phrases=phrases, excluded=excluded)
    return parsed


def highlight(headline: str | None, field_name: Literal["title", "content"]) -> Highlight | None:
    """Turn ts_headline markers into a plain snippet plus character ranges, so the client
    renders highlights without ever interpreting note text as HTML."""
    if not headline or HIGHLIGHT_START not in headline:
        return None
    snippet: list[str] = []
    ranges: list[tuple[int, int]] = []
    position = 0
    start: int | None = None
    for char in headline:
        if char == HIGHLIGHT_START:
            start = position
        elif char == HIGHLIGHT_STOP:
            if start is not None and position > start:
                ranges.append((start, position))
            start = None
        else:
            snippet.append(char)
            position += 1
    return Highlight(field=field_name, snippet="".join(snippet), ranges=[list(r) for r in ranges])


class SearchService:
    def __init__(self, runtime: VaultRuntime) -> None:
        self._runtime = runtime

    async def search(
        self,
        access: VaultAccess,
        *,
        q: str,
        field_name: Literal["all", "title", "content"],
        folder: str | None,
        type: str | None,
        tag: str | None,
        favorite: bool | None,
        created_from: datetime | None,
        created_to: datetime | None,
        updated_from: datetime | None,
        updated_to: datetime | None,
        cursor: str | None,
        limit: int | None,
    ) -> SearchResponse:
        size = page_size(limit)
        parsed = parse_query(q.strip())
        payload = decode_cursor(cursor, kind="search")
        offset = 0
        if payload is not None:
            raw_offset = payload.get("o")
            offset = raw_offset if isinstance(raw_offset, int) else -1
            if offset < 0 or payload.get("q") != q:
                raise BadRequestError("The cursor was made for another query")
        tags = list(parsed.tags)
        if tag:
            cleaned = clean_tag(tag.lstrip("#"))
            if cleaned:
                tags.append(tag_key(cleaned))
        folder_key = parsed.folder
        if folder:
            folder_key = VaultPath.parse(folder.strip("/"), allow_root=True).key
        if type and type not in _NOTE_TYPES:
            raise InvalidQueryError(f"Unknown note type {type!r}")
        filters = SearchFilters(
            folder=folder_key or None,
            type=type or parsed.type,
            tags=tags,
            favorite=favorite if favorite is not None else parsed.favorite,
            created_from=created_from,
            created_to=created_to,
            updated_from=updated_from,
            updated_to=updated_to,
        )
        async with self._runtime.read(access) as ctx:
            rows = await SearchRepository(ctx.session).search(
                ctx.vault.id,
                parsed.terms,
                filters,
                field=field_name,
                offset=offset,
                limit=size + 1,
            )
            items = await summaries(ctx.index, [row.note for row in rows[:size]])
        hits: list[SearchHit] = []
        for row, item in zip(rows[:size], items, strict=True):
            highlights = [
                found
                for found in (
                    highlight(row.title_headline, "title"),
                    highlight(row.content_headline, "content"),
                )
                if found is not None
            ]
            hits.append(SearchHit(note=item, score=round(row.score, 6), highlights=highlights))
        next_cursor = (
            encode_cursor({"k": "search", "q": q, "o": offset + size}) if len(rows) > size else None
        )
        return SearchResponse(items=hits, next_cursor=next_cursor)

"""Rewrite link targets inside a note without touching anything else (pure).

Used when notes or attachments move: only the target part of each affected link changes.
Fragments (`#Heading`, `#^block`), display text, embeds, angle brackets and link titles are
kept as written. Links are located by the line the parser reported, so identical text in
code blocks elsewhere is never modified.
"""

from __future__ import annotations

import posixpath
import re
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass
from functools import partial
from urllib.parse import quote

from app.markdown.frontmatter import split_frontmatter
from app.markdown.links import local_markdown_target
from app.markdown.parser import LinkRef
from app.vault.path import path_key

_MARKDOWN_DESTINATION = re.compile(r"\]\(\s*(<[^<>\n]*>|[^\s()<>]+)")
_SAFE_URL_CHARS = "/._-~()!*'"


@dataclass(frozen=True)
class LinkEdit:
    ref: LinkRef
    # Wikilinks, embeds and property links: the new link text (path or name, no fragment).
    # Markdown links: the new vault path of the target.
    new_target: str


def _wikilink_inner(raw: str, new_target: str) -> str:
    """Replace the target part of `Target#Fragment|Display`, keeping the rest verbatim."""
    cut = len(raw)
    for marker in ("#", "|"):
        position = raw.find(marker)
        if position != -1:
            cut = min(cut, position)
    target = raw[:cut].strip()
    if target.lower().endswith(".md") and not new_target.lower().endswith(".md"):
        new_target += ".md"
    return new_target + raw[cut:]


def relative_href(target_path: str, source_folder: str, *, angle: bool, absolute: bool) -> str:
    """A Markdown link destination for `target_path` written from `source_folder`."""
    if absolute:
        relative = "/" + target_path
    else:
        relative = posixpath.relpath(target_path, source_folder or ".")
    if angle:
        return relative
    return quote(relative, safe=_SAFE_URL_CHARS)


def _rewrite_markdown_line(line: str, edit: LinkEdit, source_folder: str, new_folder: str) -> str:
    wanted = path_key(edit.ref.target)

    def replace(match: re.Match[str]) -> str:
        destination = match.group(1)
        angle = destination.startswith("<")
        inner = destination[1:-1] if angle else destination
        resolved = local_markdown_target(inner, source_folder)
        if resolved is None or path_key(resolved[0]) != wanted:
            return match.group(0)
        _, hash_mark, fragment = inner.partition("#")
        new = relative_href(
            edit.new_target, new_folder, angle=angle, absolute=inner.startswith("/")
        )
        if hash_mark:
            new += "#" + fragment
        prefix = match.group(0)[: match.start(1) - match.start(0)]
        return prefix + (f"<{new}>" if angle else new)

    return _MARKDOWN_DESTINATION.sub(replace, line)


_CODE_SPAN = re.compile(r"(`+)(?!`).*?(?<!`)\1(?!`)")


def _outside_code(line: str, change: Callable[[str], str]) -> str:
    """Apply `change` to the parts of a line that are not inline code spans."""
    parts: list[str] = []
    position = 0
    for match in _CODE_SPAN.finditer(line):
        parts.append(change(line[position : match.start()]))
        parts.append(match.group(0))
        position = match.end()
    parts.append(change(line[position:]))
    return "".join(parts)


def _rewrite_markdown_line_part(
    edit: LinkEdit, source_folder: str, target_folder: str, part: str
) -> str:
    return _rewrite_markdown_line(part, edit, source_folder, target_folder)


def _replace(old: str, new: str, part: str) -> str:
    return part.replace(old, new)


def rewrite_links(
    text: str, edits: list[LinkEdit], *, source_folder: str, new_folder: str | None = None
) -> str:
    """Apply `edits` to `text` (no BOM). `source_folder` is the folder the note's relative
    Markdown links were resolved from when the edits were computed; `new_folder` is where
    the note lives now (new relative links are written from there)."""
    target_folder = source_folder if new_folder is None else new_folder
    if not edits:
        return text
    lines = text.splitlines(keepends=True)
    span = split_frontmatter(text)
    frontmatter_lines = text.count("\n", 0, span.yaml_end) + 1 if span else 0
    for edit in edits:
        ref = edit.ref
        if ref.kind == "property":
            candidates = range(min(frontmatter_lines, len(lines)))
        else:
            candidates = range(ref.line - 1, ref.line) if 0 < ref.line <= len(lines) else range(0)
        for index in candidates:
            line = lines[index]
            if ref.kind == "markdown":
                lines[index] = _outside_code(
                    line, partial(_rewrite_markdown_line_part, edit, source_folder, target_folder)
                )
                continue
            old = f"[[{ref.target_raw}]]"
            if old not in line:
                # The parser normalizes to NFC; the file may use another form.
                normalized = unicodedata.normalize("NFC", line)
                if old not in normalized:
                    continue
                line = normalized
            replacement = f"[[{_wikilink_inner(ref.target_raw, edit.new_target)}]]"
            lines[index] = _outside_code(line, partial(_replace, old, replacement))
    return "".join(lines)


__all__ = ["LinkEdit", "relative_href", "rewrite_links"]

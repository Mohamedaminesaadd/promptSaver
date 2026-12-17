"""Frontmatter round-trips, link resolution and rewriting, tags and templates."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import pytest

from app.core.ids import uuid7
from app.markdown.frontmatter import FrontmatterEditError, parse_frontmatter, set_values
from app.markdown.links import Candidate, LinkIndex, link_key, split_wikilink
from app.markdown.parser import parse_note
from app.markdown.rewrite import LinkEdit, relative_href, rewrite_links
from app.markdown.tags import clean_tag, tag_key
from app.markdown.templates import render_template

# --- frontmatter -------------------------------------------------------------------------------

DOC = """---
# keep this comment
title: Note   # inline comment
tags: [a, b]
nested:
  key: value   # nested comment
unknown_key: 42
---
Body
"""


def test_set_values_touches_only_the_given_keys() -> None:
    updated = set_values(DOC, {"updated": "2026-12-16T10:00:00Z"})
    assert updated.startswith("---\n# keep this comment\ntitle: Note   # inline comment\n")
    assert "  key: value   # nested comment\n" in updated
    assert "unknown_key: 42\n" in updated
    assert "updated: " in updated
    assert updated.endswith("---\nBody\n")


def test_set_values_replaces_and_removes_keys() -> None:
    changed = set_values(DOC, {"tags": ["x"]}, remove=["unknown_key"])
    data, _ = parse_frontmatter(changed)
    assert data.data["tags"] == ["x"]
    assert "unknown_key" not in data.data
    assert "# keep this comment" in changed
    assert "nested:\n  key: value   # nested comment\n" in changed


def test_id_goes_first_when_added() -> None:
    note_id = str(uuid7())
    changed = set_values("---\ntitle: T\n---\nx\n", {"id": note_id})
    assert changed.startswith(f"---\nid: {note_id}\ntitle: T\n")


def test_frontmatter_is_created_when_missing() -> None:
    changed = set_values("# Heading\n", {"id": "x"})
    assert changed == "---\nid: x\n---\n# Heading\n"


def test_crlf_line_endings_are_preserved() -> None:
    doc = "---\r\ntitle: T\r\n---\r\nBody\r\n"
    changed = set_values(doc, {"updated": "2026"})
    assert "\n" not in changed.replace("\r\n", "")
    assert changed.endswith("---\r\nBody\r\n")


def test_invalid_yaml_is_never_rewritten() -> None:
    broken = "---\ntitle: [unclosed\n---\nBody\n"
    data, span = parse_frontmatter(broken)
    assert span is not None
    assert data.error
    with pytest.raises(FrontmatterEditError):
        set_values(broken, {"updated": "x"})


def test_unchanged_values_are_byte_identical() -> None:
    assert set_values(DOC, {}) == DOC


# --- links ---------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("inner", "target", "fragment", "display"),
    [
        ("Note", "Note", None, None),
        ("Note|Shown", "Note", None, "Shown"),
        ("Folder/Note#Heading|Shown", "Folder/Note", "Heading", "Shown"),
        ("Note#^block", "Note", "^block", None),
        ("image.png", "image.png", None, None),
    ],
)
def test_split_wikilink(inner: str, target: str, fragment: str | None, display: str | None) -> None:
    parsed = split_wikilink(inner)
    assert (parsed.target, parsed.fragment, parsed.display) == (target, fragment, display)


def _index(
    *paths: str, aliases: dict[str, list[str]] | None = None
) -> tuple[LinkIndex, dict[str, uuid.UUID]]:
    index = LinkIndex.empty()
    ids: dict[str, uuid.UUID] = {}
    for path in paths:
        candidate = Candidate(id=uuid7(), path=path, key=link_key(path))
        ids[path] = candidate.id
        index.add_note(candidate, (aliases or {}).get(path, []))
    return index, ids


def test_resolution_order() -> None:
    index, ids = _index(
        "Note.md", "A/Note.md", "A/B/Note.md", "Z/Other.md", aliases={"Z/Other.md": ["Nickname"]}
    )
    # Exact path wins.
    assert index.resolve_note(link_key("A/Note"), "").id == ids["A/Note.md"]  # type: ignore[union-attr]
    # Filename: the closest folder to the source wins.
    assert index.resolve_note("note", "a/b").id == ids["A/B/Note.md"]  # type: ignore[union-attr]
    assert index.resolve_note("note", "").id == ids["Note.md"]  # type: ignore[union-attr]
    # Path suffixes resolve.
    assert index.resolve_note("b/note", "").id == ids["A/B/Note.md"]  # type: ignore[union-attr]
    # Aliases come last.
    assert index.resolve_note("nickname", "").id == ids["Z/Other.md"]  # type: ignore[union-attr]
    assert index.resolve_note("missing", "") is None


def test_shortest_link_is_unambiguous() -> None:
    index, _ = _index("Unique.md", "A/Dup.md", "B/Dup.md")
    unique = index.by_path[link_key("Unique.md")]
    dup = index.by_path[link_key("B/Dup.md")]
    assert index.shortest_note_link(unique) == "Unique"
    assert index.shortest_note_link(dup) == "B/Dup"


def test_rewrite_wikilinks_keeps_fragments_and_display() -> None:
    text = "See [[Old]] and [[Old#Part|shown]] and ![[Old]].\n"
    parsed = parse_note(text, basename="Source")
    edits = [LinkEdit(ref, "New Name") for ref in parsed.links]
    assert rewrite_links(text, edits, source_folder="") == (
        "See [[New Name]] and [[New Name#Part|shown]] and ![[New Name]].\n"
    )


def test_rewrite_markdown_links_relative_to_the_new_folder() -> None:
    text = "A [link](Old.md#sec) and [spaced](<Old.md>).\n"
    parsed = parse_note(text, basename="Source", folder="Notes")
    edits = [LinkEdit(ref, "Archive/New note.md") for ref in parsed.links]
    rewritten = rewrite_links(text, edits, source_folder="Notes")
    assert (
        rewritten
        == "A [link](../Archive/New%20note.md#sec) and [spaced](<../Archive/New note.md>).\n"
    )
    assert relative_href("A/B.md", "A", angle=False, absolute=False) == "B.md"


def test_rewrite_leaves_code_untouched() -> None:
    text = "`[[Old]]` and [[Old]]\n\n```\n[[Old]]\n```\n"
    parsed = parse_note(text, basename="S")
    rewritten = rewrite_links(text, [LinkEdit(r, "New") for r in parsed.links], source_folder="")
    assert rewritten == "`[[Old]]` and [[New]]\n\n```\n[[Old]]\n```\n"


# --- tags and templates ------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        ("python", "python"),
        ("#python", "python"),
        ("Nested/Child", "Nested/Child"),
        ("123", None),
        ("v2", "v2"),
        ("has space", None),
        ("", None),
        ("café", "café"),
    ],
)
def test_clean_tag(raw: str, clean: str | None) -> None:
    assert clean_tag(raw) == clean


def test_tag_keys_are_case_insensitive() -> None:
    assert tag_key("Python/Advanced") == tag_key("python/advanced")


def test_render_template() -> None:
    now = datetime(2026, 12, 16, 9, 5, tzinfo=UTC)
    rendered = render_template(
        "# {{title}}\n{{date}} {{time}} {{date:DD/MM/YYYY}} {{unknown}}\n", title="T", now=now
    )
    assert rendered.startswith("# T\n2026-12-16 09:05 16/12/2026 ")
    assert "{{unknown}}" in rendered

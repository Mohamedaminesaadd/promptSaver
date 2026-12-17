"""Shared Markdown fixtures (packages/markdown-spec): the indexer's view of each `.md`
input must equal the `.json` next to it.

Regenerate the JSON after a deliberate syntax change with
`UPDATE_MARKDOWN_FIXTURES=1 pytest tests/unit/test_markdown_spec.py`, then review the diff:
the JSON is the contract other implementations (the browser preview) are tested against.
"""

from __future__ import annotations

import json
import os
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pytest

from app.core.config import PROJECT_ROOT
from app.markdown.parser import decode_note, parse_note

FIXTURES = PROJECT_ROOT / "packages" / "markdown-spec" / "fixtures"
SOURCE_FOLDER = "Notes/Sub"  # where every fixture is assumed to live in the vault


def _plain(value: Any) -> Any:
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, dict):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_plain(v) for v in value]
    return value


def index_view(path: Path) -> dict[str, Any]:
    text, bom = decode_note(path.read_bytes())
    parsed = parse_note(text, basename=path.stem, folder=SOURCE_FOLDER)
    return {
        "bom": bom,
        "newline": parsed.newline,
        "has_frontmatter": parsed.has_frontmatter,
        "frontmatter_valid": parsed.frontmatter_error is None,
        "frontmatter": _plain(parsed.frontmatter),
        "file_id": str(parsed.file_id) if parsed.file_id else None,
        "title": parsed.title,
        "type": parsed.type,
        "favorite": parsed.favorite,
        "created": _plain(parsed.created),
        "updated": _plain(parsed.updated),
        "aliases": list(parsed.aliases),
        "tags": [{"name": t.name, "display": t.display, "source": t.source} for t in parsed.tags],
        "headings": [
            {"level": h.level, "text": h.text, "anchor": h.anchor, "line": h.line}
            for h in parsed.headings
        ],
        "block_ids": [{"id": b.id, "line": b.line} for b in parsed.block_ids],
        "links": [
            {
                "kind": link.kind,
                "target": link.target,
                "fragment": link.fragment,
                "display": link.display,
                "line": link.line,
                "to_note": link.to_note,
                "exact_path": link.exact_path,
            }
            for link in parsed.links
        ],
        "tasks": [{"text": t.text, "checked": t.checked, "line": t.line} for t in parsed.tasks],
        "word_count": parsed.word_count,
        "excerpt": parsed.excerpt,
    }


FIXTURE_FILES = sorted(FIXTURES.glob("*.md"))


def test_fixtures_exist() -> None:
    assert len(FIXTURE_FILES) >= 8


@pytest.mark.parametrize("source", FIXTURE_FILES, ids=lambda p: p.stem)
def test_fixture(source: Path) -> None:
    expected_file = source.with_suffix(".json")
    actual = index_view(source)
    if os.environ.get("UPDATE_MARKDOWN_FIXTURES") == "1":
        expected_file.write_text(json.dumps(actual, indent=2, ensure_ascii=False) + "\n")
    expected = json.loads(expected_file.read_text(encoding="utf-8"))
    assert actual == expected

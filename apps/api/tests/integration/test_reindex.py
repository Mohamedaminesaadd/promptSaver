"""The index is derived data: it can be deleted and rebuilt from the Markdown files, and a
rebuild produces the same index as the one built by normal writes."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from app.services.external_changes import ExternalChanges
from app.services.vault.service import VaultService
from tests.conftest import ApiClient
from tests.integration.helpers import database, execute, scalar

pytestmark = pytest.mark.integration

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32

SNAPSHOT_QUERIES = {
    "notes": """
        SELECT id, path, path_key, title, type, favorite, revision, version, word_count,
               excerpt, ai_excluded, deleted_at IS NULL AS live, frontmatter
        FROM notes ORDER BY path_key""",
    "aliases": """
        SELECT n.path, a.alias FROM note_aliases a JOIN notes n ON n.id = a.note_id
        ORDER BY 1, 2""",
    "tags": """
        SELECT n.path, t.name FROM note_tags nt JOIN notes n ON n.id = nt.note_id
        JOIN tags t ON t.id = nt.tag_id ORDER BY 1, 2""",
    "links": """
        SELECT s.path, l.kind, l.target_raw, l.fragment, l.display_text, l.line,
               t.path AS target_note, a.path AS target_attachment
        FROM links l JOIN notes s ON s.id = l.source_note_id
        LEFT JOIN notes t ON t.id = l.target_note_id
        LEFT JOIN attachments a ON a.id = l.target_attachment_id
        ORDER BY 1, 6, 3""",
    "chunks": """
        SELECT n.path, c.ordinal, c.heading_path, c.content_hash
        FROM note_chunks c JOIN notes n ON n.id = c.note_id ORDER BY 1, 2""",
    "folders": "SELECT path FROM folders ORDER BY path_key",
    "attachments": "SELECT path, mime_type, size_bytes, sha256 FROM attachments ORDER BY path_key",
    "search": """
        SELECT path, search_vector::text FROM notes ORDER BY path_key""",
}


async def snapshot(owner: ApiClient) -> dict[str, list[Any]]:
    from sqlalchemy import text

    result: dict[str, list[Any]] = {}
    async with database(owner).sessionmaker() as session:
        for name, sql in SNAPSHOT_QUERIES.items():
            rows = (await session.execute(text(sql))).all()
            result[name] = [tuple(row) for row in rows]
    return result


@pytest.fixture
async def populated(owner: ApiClient, vault_dir: Path) -> ApiClient:
    upload = await owner.post(
        "/api/v1/attachments", files={"file": ("chart.png", PNG, "image/png")}
    )
    assert upload.status_code == 201
    notes = {
        "Programming/Rust/Ownership.md": (
            "---\naliases: [Borrowing]\ntags: [rust, learning/systems]\nfavorite: true\n---\n"
            "# Ownership\n\n## Moves\n\nValues move. #inline-tag\n\n![[chart.png]]\n"
        ),
        "Programming/Index.md": (
            "# Index\n\n- [[Ownership]]\n- [[Borrowing|alias link]]\n- [[Missing note]]\n"
            "- [md link](Rust/Ownership.md)\n- [[Ownership#Moves]]\n"
        ),
        "Prompts/Review.md": "---\ntype: prompt\n---\n# Review\n\nReview {{code}}.\n",
        "Empty folder note.md": "",
    }
    for path, content in notes.items():
        response = await owner.post("/api/v1/notes", json={"path": path, "content": content})
        assert response.status_code == 201, response.text
    await owner.post("/api/v1/folders", json={"path": "Projects/Empty"})
    return owner


def _vault_service(owner: ApiClient) -> VaultService:
    return owner.app.state.services.vault  # type: ignore[no-any-return]


async def _vault_access(owner: ApiClient) -> Any:
    vault_id = await scalar(owner, "SELECT id FROM vaults")
    return ExternalChanges.access(vault_id)


async def test_rebuild_matches_the_incremental_index(populated: ApiClient) -> None:
    before = await snapshot(populated)
    assert before["links"], "the corpus must contain links"
    service = _vault_service(populated)

    stats = await service.rebuild_index(await _vault_access(populated))
    after = await snapshot(populated)

    assert stats.created == len(before["notes"])
    # Attachments get new ids on a rebuild (their id is not stored in the file), so
    # attachments and links are compared by path, which is what users see.
    assert after == before


async def test_rebuild_is_idempotent(populated: ApiClient) -> None:
    service = _vault_service(populated)
    access = await _vault_access(populated)
    await service.rebuild_index(access)
    first = await snapshot(populated)
    await service.rebuild_index(access)
    assert await snapshot(populated) == first


async def test_index_can_be_deleted_and_rebuilt(populated: ApiClient) -> None:
    before = await snapshot(populated)
    revisions = await scalar(populated, "SELECT count(*) FROM revisions")
    await execute(
        populated,
        "TRUNCATE notes, note_aliases, note_tags, tags, links, note_chunks, folders, "
        "attachments CASCADE",
    )
    assert (await populated.get("/api/v1/notes")).json()["items"] == []

    await _vault_service(populated).reconcile_all(await _vault_access(populated))

    assert await snapshot(populated) == before
    # History is not derived data: it survives, and rebuilt notes keep their versions.
    assert await scalar(populated, "SELECT count(*) FROM revisions") == revisions


async def test_reconcile_without_changes_does_nothing(populated: ApiClient) -> None:
    service = _vault_service(populated)
    stats = await service.reconcile_all(await _vault_access(populated))
    assert stats.changed == 0
    changes = await scalar(populated, "SELECT count(*) FROM change_log")
    await service.reconcile_all(await _vault_access(populated))
    assert await scalar(populated, "SELECT count(*) FROM change_log") == changes


async def test_notes_without_frontmatter_id_keep_identity_across_rebuilds(
    owner: ApiClient, vault_dir: Path
) -> None:
    (vault_dir / "Plain.md").write_text("# No frontmatter at all\n")
    service = _vault_service(owner)
    access = await _vault_access(owner)
    await service.reconcile_all(access)
    first = await scalar(owner, "SELECT id FROM notes WHERE path = 'Plain.md'")
    await service.rebuild_index(access)
    assert await scalar(owner, "SELECT id FROM notes WHERE path = 'Plain.md'") == first
    # Indexing never rewrites the user's file.
    assert (vault_dir / "Plain.md").read_text() == "# No frontmatter at all\n"

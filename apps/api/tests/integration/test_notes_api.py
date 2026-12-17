"""Notes, folders, revisions, conflicts and trash through the HTTP API, verified on disk."""

from __future__ import annotations

import hashlib
import uuid
from pathlib import Path
from typing import Any

import pytest

from app.core.ids import uuid7
from tests.conftest import ApiClient
from tests.integration.helpers import add_user, scalar, second_client

pytestmark = pytest.mark.integration

FRONTMATTER_NOTE = """---
# my own comment
title: Decorators
custom_key: keep me
tags: [python]
---
# Decorators

Body text.
"""


async def create(owner: ApiClient, path: str, content: str | None = None, **extra: Any) -> Any:
    body: dict[str, Any] = {"path": path, **extra}
    if content is not None:
        body["content"] = content
    response = await owner.post("/api/v1/notes", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


# --- create and read ------------------------------------------------------------------------


async def test_create_writes_a_real_markdown_file(owner: ApiClient, vault_dir: Path) -> None:
    note = await create(owner, "Programming/Python/Decorators.md", FRONTMATTER_NOTE)

    file = vault_dir / "Programming" / "Python" / "Decorators.md"
    text = file.read_text(encoding="utf-8")
    assert note["path"] == "Programming/Python/Decorators.md"
    assert note["revision"] == sha(file)
    assert note["version"] == 1
    assert note["title"] == "Decorators"
    assert note["tags"] == ["python"]
    # The server stamps id and updated, and keeps everything else byte for byte.
    assert f"id: {note['id']}" in text
    assert "updated: " in text
    assert "# my own comment\n" in text
    assert "custom_key: keep me\n" in text
    assert "tags: [python]\n" in text
    assert text.endswith("# Decorators\n\nBody text.\n")
    uuid_value = uuid.UUID(note["id"])
    assert uuid_value.version == 7


async def test_create_without_content_uses_minimal_frontmatter(
    owner: ApiClient, vault_dir: Path
) -> None:
    response = await owner.post("/api/v1/notes", json={"folder": "Ideas", "title": "First: idea"})
    assert response.status_code == 201
    note = response.json()
    assert note["path"] == "Ideas/First idea.md"
    assert note["title"] == "First: idea"
    fm = note["frontmatter"]
    assert set(fm) >= {"id", "title", "created", "updated", "type"}
    assert (vault_dir / "Ideas" / "First idea.md").is_file()


async def test_create_is_idempotent_with_client_id(owner: ApiClient) -> None:
    note_id = str(uuid7())
    body = {"id": note_id, "path": "Idem.md", "content": "# Idem\n"}
    first = await owner.post("/api/v1/notes", json=body)
    second = await owner.post("/api/v1/notes", json=body)
    assert first.status_code == 201
    assert second.status_code == 200
    assert second.json()["id"] == note_id
    assert second.json()["version"] == 1
    assert await scalar(owner, "SELECT count(*) FROM notes") == 1


async def test_create_existing_path_conflicts_or_renames(owner: ApiClient, vault_dir: Path) -> None:
    await create(owner, "Same.md", "one\n")
    taken = await owner.post("/api/v1/notes", json={"path": "same.MD", "content": "two\n"})
    assert taken.status_code == 409
    assert taken.json()["code"] == "path_exists"
    renamed = await owner.post(
        "/api/v1/notes?on_conflict=rename", json={"path": "Same.md", "content": "two\n"}
    )
    assert renamed.status_code == 201
    assert renamed.json()["path"] == "Same 2.md"
    assert (vault_dir / "Same.md").read_text().endswith("one\n")


async def test_create_from_template(owner: ApiClient) -> None:
    template = await create(
        owner,
        "Templates/Meeting.md",
        "---\ntype: template\nnote_type: project\ntags: [meeting]\n---\n"
        "# {{title}}\n\nDate: {{date}}\n",
    )
    response = await owner.post(
        "/api/v1/notes",
        json={"folder": "Meetings", "title": "Kickoff", "template_id": template["id"]},
    )
    assert response.status_code == 201, response.text
    note = response.json()
    assert note["type"] == "project"
    assert note["tags"] == ["meeting"]
    assert "# Kickoff" in note["content"]
    assert "{{" not in note["content"]
    assert "note_type" not in note["frontmatter"]


async def test_get_note_json_markdown_and_etag(owner: ApiClient, vault_dir: Path) -> None:
    note = await create(owner, "Read.md", "# Read me\n")
    url = f"/api/v1/notes/{note['id']}"

    response = await owner.get(url)
    assert response.status_code == 200
    assert response.headers["etag"] == f'"{note["revision"]}"'
    assert response.json()["content"] == (vault_dir / "Read.md").read_text()

    raw = await owner.get(url, headers={"Accept": "text/markdown"})
    assert raw.headers["content-type"].startswith("text/markdown")
    assert raw.content == (vault_dir / "Read.md").read_bytes()

    cached = await owner.get(url, headers={"If-None-Match": f'"{note["revision"]}"'})
    assert cached.status_code == 304
    stale = await owner.get(url, headers={"If-None-Match": '"something-else"'})
    assert stale.status_code == 200


async def test_download_is_an_attachment(owner: ApiClient) -> None:
    note = await create(owner, "Déjà vu.md", "x\n")
    response = await owner.get(f"/api/v1/notes/{note['id']}/download")
    assert response.status_code == 200
    disposition = response.headers["content-disposition"]
    assert disposition.startswith("attachment;")
    assert "filename*=UTF-8''D%C3%A9j%C3%A0%20vu.md" in disposition


async def test_unknown_note_is_404(owner: ApiClient) -> None:
    response = await owner.get(f"/api/v1/notes/{uuid7()}")
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


# --- updates and conflicts ------------------------------------------------------------------


async def test_update_with_base_revision(owner: ApiClient, vault_dir: Path) -> None:
    note = await create(owner, "Edit.md", FRONTMATTER_NOTE)
    content = note["content"].replace("Body text.", "Changed body.")
    response = await owner.put(
        f"/api/v1/notes/{note['id']}",
        json={"content": content, "base_revision": note["revision"]},
    )
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["version"] == 2
    assert updated["revision"] == sha(vault_dir / "Edit.md")
    assert "Changed body." in (vault_dir / "Edit.md").read_text()
    assert "# my own comment" in (vault_dir / "Edit.md").read_text()
    assert await scalar(owner, "SELECT count(*) FROM revisions") == 2
    assert await scalar(owner, "SELECT count(*) FROM change_log") >= 2


async def test_stale_base_revision_conflicts_and_keeps_both(
    owner: ApiClient, vault_dir: Path
) -> None:
    note = await create(owner, "Conflict.md", "# v1\n")
    first = await owner.put(
        f"/api/v1/notes/{note['id']}",
        json={"content": "# from device A\n", "base_revision": note["revision"]},
    )
    assert first.status_code == 200
    on_disk = (vault_dir / "Conflict.md").read_text()

    second = await owner.put(
        f"/api/v1/notes/{note['id']}",
        json={"content": "# from device B\n", "base_revision": note["revision"]},
    )
    assert second.status_code == 409
    problem = second.json()
    assert problem["code"] == "revision_conflict"
    assert problem["base_revision"] == note["revision"]
    assert problem["current"]["revision"] == first.json()["revision"]
    assert "from device A" in problem["current"]["content"]
    assert problem["conflict_id"]
    # The file keeps the winner; the loser is preserved as a conflict record.
    assert (vault_dir / "Conflict.md").read_text() == on_disk
    losing = await scalar(
        owner, "SELECT client_content FROM sync_conflicts WHERE id = :id", id=problem["conflict_id"]
    )
    assert "from device B" in losing


async def test_patch_metadata_merge_patch(owner: ApiClient, vault_dir: Path) -> None:
    note = await create(owner, "Meta.md", FRONTMATTER_NOTE)
    response = await owner.patch(
        f"/api/v1/notes/{note['id']}/metadata",
        json={
            "patch": {"tags": ["python", "learning"], "favorite": True, "custom_key": None},
            "base_revision": note["revision"],
        },
    )
    assert response.status_code == 200, response.text
    patched = response.json()
    assert patched["favorite"] is True
    assert sorted(patched["tags"]) == ["learning", "python"]
    text = (vault_dir / "Meta.md").read_text()
    assert "# my own comment" in text
    assert "custom_key" not in text

    refused = await owner.patch(
        f"/api/v1/notes/{note['id']}/metadata",
        json={"patch": {"id": str(uuid7())}, "base_revision": patched["revision"]},
    )
    assert refused.status_code == 422


# --- move, duplicate and links --------------------------------------------------------------


async def test_rename_updates_links(owner: ApiClient, vault_dir: Path) -> None:
    target = await create(owner, "Programming/Closures.md", "# Closures\n")
    source = await create(owner, "Index.md", "See [[Closures]] and [[Closures#Intro|intro]].\n")
    assert source["outgoing_links"][0]["target_note_id"] == target["id"]

    response = await owner.post(
        f"/api/v1/notes/{target['id']}/move",
        json={"new_path": "Archive/Lexical closures.md", "base_revision": target["revision"]},
    )
    assert response.status_code == 200, response.text
    moved = response.json()
    assert moved["note"]["path"] == "Archive/Lexical closures.md"
    assert moved["note"]["id"] == target["id"]
    assert [item["id"] for item in moved["updated_sources"]] == [source["id"]]
    assert not (vault_dir / "Programming" / "Closures.md").exists()
    assert (vault_dir / "Archive" / "Lexical closures.md").is_file()
    index = (vault_dir / "Index.md").read_text()
    assert "[[Lexical closures]]" in index
    assert "[[Lexical closures#Intro|intro]]" in index

    refreshed = (await owner.get(f"/api/v1/notes/{source['id']}")).json()
    assert all(link["target_note_id"] == target["id"] for link in refreshed["outgoing_links"])


async def test_move_without_link_update(owner: ApiClient, vault_dir: Path) -> None:
    target = await create(owner, "A.md", "# A\n")
    await create(owner, "B.md", "[[A]]\n")
    response = await owner.post(
        f"/api/v1/notes/{target['id']}/move",
        json={"new_path": "C.md", "base_revision": target["revision"], "update_links": False},
    )
    assert response.json()["updated_sources"] == []
    assert (vault_dir / "B.md").read_text().endswith("---\n[[A]]\n")


async def test_case_only_rename(owner: ApiClient, vault_dir: Path) -> None:
    note = await create(owner, "lower.md", "x\n")
    response = await owner.post(
        f"/api/v1/notes/{note['id']}/move",
        json={"new_path": "Lower.md", "base_revision": note["revision"]},
    )
    assert response.status_code == 200, response.text
    assert sorted(p.name for p in vault_dir.iterdir()) == ["Lower.md"]


async def test_duplicate_note(owner: ApiClient, vault_dir: Path) -> None:
    note = await create(owner, "Orig.md", FRONTMATTER_NOTE)
    response = await owner.post(f"/api/v1/notes/{note['id']}/duplicate", json={})
    assert response.status_code == 201
    copy = response.json()
    assert copy["path"] == "Orig copy.md"
    assert copy["id"] != note["id"]
    assert f"id: {copy['id']}" in (vault_dir / "Orig copy.md").read_text()


async def test_resolve_paths_and_links(owner: ApiClient) -> None:
    a = await create(owner, "Programming/Rust/Ownership.md", "# Ownership\n")
    by_path = (
        await owner.get("/api/v1/notes/resolve", params={"path": "programming/rust/ownership.md"})
    ).json()
    assert by_path["resolved"] is True
    assert by_path["id"] == a["id"]
    by_link = (
        await owner.get("/api/v1/notes/resolve", params={"link": "Ownership#Borrowing"})
    ).json()
    assert by_link["id"] == a["id"]
    assert by_link["fragment"] == "Borrowing"
    missing = (await owner.get("/api/v1/notes/resolve", params={"link": "Ownersh"})).json()
    assert missing["resolved"] is False
    assert [s["id"] for s in missing["suggestions"]] == [a["id"]]
    both = await owner.get("/api/v1/notes/resolve", params={"link": "x", "path": "y.md"})
    assert both.status_code == 400


# --- listing ------------------------------------------------------------------------------


async def test_list_notes_filters_and_cursor(owner: ApiClient) -> None:
    for index in range(5):
        await create(
            owner,
            f"Programming/Note {index}.md",
            f"---\ntags: [code]\ntype: project\n---\nNote {index}\n",
        )
    await create(owner, "Other.md", "---\nfavorite: true\n---\nOther\n")

    everything = (await owner.get("/api/v1/notes")).json()
    assert len(everything["items"]) == 6

    page1 = (await owner.get("/api/v1/notes", params={"sort": "title", "limit": 2})).json()
    page2 = (
        await owner.get(
            "/api/v1/notes", params={"sort": "title", "limit": 2, "cursor": page1["next_cursor"]}
        )
    ).json()
    titles = [n["title"] for n in page1["items"] + page2["items"]]
    assert titles == ["Note 0", "Note 1", "Note 2", "Note 3"]

    folder = (await owner.get("/api/v1/notes", params={"folder": "programming"})).json()
    assert len(folder["items"]) == 5
    tagged = (await owner.get("/api/v1/notes", params={"tag": "#code"})).json()
    assert len(tagged["items"]) == 5
    typed = (await owner.get("/api/v1/notes", params={"type": "project"})).json()
    assert len(typed["items"]) == 5
    favorites = (await owner.get("/api/v1/notes", params={"favorite": True})).json()
    assert [n["title"] for n in favorites["items"]] == ["Other"]

    bad_sort = await owner.get("/api/v1/notes", params={"sort": "password"})
    assert bad_sort.status_code == 400
    bad_cursor = await owner.get("/api/v1/notes", params={"cursor": "garbage"})
    assert bad_cursor.status_code == 400


# --- folders -------------------------------------------------------------------------------


async def test_folders_create_list_tree(owner: ApiClient, vault_dir: Path) -> None:
    assert (await owner.post("/api/v1/folders", json={"path": "Projects/Alpha"})).status_code == 201
    assert (vault_dir / "Projects" / "Alpha").is_dir()
    duplicate = await owner.post("/api/v1/folders", json={"path": "projects/alpha"})
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == "path_exists"

    await create(owner, "Projects/Plan.md", "plan\n")
    listing = (await owner.get("/api/v1/folders", params={"path": "Projects"})).json()
    assert [f["name"] for f in listing["folders"]] == ["Alpha"]
    assert [n["path"] for n in listing["notes"]] == ["Projects/Plan.md"]

    tree = (await owner.get("/api/v1/vault/tree", params={"depth": 1})).json()
    assert [f["name"] for f in tree["folders"]] == ["Projects"]
    assert tree["folders"][0]["truncated"] is True
    deep = (await owner.get("/api/v1/vault/tree", params={"depth": 3})).json()
    assert deep["folders"][0]["folders"][0]["name"] == "Alpha"


async def test_folder_move_updates_links(owner: ApiClient, vault_dir: Path) -> None:
    target = await create(owner, "Old/Deep/Target.md", "# T\n")
    await create(owner, "Root.md", "[[Old/Deep/Target]]\n")
    response = await owner.post(
        "/api/v1/folders/move", json={"path": "Old", "new_path": "New/Place"}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["moved_notes"] == 1
    assert not (vault_dir / "Old").exists()
    assert (vault_dir / "New" / "Place" / "Deep" / "Target.md").is_file()
    assert "[[Target]]" in (vault_dir / "Root.md").read_text()
    moved = (await owner.get(f"/api/v1/notes/{target['id']}")).json()
    assert moved["path"] == "New/Place/Deep/Target.md"


async def test_folder_delete_requires_recursive(owner: ApiClient, vault_dir: Path) -> None:
    await create(owner, "Full/Inside.md", "x\n")
    refused = await owner.delete("/api/v1/folders", params={"path": "Full"})
    assert refused.status_code == 409
    assert refused.json()["code"] == "folder_not_empty"
    ok = await owner.delete("/api/v1/folders", params={"path": "Full", "recursive": True})
    assert ok.status_code == 200
    assert ok.json()["entity_type"] == "folder"
    assert not (vault_dir / "Full").exists()
    assert (vault_dir / ".trash" / "Full" / "Inside.md").is_file()

    restored = await owner.post(f"/api/v1/trash/{ok.json()['id']}/restore", json={})
    assert restored.status_code == 200, restored.text
    assert (vault_dir / "Full" / "Inside.md").is_file()
    notes = (await owner.get("/api/v1/notes")).json()["items"]
    assert [n["path"] for n in notes] == ["Full/Inside.md"]


# --- trash -----------------------------------------------------------------------------------


async def test_delete_restore_purge(owner: ApiClient, vault_dir: Path) -> None:
    note = await create(owner, "Gone.md", "# Gone\n")
    deleted = await owner.delete(f"/api/v1/notes/{note['id']}")
    assert deleted.status_code == 200
    entry = deleted.json()
    assert entry["original_path"] == "Gone.md"
    assert not (vault_dir / "Gone.md").exists()
    assert (vault_dir / ".trash" / "Gone.md").is_file()
    assert (await owner.get(f"/api/v1/notes/{note['id']}")).status_code == 404
    trash = (await owner.get("/api/v1/trash")).json()["items"]
    assert [t["id"] for t in trash] == [entry["id"]]

    restored = await owner.post(f"/api/v1/trash/{entry['id']}/restore", json={})
    assert restored.status_code == 200
    assert (vault_dir / "Gone.md").is_file()
    back = (await owner.get(f"/api/v1/notes/{note['id']}")).json()
    assert back["path"] == "Gone.md"

    again = (await owner.delete(f"/api/v1/notes/{note['id']}")).json()
    unconfirmed = await owner.delete(f"/api/v1/trash/{again['id']}")
    assert unconfirmed.status_code == 428
    assert unconfirmed.json()["code"] == "confirmation_required"
    assert (vault_dir / ".trash" / "Gone.md").is_file()

    purged = await owner.delete(f"/api/v1/trash/{again['id']}", headers={"X-Confirm": "purge"})
    assert purged.status_code == 204
    assert not (vault_dir / ".trash" / "Gone.md").exists()
    assert (await owner.get("/api/v1/trash")).json()["items"] == []
    assert await scalar(owner, "SELECT count(*) FROM audit_log WHERE action = 'trash.purge'") == 1


async def test_restore_onto_taken_path(owner: ApiClient, vault_dir: Path) -> None:
    note = await create(owner, "Taken.md", "old\n")
    entry = (await owner.delete(f"/api/v1/notes/{note['id']}")).json()
    await create(owner, "Taken.md", "new\n")
    conflict = await owner.post(f"/api/v1/trash/{entry['id']}/restore", json={})
    assert conflict.status_code == 409
    assert conflict.json()["code"] == "path_exists"
    ok = await owner.post(
        f"/api/v1/trash/{entry['id']}/restore", json={"new_path": "Taken (old).md"}
    )
    assert ok.status_code == 200, ok.text
    assert (vault_dir / "Taken (old).md").read_text().endswith("old\n")
    assert (vault_dir / "Taken.md").read_text().endswith("new\n")


async def test_empty_trash(owner: ApiClient, vault_dir: Path) -> None:
    for name in ("One", "Two"):
        note = await create(owner, f"{name}.md", "x\n")
        await owner.delete(f"/api/v1/notes/{note['id']}")
    assert (await owner.delete("/api/v1/trash")).status_code == 428
    response = await owner.delete("/api/v1/trash", headers={"X-Confirm": "purge"})
    assert response.json() == {"purged": 2}
    assert not any((vault_dir / ".trash").rglob("*.md"))


# --- revisions ------------------------------------------------------------------------------


async def test_revisions_list_get_diff_restore_name(owner: ApiClient, vault_dir: Path) -> None:
    note = await create(owner, "History.md", "line one\n")
    v2 = (
        await owner.put(
            f"/api/v1/notes/{note['id']}",
            json={"content": "line one\nline two\n", "base_revision": note["revision"]},
        )
    ).json()
    url = f"/api/v1/notes/{note['id']}/revisions"

    items = (await owner.get(url)).json()["items"]
    assert [r["version"] for r in items] == [2, 1]
    assert {r["origin"] for r in items} == {"web"}

    first = (await owner.get(f"{url}/1")).json()
    assert first["content"].endswith("line one\n")
    diff = (await owner.get(f"{url}/diff", params={"from": 1, "to": 2})).json()
    assert "+line two" in diff["unified"]
    assert diff["ops"]

    named = await owner.patch(f"{url}/1", json={"name": "first draft"})
    assert named.json()["name"] == "first draft"

    restored = await owner.post(f"{url}/1/restore", json={"base_revision": v2["revision"]})
    assert restored.status_code == 200, restored.text
    assert restored.json()["version"] == 3
    assert "line two" not in (vault_dir / "History.md").read_text()
    latest = (await owner.get(url)).json()["items"][0]
    assert latest["origin"] == "restore"
    missing = await owner.get(f"{url}/99")
    assert missing.status_code == 404


# --- path safety ------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "path",
    [
        "../escape.md",
        "a/../../escape.md",
        "/etc/passwd.md",
        "C:\\Windows\\x.md",
        ".trash/x.md",
        "nul\x00.md",
        "CON.md",
        "x.exe",
    ],
)
async def test_note_paths_are_validated(owner: ApiClient, vault_dir: Path, path: str) -> None:
    response = await owner.post("/api/v1/notes", json={"path": path, "content": "x"})
    assert response.status_code == 422, (path, response.text)
    assert response.json()["code"] in {"invalid_path", "validation_error"}
    assert not (vault_dir.parent / "escape.md").exists()
    assert not any(vault_dir.rglob("*.md"))


@pytest.mark.parametrize("path", ["..", "../..", "/", "a/../.."])
async def test_folder_paths_are_validated(owner: ApiClient, path: str) -> None:
    listing = await owner.get("/api/v1/folders", params={"path": path})
    assert listing.status_code == 422
    created = await owner.post("/api/v1/folders", json={"path": path})
    assert created.status_code == 422


async def test_symlinks_are_not_followed(owner: ApiClient, vault_dir: Path, tmp_path: Path) -> None:
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "secret.md").write_text("secret\n")
    (vault_dir / "Linked").symlink_to(outside, target_is_directory=True)

    write = await owner.post("/api/v1/notes", json={"path": "Linked/new.md", "content": "x"})
    assert write.status_code in {409, 422}, write.text
    assert not (outside / "new.md").exists()
    listing = await owner.get("/api/v1/folders", params={"path": "Linked"})
    assert listing.status_code in {404, 422}
    resolved = await owner.get("/api/v1/notes/resolve", params={"path": "Linked/secret.md"})
    assert resolved.json()["resolved"] is False
    assert "secret" not in (await owner.get("/api/v1/notes")).text


async def test_empty_segments_are_normalized(owner: ApiClient, vault_dir: Path) -> None:
    note = await create(owner, "a//b.md", "x\n")
    assert note["path"] == "a/b.md"
    assert (vault_dir / "a" / "b.md").is_file()


async def test_api_never_returns_absolute_paths(owner: ApiClient, vault_dir: Path) -> None:
    note = await create(owner, "Abs.md", "x\n")
    for url in ["/api/v1/vault", f"/api/v1/notes/{note['id']}", "/api/v1/vault/tree"]:
        assert str(vault_dir) not in (await owner.get(url)).text


# --- authorization ------------------------------------------------------------------------------


async def test_viewer_can_read_but_not_write(owner: ApiClient) -> None:
    note = await create(owner, "Shared.md", "x\n")
    await add_user(owner, "viewer@example.test", "viewer password 123", role="viewer")
    viewer = second_client(owner)
    async with viewer.http:
        assert (await viewer.login("viewer@example.test", "viewer password 123")).status_code == 200
        assert (await viewer.get(f"/api/v1/notes/{note['id']}")).status_code == 200
        for method, url, body in [
            ("POST", "/api/v1/notes", {"path": "V.md"}),
            ("PUT", f"/api/v1/notes/{note['id']}", {"content": "y", "base_revision": "x"}),
            ("DELETE", f"/api/v1/notes/{note['id']}", None),
            ("POST", "/api/v1/folders", {"path": "V"}),
            ("DELETE", "/api/v1/trash", None),
        ]:
            response = await viewer.request(method, url, json=body)
            assert response.status_code == 403, (url, response.text)
            assert response.json()["code"] == "read_only_role"
        reindex = await viewer.post("/api/v1/admin/reindex")
        assert reindex.status_code == 403
        assert reindex.json()["code"] == "forbidden"


async def test_editor_cannot_use_owner_operations(owner: ApiClient) -> None:
    await add_user(owner, "editor@example.test", "editor password 123", role="editor")
    editor = second_client(owner)
    async with editor.http:
        await editor.login("editor@example.test", "editor password 123")
        assert (await editor.post("/api/v1/folders", json={"path": "E"})).status_code == 201
        response = await editor.post("/api/v1/admin/reindex")
        assert response.status_code == 403
        assert response.json()["code"] == "forbidden"


async def test_other_vault_is_invisible(owner: ApiClient, tmp_path: Path) -> None:
    note = await create(owner, "Private.md", "mine\n")
    other_root = tmp_path / "other-vault"
    other_root.mkdir()
    owner.app.state.settings.vault_roots["other"] = other_root
    await add_user(
        owner, "other@example.test", "other password 123", role="owner", vault_root_key="other"
    )
    stranger = second_client(owner)
    async with stranger.http:
        await stranger.login("other@example.test", "other password 123")
        for url in [
            f"/api/v1/notes/{note['id']}",
            f"/api/v1/notes/{note['id']}/revisions",
            f"/api/v1/notes/{note['id']}/download",
        ]:
            response = await stranger.get(url)
            assert response.status_code == 404, url
        update = await stranger.put(
            f"/api/v1/notes/{note['id']}", json={"content": "pwned", "base_revision": "x"}
        )
        assert update.status_code == 404
        assert (await stranger.get("/api/v1/notes")).json()["items"] == []
        search = (await stranger.get("/api/v1/search", params={"q": "mine"})).json()
        assert search["items"] == []


# --- limits ------------------------------------------------------------------------------------


async def test_json_body_limit(owner: ApiClient) -> None:
    response = await owner.post(
        "/api/v1/folders",
        content=b'{"path": "' + b"a" * (3 * 1024 * 1024) + b'"}',
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json()["code"] == "payload_too_large"


async def test_note_body_allows_larger_content(owner: ApiClient) -> None:
    content = "word " * (600 * 1024)  # 3 MB: over the default limit, under the note limit
    response = await owner.post("/api/v1/notes", json={"path": "Big.md", "content": content})
    assert response.status_code == 201

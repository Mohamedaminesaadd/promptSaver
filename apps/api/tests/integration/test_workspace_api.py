"""Backlinks, related notes, recent files, the tag tree and user preferences."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from tests.conftest import ApiClient
from tests.integration.helpers import add_user, execute, scalar, second_client

pytestmark = pytest.mark.integration


async def create(owner: ApiClient, path: str, content: str) -> dict[str, Any]:
    response = await owner.post("/api/v1/notes", json={"path": path, "content": content})
    assert response.status_code == 201, response.text
    note: dict[str, Any] = response.json()
    return note


# --- backlinks and related ----------------------------------------------------------------------


async def test_backlinks_carry_the_linking_line(owner: ApiClient) -> None:
    target = await create(owner, "Python/Decorators.md", "# Decorators\n\n#python\n")
    long_tail = "word " * 80
    await create(
        owner,
        "Python/Closures.md",
        f"# Closures\n\nSee [[Decorators]] for the wrapper.\n\n{long_tail}[[Decorators#Usage]]\n",
    )
    await create(owner, "Other.md", "Unrelated [[Missing]]\n")
    response = await owner.get(f"/api/v1/notes/{target['id']}/backlinks")
    assert response.status_code == 200
    payload = response.json()
    assert payload["total"] == 1
    (item,) = payload["items"]
    assert item["note"]["path"] == "Python/Closures.md"
    first, second = item["references"]
    source = await owner.get(f"/api/v1/notes/{item['note']['id']}")
    source_lines = source.json()["content"].splitlines()
    assert source_lines[first["line"] - 1] == "See [[Decorators]] for the wrapper."
    assert first["context"] == "See [[Decorators]] for the wrapper."
    assert source_lines[second["line"] - 1].endswith("[[Decorators#Usage]]")
    assert first["kind"] == "wikilink"
    assert second["fragment"] == "Usage"
    assert len(second["context"]) <= 242
    assert "[[Decorators#Usage]]" in second["context"]


async def test_backlinks_from_trashed_notes_are_hidden(owner: ApiClient) -> None:
    target = await create(owner, "Target.md", "# Target\n")
    source = await create(owner, "Source.md", "[[Target]]\n")
    assert (await owner.delete(f"/api/v1/notes/{source['id']}")).status_code == 200
    payload = (await owner.get(f"/api/v1/notes/{target['id']}/backlinks")).json()
    assert payload == {"items": [], "total": 0}


async def test_related_combines_tags_links_and_titles(owner: ApiClient) -> None:
    hub = await create(owner, "Python decorators.md", "#python #patterns\n[[Linked]]\n")
    await create(owner, "Linked.md", "# Linked\n")
    await create(owner, "Tagged.md", "# Tagged\n\n#python #patterns\n")
    await create(owner, "Backlinker.md", "# Backlinker\n\n[[Python decorators]]\n")
    await create(owner, "CoLinked.md", "# Co\n\n[[Linked]]\n")
    await create(owner, "Python decorators deep dive.md", "# Python decorators deep dive\n")
    await create(owner, "Unrelated.md", "# Gardening\n")

    response = await owner.get(f"/api/v1/notes/{hub['id']}/related")
    assert response.status_code == 200
    items = {item["note"]["path"]: item for item in response.json()["items"]}
    assert "Unrelated.md" not in items
    assert "Python decorators.md" not in items
    assert items["Tagged.md"]["reasons"] == ["shared_tags"]
    assert items["Tagged.md"]["shared_tags"] == ["patterns", "python"]
    assert items["Linked.md"]["reasons"] == ["links_to"]
    assert items["Backlinker.md"]["reasons"] == ["linked_from"]
    assert items["CoLinked.md"]["reasons"] == ["co_linked"]
    assert "similar_title" in items["Python decorators deep dive.md"]["reasons"]
    ordered = [item["note"]["path"] for item in response.json()["items"]]
    assert ordered[0] == "Tagged.md"  # two shared tags weigh the most

    limited = await owner.get(f"/api/v1/notes/{hub['id']}/related", params={"limit": 2})
    assert len(limited.json()["items"]) == 2


async def test_unknown_notes_answer_404(owner: ApiClient) -> None:
    missing = "0190d000-0000-7000-8000-000000000000"
    for method, url in [
        ("GET", f"/api/v1/notes/{missing}/backlinks"),
        ("GET", f"/api/v1/notes/{missing}/related"),
        ("POST", f"/api/v1/notes/{missing}/opened"),
    ]:
        response = await owner.request(method, url)
        assert response.status_code == 404, url


# --- recent -----------------------------------------------------------------------------------


async def test_recently_opened_is_per_user_and_coalesced(owner: ApiClient) -> None:
    first = await create(owner, "First.md", "# First\n")
    second = await create(owner, "Second.md", "# Second\n")
    for note in (first, second, second):
        response = await owner.post(f"/api/v1/notes/{note['id']}/opened")
        assert response.status_code == 204
    assert (
        await scalar(owner, "SELECT count(*) FROM activity_events WHERE event_type='note.opened'")
        == 2
    )
    # Make the first open the most recent one.
    await execute(
        owner,
        "UPDATE activity_events SET occurred_at = now() + interval '1 minute' "
        "WHERE entity_id = :id",
        id=first["id"],
    )
    recent = (await owner.get("/api/v1/recent", params={"kind": "opened"})).json()
    assert recent["kind"] == "opened"
    assert [item["note"]["path"] for item in recent["items"]] == ["First.md", "Second.md"]

    await add_user(owner, "editor@example.test", "editor password 123", role="editor")
    editor = second_client(owner)
    async with editor.http:
        await editor.login("editor@example.test", "editor password 123")
        assert (await editor.get("/api/v1/recent")).json()["items"] == []


async def test_recently_edited_comes_from_revisions_and_hides_trash(owner: ApiClient) -> None:
    kept = await create(owner, "Kept.md", "# Kept\n")
    trashed = await create(owner, "Trashed.md", "# Trashed\n")
    await owner.delete(f"/api/v1/notes/{trashed['id']}")
    recent = (await owner.get("/api/v1/recent", params={"kind": "edited", "limit": 5})).json()
    assert [item["note"]["id"] for item in recent["items"]] == [kept["id"]]
    assert (await owner.get("/api/v1/recent", params={"kind": "other"})).status_code == 422


# --- tags -------------------------------------------------------------------------------------


async def test_tag_tree_nests_and_counts_distinct_notes(owner: ApiClient) -> None:
    await create(owner, "A.md", "---\ntags: [project/alpha]\n---\n#Project/Beta\n")
    await create(owner, "B.md", "#project/alpha #solo\n")
    await create(owner, "C.md", "#project\n")
    tree = (await owner.get("/api/v1/tags")).json()["items"]
    by_name = {node["name"]: node for node in tree}
    assert set(by_name) == {"project", "solo"}
    project = by_name["project"]
    assert project["count"] == 3
    children = {child["name"]: child for child in project["children"]}
    assert children["project/alpha"]["count"] == 2
    assert children["project/alpha"]["display"] == "alpha"
    assert children["project/beta"]["display"] == "Beta"
    assert by_name["solo"]["count"] == 1

    prefixed = (await owner.get("/api/v1/tags", params={"prefix": "#proj"})).json()["items"]
    assert [node["name"] for node in prefixed] == ["project"]


# --- preferences ------------------------------------------------------------------------------


async def test_preferences_have_defaults_and_patch_merges(owner: ApiClient) -> None:
    response = await owner.get("/api/v1/settings")
    assert response.status_code == 200
    assert response.json() == {
        "theme": "system",
        "editor": {"line_numbers": False, "default_mode": "edit", "wrap_lines": True},
        "preview": {"external_images": False},
    }
    patched = await owner.patch(
        "/api/v1/settings", json={"editor": {"line_numbers": True}, "preview": None}
    )
    assert patched.status_code == 200
    assert patched.json()["editor"] == {
        "line_numbers": True,
        "default_mode": "edit",
        "wrap_lines": True,
    }
    again = await owner.patch("/api/v1/settings", json={"preview": {"external_images": True}})
    assert again.json()["editor"]["line_numbers"] is True
    assert again.json()["preview"]["external_images"] is True
    assert (await owner.get("/api/v1/settings")).json() == again.json()

    me = (await owner.get("/api/v1/auth/me")).json()
    assert me["preferences"]["preview"]["external_images"] is True


async def test_preferences_reject_unknown_keys_and_bad_values(owner: ApiClient) -> None:
    for body in [
        {"editor": {"font": "Comic"}},
        {"unknown": 1},
        {"editor": {"default_mode": "wysiwyg"}},
        {"theme": "neon"},
    ]:
        response = await owner.patch("/api/v1/settings", json=body)
        assert response.status_code == 422, body


async def test_corrupt_stored_preferences_fall_back_to_defaults(owner: ApiClient) -> None:
    await execute(
        owner,
        "UPDATE user_settings SET settings = "
        '\'{"theme": 3, "editor": {"line_numbers": "maybe"}, "other": 1}\'::jsonb',
    )
    response = await owner.get("/api/v1/settings")
    assert response.json()["theme"] == "system"
    assert response.json()["editor"]["line_numbers"] is False
    await owner.patch("/api/v1/settings", json={"theme": "dark"})
    stored = await scalar(owner, "SELECT settings->>'other' FROM user_settings")
    assert stored == "1"


async def test_preferences_are_per_user_and_need_csrf(owner: ApiClient, tmp_path: Path) -> None:
    await owner.patch("/api/v1/settings", json={"theme": "dark"})
    await add_user(owner, "viewer@example.test", "viewer password 123", role="viewer")
    viewer = second_client(owner)
    async with viewer.http:
        await viewer.login("viewer@example.test", "viewer password 123")
        assert (await viewer.get("/api/v1/settings")).json()["theme"] == "system"
        mine = await viewer.patch("/api/v1/settings", json={"theme": "light"})
        assert mine.status_code == 200
    assert (await owner.get("/api/v1/settings")).json()["theme"] == "dark"
    refused = await owner.http.patch("/api/v1/settings", json={"theme": "light"})
    assert refused.status_code == 403

"""Full-text search against real PostgreSQL (the `promptos` text search configuration)."""

from __future__ import annotations

from typing import Any

import pytest

from tests.conftest import ApiClient

pytestmark = pytest.mark.integration

NOTES = {
    "Programming/Rust/Ownership.md": (
        "---\ntags: [rust, learning]\ntype: note\n---\n# Ownership\n\n"
        "Rust ownership and borrowing rules prevent data races.\n"
    ),
    "Programming/Python/Decorators.md": (
        "---\ntags: [python]\nfavorite: true\n---\n# Decorators\n\n"
        "A decorator wraps a function. Borrowing is not a Python idea.\n"
    ),
    "Cafe notes.md": "# Café\n\nThe café on the corner serves espresso.\n",
    "Prompts/Summarize.md": (
        "---\ntype: prompt\ntags: [ai]\n---\n# Summarize\n\nSummarize the following text.\n"
    ),
}


@pytest.fixture
async def corpus(owner: ApiClient) -> dict[str, str]:
    ids = {}
    for path, content in NOTES.items():
        response = await owner.post("/api/v1/notes", json={"path": path, "content": content})
        assert response.status_code == 201, response.text
        ids[path] = response.json()["id"]
    return ids


async def search(owner: ApiClient, q: str, **params: Any) -> dict[str, Any]:
    response = await owner.get("/api/v1/search", params={"q": q, **params})
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


def paths(result: dict[str, Any]) -> list[str]:
    return [hit["note"]["path"] for hit in result["items"]]


async def test_word_search_ranks_title_first(owner: ApiClient, corpus: dict[str, str]) -> None:
    result = await search(owner, "ownership")
    assert paths(result)[0] == "Programming/Rust/Ownership.md"
    hit = result["items"][0]
    assert hit["score"] > 0
    fields = {h["field"] for h in hit["highlights"]}
    assert "title" in fields


async def test_highlights_are_plain_text_with_ranges(
    owner: ApiClient, corpus: dict[str, str]
) -> None:
    result = await search(owner, "espresso")
    highlight = next(h for h in result["items"][0]["highlights"] if h["field"] == "content")
    start, end = highlight["ranges"][0]
    assert highlight["snippet"][start:end].lower() == "espresso"
    assert "<" not in highlight["snippet"]
    assert "\x02" not in highlight["snippet"]


async def test_prefix_and_accent_folding(owner: ApiClient, corpus: dict[str, str]) -> None:
    assert paths(await search(owner, "borrow")) != []
    assert paths(await search(owner, "cafe")) == ["Cafe notes.md"]
    assert paths(await search(owner, "CAFÉ")) == ["Cafe notes.md"]


async def test_phrases_and_exclusions(owner: ApiClient, corpus: dict[str, str]) -> None:
    both = set(paths(await search(owner, "borrowing")))
    assert both == {"Programming/Rust/Ownership.md", "Programming/Python/Decorators.md"}
    assert paths(await search(owner, "borrowing -python")) == ["Programming/Rust/Ownership.md"]
    assert paths(await search(owner, '"wraps a function"')) == ["Programming/Python/Decorators.md"]
    assert paths(await search(owner, '"function wraps"')) == []


async def test_filters_in_query_and_parameters(owner: ApiClient, corpus: dict[str, str]) -> None:
    assert paths(await search(owner, "borrowing tag:#rust")) == ["Programming/Rust/Ownership.md"]
    assert paths(await search(owner, "borrowing path:Programming/Python")) == [
        "Programming/Python/Decorators.md"
    ]
    assert paths(await search(owner, "summarize type:prompt")) == ["Prompts/Summarize.md"]
    assert paths(await search(owner, "borrowing is:favorite")) == [
        "Programming/Python/Decorators.md"
    ]
    assert paths(await search(owner, "borrowing", tag="rust")) == ["Programming/Rust/Ownership.md"]
    assert paths(await search(owner, "borrowing", folder="Programming/Python")) == [
        "Programming/Python/Decorators.md"
    ]
    assert paths(await search(owner, "summarize", type="prompt")) == ["Prompts/Summarize.md"]
    assert paths(await search(owner, "borrowing", favorite=True)) == [
        "Programming/Python/Decorators.md"
    ]
    assert paths(await search(owner, "borrowing", updated_from="2999-01-01T00:00:00Z")) == []


async def test_title_and_content_fields(owner: ApiClient, corpus: dict[str, str]) -> None:
    assert paths(await search(owner, "decorators", **{"in": "title"})) == [
        "Programming/Python/Decorators.md"
    ]
    assert paths(await search(owner, "espresso", **{"in": "title"})) == []
    assert paths(await search(owner, "espresso", **{"in": "content"})) == ["Cafe notes.md"]


async def test_cursor_pagination(owner: ApiClient) -> None:
    for index in range(5):
        await owner.post(
            "/api/v1/notes", json={"path": f"P{index}.md", "content": f"pagination item {index}\n"}
        )
    first = await search(owner, "pagination", limit=2)
    second = await search(owner, "pagination", limit=2, cursor=first["next_cursor"])
    third = await search(owner, "pagination", limit=2, cursor=second["next_cursor"])
    seen = paths(first) + paths(second) + paths(third)
    assert sorted(seen) == [f"P{index}.md" for index in range(5)]
    assert third["next_cursor"] is None

    reused = await owner.get(
        "/api/v1/search", params={"q": "other", "cursor": first["next_cursor"]}
    )
    assert reused.status_code == 400
    garbage = await owner.get("/api/v1/search", params={"q": "x", "cursor": "%%%"})
    assert garbage.status_code == 400


async def test_deleted_notes_leave_the_index(owner: ApiClient, corpus: dict[str, str]) -> None:
    note_id = corpus["Cafe notes.md"]
    await owner.delete(f"/api/v1/notes/{note_id}")
    assert paths(await search(owner, "espresso")) == []


async def test_edits_are_searchable_immediately(owner: ApiClient, corpus: dict[str, str]) -> None:
    note_id = corpus["Cafe notes.md"]
    note = (await owner.get(f"/api/v1/notes/{note_id}")).json()
    await owner.put(
        f"/api/v1/notes/{note_id}",
        json={"content": "# Café\n\nNow serving matcha.\n", "base_revision": note["revision"]},
    )
    assert paths(await search(owner, "matcha")) == ["Cafe notes.md"]
    assert paths(await search(owner, "espresso")) == []


async def test_bad_queries(owner: ApiClient) -> None:
    unknown_type = await owner.get("/api/v1/search", params={"q": "x type:nope"})
    assert unknown_type.status_code == 400
    assert unknown_type.json()["code"] == "invalid_query"
    too_long = await owner.get("/api/v1/search", params={"q": "x" * 501})
    assert too_long.status_code == 422
    # Operators and punctuation never reach to_tsquery as syntax.
    for q in ["a & b", "!!!", "'quoted'", "(x | y)", "a:*", "\\", '"unbalanced']:
        response = await owner.get("/api/v1/search", params={"q": q})
        assert response.status_code == 200, (q, response.text)

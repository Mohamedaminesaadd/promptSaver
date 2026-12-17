"""Prompts (list, facets, detail, render, usage) through the HTTP API.

Usage statistics must live in PostgreSQL: the `.md` file is checked byte for byte.
"""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any

import pytest

from tests.conftest import ApiClient
from tests.integration.helpers import add_user, scalar, second_client

pytestmark = pytest.mark.integration

EXPLAIN = """---
type: prompt
title: Explain a concept
description: Explain a topic for an audience.
category: Learning
model: claude-sonnet-5-5
tags: [learning, writing/explain]
variables:
  - name: topic
    required: true
  - name: audience
    type: select
    options: [beginner, expert]
    default: beginner
---
Explain {{topic}} to a {{audience}}. Literal: \\{{not_a_var}}.
"""

REVIEW = """---
type: prompt
title: Review code
category: learning
tags: [code]
---
Documentation mentions {{ignored}}.

```prompt
Review this {{language}} code:
{{code}}
```
"""

SUMMARY = """---
type: prompt
title: Summarize
category: Writing
favorite: true
---
Summarize {{text}}.
"""


async def create(owner: ApiClient, path: str, content: str) -> dict[str, Any]:
    response = await owner.post("/api/v1/notes", json={"path": path, "content": content})
    assert response.status_code == 201, response.text
    note: dict[str, Any] = response.json()
    return note


async def library(owner: ApiClient) -> dict[str, dict[str, Any]]:
    explain = await create(owner, "Prompts/Explain.md", EXPLAIN)
    review = await create(owner, "Prompts/Code/Review.md", REVIEW)
    summary = await create(owner, "Prompts/Summarize.md", SUMMARY)
    await create(owner, "Notes/Plain.md", "# Plain\n\nNot a prompt {{x}}.\n")
    return {"explain": explain, "review": review, "summary": summary}


def titles(payload: dict[str, Any]) -> list[str]:
    return [item["note"]["title"] for item in payload["items"]]


# --- list and facets --------------------------------------------------------------------------


async def test_list_returns_only_prompts_with_metadata_and_empty_stats(owner: ApiClient) -> None:
    await library(owner)
    response = await owner.get("/api/v1/prompts", params={"sort": "title"})
    assert response.status_code == 200
    payload = response.json()
    assert titles(payload) == ["Explain a concept", "Review code", "Summarize"]
    explain = payload["items"][0]
    assert explain["description"] == "Explain a topic for an audience."
    assert explain["category"] == "Learning"
    assert explain["model"] == "claude-sonnet-5-5"
    assert explain["note"]["type"] == "prompt"
    assert explain["stats"] == {
        "uses": 0,
        "copies": 0,
        "exports": 0,
        "executions": 0,
        "last_used_at": None,
    }
    assert payload["next_cursor"] is None


async def test_filters_search_and_pagination(owner: ApiClient) -> None:
    await library(owner)

    async def names(**params: Any) -> list[str]:
        response = await owner.get("/api/v1/prompts", params={"sort": "title", **params})
        assert response.status_code == 200, response.text
        return titles(response.json())

    assert await names(category="LEARNING") == ["Explain a concept", "Review code"]
    assert await names(tag="writing") == ["Explain a concept"]
    assert await names(tag="#writing/explain") == ["Explain a concept"]
    assert await names(favorite="true") == ["Summarize"]
    assert await names(q="topic for") == ["Explain a concept"]
    assert await names(q="100%") == []
    assert await names(model="claude-sonnet-5-5") == ["Explain a concept"]

    first = await owner.get("/api/v1/prompts", params={"sort": "title", "limit": 2})
    page = first.json()
    assert titles(page) == ["Explain a concept", "Review code"]
    second = await owner.get(
        "/api/v1/prompts", params={"sort": "title", "limit": 2, "cursor": page["next_cursor"]}
    )
    assert titles(second.json()) == ["Summarize"]
    assert second.json()["next_cursor"] is None

    mismatch = await owner.get(
        "/api/v1/prompts", params={"sort": "-uses", "cursor": page["next_cursor"]}
    )
    assert mismatch.status_code == 400
    assert (await owner.get("/api/v1/prompts", params={"sort": "path"})).status_code == 422
    assert (await owner.get("/api/v1/prompts", params={"tag": "#"})).status_code == 400


async def test_facets_count_categories_case_insensitively(owner: ApiClient) -> None:
    await library(owner)
    response = await owner.get("/api/v1/prompts/facets")
    assert response.status_code == 200
    facets = response.json()
    assert facets["total"] == 3
    assert {(item["name"].lower(), item["count"]) for item in facets["categories"]} == {
        ("learning", 2),
        ("writing", 1),
    }
    tags = {item["name"]: item["count"] for item in facets["tags"]}
    assert tags == {"learning": 1, "writing/explain": 1, "code": 1}
    assert facets["models"] == [{"name": "claude-sonnet-5-5", "count": 1}]


# --- detail and render ------------------------------------------------------------------------


async def test_detail_parses_variables_and_the_prompt_block(owner: ApiClient) -> None:
    notes = await library(owner)
    response = await owner.get(f"/api/v1/prompts/{notes['explain']['id']}")
    assert response.status_code == 200
    detail = response.json()
    assert detail["from_block"] is False
    assert [v["name"] for v in detail["variables"]] == ["topic", "audience"]
    topic, audience = detail["variables"]
    assert topic["required"] is True
    assert topic["type"] == "text"
    assert audience == {
        "name": "audience",
        "type": "select",
        "default": "beginner",
        "description": None,
        "required": False,
        "options": ["beginner", "expert"],
    }
    assert detail["warnings"] == []
    assert detail["note"]["id"] == notes["explain"]["id"]
    assert detail["note"]["content"].startswith("---\n")

    review = (await owner.get(f"/api/v1/prompts/{notes['review']['id']}")).json()
    assert review["from_block"] is True
    assert review["prompt_text"] == "Review this {{language}} code:\n{{code}}"
    assert [v["name"] for v in review["variables"]] == ["language", "code"]


async def test_render_substitutes_values_and_reports_missing(owner: ApiClient) -> None:
    notes = await library(owner)
    url = f"/api/v1/prompts/{notes['explain']['id']}/render"

    empty = await owner.post(url, json={"variables": {}})
    assert empty.status_code == 200
    assert empty.json()["rendered"] == (
        "Explain {{topic}} to a beginner. Literal: {{not_a_var}}.\n"
    )
    assert empty.json()["missing"] == ["topic"]
    assert empty.json()["missing_required"] == ["topic"]
    assert empty.json()["revision"] == notes["explain"]["revision"]

    full = await owner.post(url, json={"variables": {"topic": "recursion", "audience": "expert"}})
    assert full.json()["rendered"] == "Explain recursion to a expert. Literal: {{not_a_var}}.\n"
    assert full.json()["missing"] == []
    assert full.json()["invalid"] == []

    invalid = await owner.post(url, json={"variables": {"topic": "x", "audience": "guru"}})
    assert invalid.json()["invalid"] == [
        {"name": "audience", "message": "Choose one of the options."}
    ]


async def test_render_does_not_touch_the_file_or_the_statistics(
    owner: ApiClient, vault_dir: Path
) -> None:
    notes = await library(owner)
    file = vault_dir / "Prompts" / "Explain.md"
    before = file.read_bytes()
    await owner.post(f"/api/v1/prompts/{notes['explain']['id']}/render", json={"variables": {}})
    assert file.read_bytes() == before
    assert await scalar(owner, "SELECT count(*) FROM prompt_executions") == 0


async def test_a_note_that_is_not_a_prompt_is_not_found(owner: ApiClient) -> None:
    plain = await create(owner, "Plain.md", "# Plain\n")
    requests: list[tuple[str, str, dict[str, Any] | None]] = [
        ("GET", f"/api/v1/prompts/{plain['id']}", None),
        ("POST", f"/api/v1/prompts/{plain['id']}/render", {"variables": {}}),
        ("POST", f"/api/v1/prompts/{plain['id']}/usage", {"action": "copy"}),
    ]
    for method, url, body in requests:
        response = await owner.request(method, url, json=body)
        assert response.status_code == 404, (url, response.text)


# --- usage ------------------------------------------------------------------------------------


async def test_usage_is_stored_in_postgres_and_never_in_the_file(
    owner: ApiClient, vault_dir: Path
) -> None:
    notes = await library(owner)
    explain_id = notes["explain"]["id"]
    file = vault_dir / "Prompts" / "Explain.md"
    digest = hashlib.sha256(file.read_bytes()).hexdigest()

    copied = await owner.post(
        f"/api/v1/prompts/{explain_id}/usage",
        json={"action": "copy", "variables": {"topic": "recursion"}},
    )
    assert copied.status_code == 200, copied.text
    assert copied.json()["copies"] == 1
    assert copied.json()["uses"] == 1
    exported = await owner.post(f"/api/v1/prompts/{explain_id}/usage", json={"action": "export"})
    assert exported.json() == {**exported.json(), "uses": 2, "copies": 1, "exports": 1}
    assert exported.json()["last_used_at"] is not None

    assert hashlib.sha256(file.read_bytes()).hexdigest() == digest
    row = await scalar(
        owner,
        "SELECT prompt_revision FROM prompt_executions WHERE action = 'copy' LIMIT 1",
    )
    assert row == notes["explain"]["revision"]
    assert (
        await scalar(owner, "SELECT count(*) FROM activity_events WHERE event_type LIKE 'prompt.%'")
        == 2
    )

    detail = (await owner.get(f"/api/v1/prompts/{explain_id}")).json()
    assert detail["stats"]["uses"] == 2
    by_uses = await owner.get("/api/v1/prompts", params={"sort": "-uses"})
    assert titles(by_uses.json())[0] == "Explain a concept"
    by_last = await owner.get("/api/v1/prompts", params={"sort": "-last_used"})
    assert titles(by_last.json())[0] == "Explain a concept"

    refused = await owner.post(f"/api/v1/prompts/{explain_id}/usage", json={"action": "execute"})
    assert refused.status_code == 422


async def test_statistics_survive_a_reindex(owner: ApiClient) -> None:
    notes = await library(owner)
    explain_id = notes["explain"]["id"]
    await owner.post(f"/api/v1/prompts/{explain_id}/usage", json={"action": "copy"})
    runtime = owner.app.state.services.vault
    from app.services.access import Actor, VaultAccess

    vault_id = await scalar(owner, "SELECT id FROM vaults LIMIT 1")
    await runtime.rebuild_index(VaultAccess(vault_id, "owner", Actor(None, "system")))
    detail = (await owner.get(f"/api/v1/prompts/{explain_id}")).json()
    assert detail["stats"]["copies"] == 1


# --- authorization ----------------------------------------------------------------------------


async def test_viewers_can_use_prompts_and_strangers_cannot(
    owner: ApiClient, tmp_path: Path
) -> None:
    notes = await library(owner)
    explain_id = notes["explain"]["id"]
    await add_user(owner, "viewer@example.test", "viewer password 123", role="viewer")
    viewer = second_client(owner)
    async with viewer.http:
        await viewer.login("viewer@example.test", "viewer password 123")
        assert (await viewer.get("/api/v1/prompts")).status_code == 200
        render = await viewer.post(
            f"/api/v1/prompts/{explain_id}/render", json={"variables": {"topic": "t"}}
        )
        assert render.status_code == 200
        usage = await viewer.post(f"/api/v1/prompts/{explain_id}/usage", json={"action": "copy"})
        assert usage.status_code == 200

    other_root = tmp_path / "other-vault"
    other_root.mkdir()
    owner.app.state.settings.vault_roots["other"] = other_root
    await add_user(
        owner, "other@example.test", "other password 123", role="owner", vault_root_key="other"
    )
    stranger = second_client(owner)
    async with stranger.http:
        await stranger.login("other@example.test", "other password 123")
        assert titles((await stranger.get("/api/v1/prompts")).json()) == []
        requests: list[tuple[str, str, dict[str, Any] | None]] = [
            ("GET", f"/api/v1/prompts/{explain_id}", None),
            ("POST", f"/api/v1/prompts/{explain_id}/render", {"variables": {}}),
            ("POST", f"/api/v1/prompts/{explain_id}/usage", {"action": "copy"}),
        ]
        for method, url, body in requests:
            response = await stranger.request(method, url, json=body)
            assert response.status_code == 404, url


async def test_usage_needs_csrf_and_a_session(owner: ApiClient) -> None:
    notes = await library(owner)
    url = f"/api/v1/prompts/{notes['explain']['id']}/usage"
    no_csrf = await owner.http.post(url, json={"action": "copy"})
    assert no_csrf.status_code == 403
    anonymous = second_client(owner)
    async with anonymous.http:
        assert (await anonymous.get("/api/v1/prompts")).status_code == 401

"""The worker process loop against a real vault: heartbeats, the watcher (external edits
indexed within 2 s), startup reconciliation, the periodic rescan and the reindex job."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import pytest

from app.worker import run_worker
from tests.conftest import ApiClient, SettingsFactory
from tests.integration.helpers import wait_for

pytestmark = pytest.mark.integration


@asynccontextmanager
async def running_worker(settings: Any) -> AsyncIterator[None]:
    stop = asyncio.Event()
    task = asyncio.create_task(run_worker(settings, stop, max_attempts=2, initial_delay_s=0.1))
    try:
        yield
    finally:
        stop.set()
        assert await asyncio.wait_for(task, timeout=30) == 0


def worker_settings(api_settings: SettingsFactory, **overrides: Any) -> Any:
    values: dict[str, Any] = {
        "watcher_enabled": True,
        "watcher_debounce_ms": 500,
        "worker_poll_s": 0.1,
        "worker_heartbeat_s": 0.5,
        "rescan_interval_s": 0,
        "backup_interval_hours": 0,
    }
    values.update(overrides)
    return api_settings(**values)


async def note_paths(owner: ApiClient) -> list[str]:
    items = (await owner.get("/api/v1/notes", params={"sort": "path"})).json()["items"]
    return [item["path"] for item in items]


def has_path(owner: ApiClient, path: str) -> Callable[[], Any]:
    async def check() -> bool:
        return path in await note_paths(owner)

    return check


async def test_readiness_reports_the_worker(
    owner: ApiClient, api_settings: SettingsFactory
) -> None:
    async def worker_ok() -> bool:
        body = (await owner.get("/api/v1/health/ready")).json()
        return any(c["name"] == "worker" and c["status"] == "ok" for c in body["checks"])

    assert not await worker_ok()
    async with running_worker(worker_settings(api_settings)):
        await wait_for(worker_ok, timeout_s=10)
    # A stopped worker removes its heartbeat.
    assert not await worker_ok()


async def test_a_vault_created_while_the_worker_runs_is_caught_up(
    api: ApiClient, api_settings: SettingsFactory, vault_dir: Path
) -> None:
    """Setup while the worker runs, then a file written before the new vault's watcher
    starts: it is indexed when the watcher comes up, not at the next periodic rescan."""
    async with running_worker(worker_settings(api_settings)):
        await asyncio.sleep(1.0)  # startup finished: no vault existed then
        await api.setup()
        (vault_dir / "Early.md").write_text("# Early\n", encoding="utf-8")
        await wait_for(has_path(api, "Early.md"), timeout_s=12)


async def test_external_edits_are_indexed_within_two_seconds(
    owner: ApiClient, api_settings: SettingsFactory, vault_dir: Path
) -> None:
    created = (
        await owner.post("/api/v1/notes", json={"path": "Kept.md", "content": "# Kept\n"})
    ).json()
    async with running_worker(worker_settings(api_settings)):
        await asyncio.sleep(1.0)  # let the watcher subscribe

        # A new file written by another program.
        (vault_dir / "Inbox").mkdir()
        (vault_dir / "Inbox" / "From Obsidian.md").write_text(
            "---\ntags: [external]\n---\n# From Obsidian\n\nlinks to [[Kept]]\n"
        )
        elapsed = await wait_for(has_path(owner, "Inbox/From Obsidian.md"), timeout_s=5)
        assert elapsed < 2.0, f"indexed after {elapsed:.2f}s"
        found = (await owner.get("/api/v1/search", params={"q": "obsidian"})).json()
        assert [hit["note"]["path"] for hit in found["items"]] == ["Inbox/From Obsidian.md"]

        # An external modification creates a revision with origin "external".
        (vault_dir / "Kept.md").write_text("# Kept\n\nedited in another editor\n")

        async def modified() -> bool:
            note = (await owner.get(f"/api/v1/notes/{created['id']}")).json()
            return bool(note["version"] == 2)

        elapsed = await wait_for(modified, timeout_s=5)
        assert elapsed < 2.0
        revisions = (await owner.get(f"/api/v1/notes/{created['id']}/revisions")).json()["items"]
        assert revisions[0]["origin"] == "external"

        # An external move keeps the note's identity.
        (vault_dir / "Archive").mkdir()
        (vault_dir / "Kept.md").rename(vault_dir / "Archive" / "Kept.md")
        await wait_for(has_path(owner, "Archive/Kept.md"), timeout_s=5)
        moved = (await owner.get(f"/api/v1/notes/{created['id']}")).json()
        assert moved["path"] == "Archive/Kept.md"

        # An external delete removes it from the index.
        (vault_dir / "Archive" / "Kept.md").unlink()

        async def deleted() -> bool:
            return "Archive/Kept.md" not in await note_paths(owner)

        await wait_for(deleted, timeout_s=5)
        assert (await owner.get(f"/api/v1/notes/{created['id']}")).status_code == 404


async def test_startup_reconciliation_and_rescan(
    owner: ApiClient, api_settings: SettingsFactory, vault_dir: Path
) -> None:
    (vault_dir / "Offline.md").write_text("# Written while the worker was down\n")
    settings = worker_settings(api_settings, watcher_enabled=False, rescan_interval_s=1)
    async with running_worker(settings):
        await wait_for(has_path(owner, "Offline.md"), timeout_s=5)
        # Without a watcher, the periodic rescan still finds changes.
        (vault_dir / "Rescanned.md").write_text("# Found by the rescan\n")
        await wait_for(has_path(owner, "Rescanned.md"), timeout_s=5)


async def test_reindex_job_runs_in_the_worker(
    owner: ApiClient, api_settings: SettingsFactory
) -> None:
    for index in range(3):
        await owner.post(
            "/api/v1/notes", json={"path": f"R{index}.md", "content": f"[[R{(index + 1) % 3}]]\n"}
        )
    before = await note_paths(owner)
    accepted = await owner.post("/api/v1/admin/reindex")
    assert accepted.status_code == 202
    job_id = accepted.json()["job_id"]
    duplicate = (await owner.post("/api/v1/admin/reindex")).json()
    assert duplicate["job_id"] == job_id
    assert duplicate["created"] is False

    async with running_worker(worker_settings(api_settings, watcher_enabled=False)):

        async def done() -> bool:
            jobs = (await owner.get("/api/v1/admin/jobs", params={"kind": "reindex"})).json()
            return any(j["id"] == job_id and j["status"] == "succeeded" for j in jobs["items"])

        await wait_for(done, timeout_s=15)
    assert await note_paths(owner) == before
    note = (await owner.get("/api/v1/notes")).json()["items"][0]
    detail = (await owner.get(f"/api/v1/notes/{note['id']}")).json()
    assert all(link["resolved"] for link in detail["outgoing_links"])

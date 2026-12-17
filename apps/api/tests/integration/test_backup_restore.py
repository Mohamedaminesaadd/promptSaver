"""Backups and restores, end to end: the shell scripts and the worker's snapshot job.

The scripts run in `PROMPTOS_DB_MODE=local` against the test database and restore into a
scratch database, so the development database is never touched.
"""

from __future__ import annotations

import asyncio
import io
import json
import os
import stat
import subprocess
import tarfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from pydantic import SecretStr
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import PROJECT_ROOT
from app.services.backup_service import BackupService
from tests.conftest import ApiClient, SettingsFactory

pytestmark = pytest.mark.integration

SCRIPTS = PROJECT_ROOT / "infrastructure" / "scripts"
SCRATCH_DB = "promptos_restore_check"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x01" * 40


def libpq_env(url: str, database_name: str | None = None) -> dict[str, str]:
    parsed = make_url(url)
    return {
        "PGHOST": parsed.host or "localhost",
        "PGPORT": str(parsed.port or 5432),
        "PGUSER": parsed.username or "",
        "PGPASSWORD": parsed.password or "",
        "PGDATABASE": database_name or parsed.database or "",
    }


def run_script(name: str, *args: str, env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    full_env = {
        "PATH": os.environ["PATH"],
        "HOME": os.environ.get("HOME", "/tmp"),
        "PROMPTOS_ENV_FILE": "/dev/null",
        "PROMPTOS_DB_MODE": "local",
        **env,
    }
    return subprocess.run(
        ["bash", str(SCRIPTS / name), *args],
        env=full_env,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )


@pytest.fixture
def scratch_database(database_url: str) -> Iterator[str]:
    yield SCRATCH_DB
    subprocess.run(
        ["dropdb", "--if-exists", "--force", SCRATCH_DB],
        env={**os.environ, **libpq_env(database_url)},
        capture_output=True,
        check=False,
    )


async def _populate(owner: ApiClient) -> dict[str, Any]:
    note: dict[str, Any] = (
        await owner.post(
            "/api/v1/notes",
            json={"path": "Projects/Plan.md", "content": "# Plan\n\n![[chart.png]]\n"},
        )
    ).json()
    await owner.post("/api/v1/attachments", files={"file": ("chart.png", PNG, "image/png")})
    deleted = (
        await owner.post("/api/v1/notes", json={"path": "Old.md", "content": "old\n"})
    ).json()
    await owner.delete(f"/api/v1/notes/{deleted['id']}")
    return note


async def _count(url: str, sql: str) -> Any:
    engine = create_async_engine(url)
    try:
        async with engine.connect() as connection:
            return await connection.scalar(text(sql))
    finally:
        await engine.dispose()


def _files(root: Path) -> dict[str, bytes]:
    return {
        str(path.relative_to(root)): path.read_bytes()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


async def test_backup_script_and_restore_script_round_trip(
    owner: ApiClient,
    database_url: str,
    vault_dir: Path,
    tmp_path: Path,
    scratch_database: str,
) -> None:
    note = await _populate(owner)
    backups = tmp_path / "backups"
    secret = make_url(database_url).password or ""

    made = run_script(
        "backup.sh",
        env={
            **libpq_env(database_url),
            "VAULT_PATH": str(vault_dir),
            "BACKUP_DIR": str(backups),
        },
    )
    assert made.returncode == 0, made.stderr
    archive = Path(made.stdout.strip())
    assert archive.parent == backups
    assert stat.S_IMODE(archive.stat().st_mode) == 0o600
    assert secret not in made.stdout + made.stderr

    with tarfile.open(archive) as tar:
        names = tar.getnames()
        manifest = json.loads(tar.extractfile("manifest.json").read())  # type: ignore[union-attr]
        archive_bytes = archive.read_bytes()
    assert "database.dump" in names
    assert "vault/default/Projects/Plan.md" in names
    assert "vault/default/Attachments/chart.png" in names
    assert "vault/default/.trash/Old.md" in names
    assert manifest["format"] == 1
    assert manifest["alembic_revisions"]
    assert secret.encode() not in archive_bytes or not secret

    # Restore into a scratch database and a vault that already holds something.
    restored_vault = tmp_path / "restored-vault"
    restored_vault.mkdir()
    (restored_vault / "stale.md").write_text("to be moved aside\n")
    restored = run_script(
        "restore.sh",
        str(archive),
        "--yes",
        env={**libpq_env(database_url, scratch_database), "VAULT_PATH": str(restored_vault)},
    )
    assert restored.returncode == 0, restored.stderr
    assert secret not in restored.stdout + restored.stderr

    assert _files(restored_vault) == _files(vault_dir)
    aside = list(tmp_path.glob("restored-vault.before-restore-*"))
    assert len(aside) == 1
    assert (aside[0] / "stale.md").is_file()

    scratch_url = make_url(database_url).set(database=scratch_database)
    scratch = scratch_url.render_as_string(hide_password=False)
    assert await _count(scratch, "SELECT count(*) FROM notes WHERE deleted_at IS NULL") == 1
    assert (
        str(await _count(scratch, "SELECT id FROM notes WHERE path = 'Projects/Plan.md'"))
        == (note["id"])
    )
    assert await _count(scratch, "SELECT count(*) FROM revisions") >= 2
    assert await _count(scratch, "SELECT count(*) FROM users") == 1


async def test_restored_backup_serves_the_api(
    owner: ApiClient,
    database_url: str,
    vault_dir: Path,
    tmp_path: Path,
    scratch_database: str,
    settings_factory: SettingsFactory,
) -> None:
    note = await _populate(owner)
    made = run_script(
        "backup.sh",
        env={**libpq_env(database_url), "VAULT_PATH": str(vault_dir), "BACKUP_DIR": str(tmp_path)},
    )
    assert made.returncode == 0, made.stderr
    restored_vault = tmp_path / "vault-restored"
    result = run_script(
        "restore.sh",
        made.stdout.strip(),
        "--yes",
        env={**libpq_env(database_url, scratch_database), "VAULT_PATH": str(restored_vault)},
    )
    assert result.returncode == 0, result.stderr

    from app.main import create_app
    from tests.conftest import _http_client, fast_auth_settings

    scratch = make_url(database_url).set(database=scratch_database)
    app = create_app(
        settings_factory(
            **fast_auth_settings(
                database_url=SecretStr(scratch.render_as_string(hide_password=False)),
                vault_path=restored_vault,
            )
        )
    )
    async with app.router.lifespan_context(app), _http_client(app) as http:
        client = ApiClient(http, app)
        assert (await client.login()).status_code == 200
        body = (await client.get(f"/api/v1/notes/{note['id']}")).json()
        assert body["content"] == (vault_dir / "Projects" / "Plan.md").read_text()
        trash = (await client.get("/api/v1/trash")).json()["items"]
        assert [item["original_path"] for item in trash] == ["Old.md"]


async def test_restore_refuses_tampered_or_unsafe_archives(
    owner: ApiClient, database_url: str, vault_dir: Path, tmp_path: Path
) -> None:
    await _populate(owner)
    made = run_script(
        "backup.sh",
        env={**libpq_env(database_url), "VAULT_PATH": str(vault_dir), "BACKUP_DIR": str(tmp_path)},
    )
    archive = Path(made.stdout.strip())
    target_env = {
        **libpq_env(database_url, "promptos_never_created"),
        "VAULT_PATH": str(tmp_path / "untouched"),
    }

    # A dump that does not match the manifest checksum.
    tampered = tmp_path / "tampered.tar.gz"
    with tarfile.open(archive) as source, tarfile.open(tampered, "w:gz") as out:
        for member in source.getmembers():
            data = source.extractfile(member) if member.isfile() else None
            if member.name == "database.dump" and data is not None:
                content = data.read() + b"tampered"
                member.size = len(content)
                out.addfile(member, io.BytesIO(content))
            else:
                out.addfile(member, data)
    refused = run_script("restore.sh", str(tampered), "--yes", env=target_env)
    assert refused.returncode != 0
    assert "checksum" in refused.stderr

    # Path traversal and links inside the archive.
    for name, kind in [("../escape.md", tarfile.REGTYPE), ("vault/default/link", tarfile.SYMTYPE)]:
        evil = tmp_path / f"evil-{kind!r}.tar.gz"
        with tarfile.open(evil, "w:gz") as out:
            member = tarfile.TarInfo(name)
            member.type = kind
            member.linkname = "/etc/passwd" if kind == tarfile.SYMTYPE else ""
            out.addfile(member, None if kind == tarfile.SYMTYPE else io.BytesIO(b""))
        result = run_script("restore.sh", str(evil), "--yes", env=target_env)
        assert result.returncode != 0, name
    assert not (tmp_path / "escape.md").exists()
    assert not (tmp_path / "untouched").exists()


async def test_backup_rotation_keeps_the_newest(
    owner: ApiClient, database_url: str, vault_dir: Path, tmp_path: Path
) -> None:
    env = {
        **libpq_env(database_url),
        "VAULT_PATH": str(vault_dir),
        "BACKUP_DIR": str(tmp_path / "rotating"),
        "BACKUP_KEEP": "2",
    }
    made = []
    for _ in range(3):
        result = run_script("backup.sh", env=env)
        assert result.returncode == 0, result.stderr
        made.append(Path(result.stdout.strip()).name)
        await asyncio.sleep(1.05)  # archive names have one-second resolution
    remaining = sorted(p.name for p in (tmp_path / "rotating").glob("*.tar.gz"))
    assert remaining == sorted(made[1:])


async def test_worker_snapshot_job_uses_the_same_layout(
    owner: ApiClient, vault_dir: Path, tmp_path: Path
) -> None:
    await _populate(owner)
    service = BackupService(owner.app.state.settings, owner.app.state.services.runtime)
    result = await service.snapshot()
    assert stat.S_IMODE(result.path.stat().st_mode) == 0o600
    with tarfile.open(result.path) as tar:
        names = tar.getnames()
        manifest = json.loads(tar.extractfile("manifest.json").read())  # type: ignore[union-attr]
    assert {"manifest.json", "database.dump", "vault/default/Projects/Plan.md"} <= set(names)
    assert manifest["vaults"][0]["root_key"] == "default"
    listed = await asyncio.to_thread(service.list_backups)
    assert [name for name, _, _ in listed] == [result.path.name]

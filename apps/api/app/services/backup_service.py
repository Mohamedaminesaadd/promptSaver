"""Backup snapshots (ARCHITECTURE.md §15): one `promptos-backup-<UTC time>.tar.gz` holding
`manifest.json`, `database.dump` (pg_dump custom format) and `vault/<root key>/…`.

Written to BACKUP_DIR only (never inside a vault). The database password reaches pg_dump
through its environment and is never logged. `infrastructure/scripts/backup.sh` produces
the same layout from the host, and `restore.sh` restores either.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import os
import tarfile
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import structlog
from sqlalchemy.engine import make_url

from app import __version__
from app.core.config import Settings
from app.models import Vault
from app.repositories.identity_repository import IdentityRepository
from app.repositories.system_repository import SystemRepository
from app.services.vault.context import VaultRuntime

log = structlog.get_logger(__name__)

ARCHIVE_PREFIX = "promptos-backup-"
ARCHIVE_SUFFIX = ".tar.gz"
FORMAT_VERSION = 1


class BackupError(RuntimeError):
    pass


@dataclass(frozen=True)
class BackupResult:
    path: Path
    size_bytes: int
    files: int
    removed: list[str]


def _pg_dump_command(settings: Settings, target: Path) -> tuple[list[str], dict[str, str]]:
    url = make_url(settings.database_url.get_secret_value())
    command = [
        settings.pg_dump_path,
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        f"--file={target}",
        f"--host={url.host or 'localhost'}",
        f"--port={url.port or 5432}",
        f"--username={url.username or 'postgres'}",
        f"--dbname={url.database or 'postgres'}",
    ]
    env = {key: value for key, value in os.environ.items() if not key.startswith("PG")}
    if url.password:
        env["PGPASSWORD"] = str(url.password)
    return command, env


async def _run_pg_dump(settings: Settings, target: Path) -> None:
    command, env = _pg_dump_command(settings, target)
    try:
        process = await asyncio.create_subprocess_exec(
            *command,
            env=env,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
    except FileNotFoundError:
        raise BackupError("pg_dump is not installed (set PG_DUMP_PATH)") from None
    _, stderr = await process.communicate()
    if process.returncode != 0:
        # pg_dump messages may echo connection details but never the password.
        message = stderr.decode(errors="replace").strip().splitlines()
        raise BackupError(f"pg_dump failed: {message[-1] if message else process.returncode}")


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _rotate(directory: Path, keep: int) -> list[str]:
    archives = sorted(
        item
        for item in directory.iterdir()
        if item.is_file()
        and item.name.startswith(ARCHIVE_PREFIX)
        and item.name.endswith(ARCHIVE_SUFFIX)
    )
    removed = []
    for stale in archives[: max(len(archives) - keep, 0)]:
        stale.unlink()
        removed.append(stale.name)
    return removed


class BackupService:
    def __init__(self, settings: Settings, runtime: VaultRuntime) -> None:
        self._settings = settings
        self._runtime = runtime

    async def snapshot(self) -> BackupResult:
        directory = self._settings.backup_dir
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        archive = directory / f"{ARCHIVE_PREFIX}{stamp}{ARCHIVE_SUFFIX}"
        partial = directory / f".{archive.name}.partial"
        dump = directory / f".database-{stamp}.dump"
        try:
            await _run_pg_dump(self._settings, dump)
            async with self._runtime.database.sessionmaker() as session:
                vaults = list(await IdentityRepository(session).list_vaults())
                migrations = sorted(await SystemRepository(session).applied_migrations() or [])
            dump_sha = await asyncio.to_thread(_sha256_file, dump)
            files = await asyncio.to_thread(
                self._write_archive, partial, dump, dump_sha, vaults, migrations, stamp
            )
            partial.replace(archive)
            os.chmod(archive, 0o600)
        finally:
            for leftover in (dump, partial):
                if leftover.exists():
                    leftover.unlink()
        removed = _rotate(directory, self._settings.backup_keep)
        size = archive.stat().st_size
        log.info(
            "backup.created",
            archive=archive.name,
            size_bytes=size,
            files=files,
            removed=len(removed),
        )
        return BackupResult(archive, size, files, removed)

    def _write_archive(
        self,
        target: Path,
        dump: Path,
        dump_sha: str,
        vaults: list[Vault],
        migrations: list[str],
        stamp: str,
    ) -> int:
        manifest: dict[str, object] = {
            "format": FORMAT_VERSION,
            "created_at": stamp,
            "app_version": __version__,
            "alembic_revisions": migrations,
            "database": {"file": "database.dump", "format": "pg_dump custom", "sha256": dump_sha},
            "vaults": [],
        }
        total_files = 0
        with tarfile.open(target, "w:gz") as archive:
            archive.add(dump, arcname="database.dump")
            vault_entries = []
            for vault in vaults:
                try:
                    storage = self._runtime.storages.get(vault)
                except Exception as exc:
                    log.warning(
                        "backup.vault_skipped", vault_id=str(vault.id), error=type(exc).__name__
                    )
                    continue
                count, size = storage.add_to_tar(archive, f"vault/{vault.root_key}")
                total_files += count
                vault_entries.append(
                    {
                        "id": str(vault.id),
                        "name": vault.name,
                        "root_key": vault.root_key,
                        "files": count,
                        "bytes": size,
                    }
                )
            manifest["vaults"] = vault_entries
            data = json.dumps(manifest, indent=2).encode()
            member = tarfile.TarInfo("manifest.json")
            member.size = len(data)
            member.mtime = int(datetime.now(UTC).timestamp())
            member.mode = 0o600
            archive.addfile(member, io.BytesIO(data))
        return total_files

    def list_backups(self) -> list[tuple[str, int, datetime]]:
        directory = self._settings.backup_dir
        if not directory.is_dir():
            return []
        found = []
        for item in sorted(directory.iterdir(), reverse=True):
            if (
                item.is_file()
                and item.name.startswith(ARCHIVE_PREFIX)
                and item.name.endswith(ARCHIVE_SUFFIX)
            ):
                info = item.stat()
                found.append((item.name, info.st_size, datetime.fromtimestamp(info.st_mtime, UTC)))
        return found

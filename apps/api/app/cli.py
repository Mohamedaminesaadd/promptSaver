"""Maintenance commands:  python -m app.cli <command>

    reindex      rebuild every derived table from the Markdown files (all vaults)
    reconcile    index external changes without clearing the index first
    backup       take a snapshot (database dump + vault files) into BACKUP_DIR

Commands run in this process, so they work while the worker is stopped. They take the
same per-vault lock as the API and the worker.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys

from pydantic import ValidationError

from app.core.config import get_settings
from app.core.db import Database
from app.core.logging import configure_logging
from app.services.backup_service import BackupService
from app.services.external_changes import ExternalChanges
from app.services.maintenance_service import MaintenanceService
from app.services.vault.context import VaultRuntime
from app.services.vault.service import VaultService


async def _run(command: str) -> dict[str, object]:
    settings = get_settings()
    database = Database(settings, application_name="promptos-cli")
    try:
        runtime = VaultRuntime(settings, database)
        vaults = VaultService(runtime)
        if command == "backup":
            result = await BackupService(settings, runtime).snapshot()
            return {"archive": result.path.name, "bytes": result.size_bytes, "files": result.files}
        report: dict[str, object] = {}
        for vault_id in await MaintenanceService(runtime).all_vault_ids():
            access = ExternalChanges.access(vault_id)
            if command == "reindex":
                stats = await vaults.rebuild_index(access)
            else:
                stats = await vaults.reconcile_all(access)
            report[str(vault_id)] = stats.as_dict()
        return report
    finally:
        await database.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description=__doc__.split("\n")[0])
    parser.add_argument("command", choices=["reindex", "reconcile", "backup"])
    args = parser.parse_args(argv)
    try:
        settings = get_settings()
    except ValidationError:
        sys.stderr.write("Invalid configuration. Check your .env (see .env.example).\n")
        return 2
    configure_logging(settings.log_level, settings.effective_log_format)
    result = asyncio.run(_run(args.command))
    sys.stdout.write(json.dumps(result, indent=2) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())

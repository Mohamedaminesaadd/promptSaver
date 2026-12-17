"""Bring changes made outside PromptOS (Obsidian, git, an editor) into the index.

Runs in the worker only (ARCHITECTURE.md §6.3):

- a full reconciliation of every vault at startup,
- one filesystem watcher per vault; debounced batches are reconciled path by path. A
  vault created while the worker runs (first-run setup) is reconciled once its watcher
  is up, so files written before that are not left to the periodic rescan,
- a periodic full rescan that catches anything the watcher missed (network shares,
  events lost while the worker was down).

Everything goes through `VaultService`, under the per-vault lock, with origin `external`.
"""

from __future__ import annotations

import asyncio
import uuid
from dataclasses import dataclass, field

import structlog

from app.jobs.runner import wait_or_stop
from app.repositories.identity_repository import IdentityRepository
from app.services.access import EXTERNAL_ACTOR, VaultAccess
from app.services.vault.reconcile import ReconcileStats
from app.services.vault.service import VaultService
from app.vault.watcher import VaultWatcher

log = structlog.get_logger(__name__)

VAULT_REFRESH_S = 5.0
MAX_BATCH_WAIT_S = 1.5


@dataclass
class _Watched:
    watcher: VaultWatcher
    task: asyncio.Task[None]


@dataclass
class ExternalChanges:
    vault: VaultService
    debounce_s: float = 0.5
    refresh_s: float = VAULT_REFRESH_S
    _watched: dict[uuid.UUID, _Watched] = field(default_factory=dict)
    _first_pass_done: bool = False

    async def _vaults(self) -> list[tuple[uuid.UUID, str]]:
        async with self.vault.runtime.database.sessionmaker() as session:
            return [(v.id, v.root_key) for v in await IdentityRepository(session).list_vaults()]

    @staticmethod
    def access(vault_id: uuid.UUID) -> VaultAccess:
        return VaultAccess(vault_id, "owner", EXTERNAL_ACTOR)

    def _log(self, event: str, vault_id: uuid.UUID, stats: ReconcileStats) -> None:
        if stats.changed or stats.skipped:
            log.info(event, vault_id=str(vault_id), **stats.as_dict())

    async def _reconcile_vault(self, vault_id: uuid.UUID, event: str) -> None:
        try:
            stats = await self.vault.reconcile_all(self.access(vault_id))
        except Exception as exc:
            log.error(
                "external.reconcile_failed",
                vault_id=str(vault_id),
                error=type(exc).__name__,
                exc_info=exc,
            )
            return
        self._log(event, vault_id, stats)

    async def reconcile_everything(self, event: str = "external.reconciled") -> None:
        for vault_id, _ in await self._vaults():
            await self._reconcile_vault(vault_id, event)

    async def _on_batch(self, vault_id: uuid.UUID, paths: set[str]) -> None:
        stats = await self.vault.reconcile_paths(self.access(vault_id), sorted(paths))
        self._log("external.batch_indexed", vault_id, stats)

    async def _start_new_watchers(self, stop_event: asyncio.Event) -> None:
        for vault_id, root_key in await self._vaults():
            if vault_id in self._watched:
                continue
            root = self.vault.runtime.settings.vault_root(root_key)
            if not root.is_dir():
                continue

            async def on_batch(paths: set[str], vault_id: uuid.UUID = vault_id) -> None:
                await self._on_batch(vault_id, paths)

            watcher = VaultWatcher(
                root,
                on_batch,
                debounce_s=self.debounce_s,
                max_wait_s=max(MAX_BATCH_WAIT_S, self.debounce_s),
            )
            watcher.start()
            task = asyncio.create_task(watcher.run(stop_event), name=f"watch:{vault_id}")
            self._watched[vault_id] = _Watched(watcher, task)
            log.info("external.watching", vault_id=str(vault_id))
            if self._first_pass_done:
                # A vault created since startup: catch up on files written before the
                # watcher existed (startup reconciliation covers the vaults found first).
                await self._reconcile_vault(vault_id, "external.caught_up")
        self._first_pass_done = True

    async def watch(self, stop_event: asyncio.Event) -> None:
        """Watch every vault, picking up vaults created later (first-run setup)."""
        try:
            while not stop_event.is_set():
                try:
                    await self._start_new_watchers(stop_event)
                except Exception as exc:
                    log.warning("external.watch_refresh_failed", error=type(exc).__name__)
                if await wait_or_stop(stop_event, self.refresh_s):
                    break
        finally:
            for watched in self._watched.values():
                watched.watcher.stop()
            await asyncio.gather(
                *(watched.task for watched in self._watched.values()), return_exceptions=True
            )
            self._watched.clear()

    async def rescan(self, stop_event: asyncio.Event, interval_s: float) -> None:
        while not await wait_or_stop(stop_event, interval_s):
            await self.reconcile_everything("external.rescan_indexed")

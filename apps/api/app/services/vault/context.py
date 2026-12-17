"""Per-operation context for vault reads and writes (ARCHITECTURE.md §8.2).

`VaultRuntime.write()` implements the start and end of the write pipeline: resolve the
vault, check the role, open a transaction, take the per-vault advisory lock, and at the end
notify listeners of the change-log sequence and commit. Errors that must be reported after
the commit (a revision conflict whose losing content was saved) are raised once the
transaction is durable.
"""

from __future__ import annotations

import asyncio
import hashlib
import uuid
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import asynccontextmanager, contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, TypeVar

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.db import Database
from app.core.exceptions import AppError, NotFoundError
from app.markdown.links import Candidate, LinkIndex, note_lookup_key
from app.models import Vault
from app.repositories.history_repository import HistoryRepository
from app.repositories.identity_repository import IdentityRepository
from app.repositories.index_repository import IndexRepository
from app.services.access import Actor, Origin, VaultAccess
from app.vault.path import path_key
from app.vault.storage import VaultStorage

T = TypeVar("T")

_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)


def utc_now() -> datetime:
    return datetime.now(UTC)


def mtime_datetime(mtime_ns: int) -> datetime:
    """File modification time at microsecond precision (what timestamptz stores)."""
    return _EPOCH + timedelta(microseconds=mtime_ns // 1000)


def vault_lock_key(vault_id: uuid.UUID) -> int:
    digest = hashlib.sha256(b"promptos.vault:" + vault_id.bytes).digest()
    return int.from_bytes(digest[:8], "big", signed=True)


class VaultStorages:
    """One `VaultStorage` per configured vault root, created on first use."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._storages: dict[str, VaultStorage] = {}

    def get(self, vault: Vault) -> VaultStorage:
        storage = self._storages.get(vault.root_key)
        if storage is None:
            try:
                root = self._settings.vault_root(vault.root_key)
            except KeyError:
                raise NotFoundError("The vault's storage is not configured") from None
            storage = VaultStorage.open(root, create=True)
            self._storages[vault.root_key] = storage
        return storage


@dataclass
class ReadContext:
    session: AsyncSession
    vault: Vault
    storage: VaultStorage
    access: VaultAccess
    settings: Settings
    index: IndexRepository
    history: HistoryRepository
    _links: LinkIndex | None = field(default=None, init=False, repr=False)

    async def io(self, function: Callable[..., T], *args: Any, **kwargs: Any) -> T:
        """Run blocking filesystem work off the event loop."""
        return await asyncio.to_thread(function, *args, **kwargs)

    async def link_index(self) -> LinkIndex:
        """Lookup tables of every live note, alias and attachment, built once per operation
        (and again after `invalidate_links`)."""
        if self._links is None:
            notes, aliases, attachments = await self.index.link_targets(self.vault.id)
            links = LinkIndex.empty()
            alias_map: dict[uuid.UUID, list[str]] = {}
            for note_id, alias in aliases:
                alias_map.setdefault(note_id, []).append(alias)
            for note_id, path in notes:
                links.add_note(
                    Candidate(note_id, path, note_lookup_key(path)), alias_map.get(note_id, ())
                )
            for attachment_id, path in attachments:
                links.add_attachment(Candidate(attachment_id, path, path_key(path)))
            self._links = links
        return self._links

    def invalidate_links(self) -> None:
        self._links = None


@dataclass
class WriteContext(ReadContext):
    now: datetime = field(default_factory=utc_now)
    last_seq: int | None = None
    deferred_error: AppError | None = None

    @property
    def actor(self) -> Actor:
        return self.access.actor

    @property
    def vault_id(self) -> uuid.UUID:
        return self.vault.id

    async def change(
        self,
        *,
        entity_type: str,
        entity_id: uuid.UUID | None,
        op: str,
        path: str | None,
        old_path: str | None = None,
        revision: str | None = None,
        note_type: str | None = None,
        origin_ref: str | None = None,
    ) -> int:
        seq = await self.history.add_change(
            vault_id=self.vault.id,
            entity_type=entity_type,
            entity_id=entity_id,
            op=op,
            path=path,
            old_path=old_path,
            revision=revision,
            note_type=note_type,
            origin=self.actor.origin,
            origin_ref=origin_ref if origin_ref is not None else self.actor.origin_ref,
            device_id=self.actor.device_id,
        )
        self.last_seq = seq
        return seq

    @contextmanager
    def acting_as(self, origin: Origin, origin_ref: str | None = None) -> Iterator[None]:
        """Record changes made inside the block with another origin (for example an
        external edit discovered while handling a web request)."""
        previous = self.access
        self.access = previous.as_origin(origin, origin_ref)
        try:
            yield
        finally:
            self.access = previous

    async def add_revision(
        self,
        *,
        note_id: uuid.UUID,
        version: int,
        revision: str,
        parent_revision: str | None,
        path: str,
        content: str,
        origin_ref: str | None = None,
    ) -> None:
        await self.history.add_revision(
            vault_id=self.vault.id,
            note_id=note_id,
            version=version,
            revision=revision,
            parent_revision=parent_revision,
            path=path,
            content=content,
            origin=self.actor.origin,
            origin_ref=origin_ref if origin_ref is not None else self.actor.origin_ref,
            author_id=self.actor.user_id,
            device_id=self.actor.device_id,
        )


class VaultRuntime:
    """Shared by the API and the worker: settings, database and vault storages."""

    def __init__(self, settings: Settings, database: Database) -> None:
        self.settings = settings
        self.database = database
        self.storages = VaultStorages(settings)

    async def _load(self, session: AsyncSession, access: VaultAccess) -> tuple[Vault, VaultStorage]:
        vault = await IdentityRepository(session).get_vault(access.vault_id)
        if vault is None:
            raise NotFoundError("The vault does not exist")
        return vault, self.storages.get(vault)

    @asynccontextmanager
    async def read(self, access: VaultAccess) -> AsyncIterator[ReadContext]:
        async with self.database.sessionmaker() as session:
            vault, storage = await self._load(session, access)
            yield ReadContext(
                session=session,
                vault=vault,
                storage=storage,
                access=access,
                settings=self.settings,
                index=IndexRepository(session),
                history=HistoryRepository(session),
            )

    @asynccontextmanager
    async def write(self, access: VaultAccess) -> AsyncIterator[WriteContext]:
        access.require_write()
        async with self.database.sessionmaker() as session:
            async with session.begin():
                vault, storage = await self._load(session, access)
                history = HistoryRepository(session)
                await history.lock_vault(vault_lock_key(vault.id))
                context = WriteContext(
                    session=session,
                    vault=vault,
                    storage=storage,
                    access=access,
                    settings=self.settings,
                    index=IndexRepository(session),
                    history=history,
                )
                yield context
                if context.last_seq is not None:
                    await history.notify_changes(vault.id, context.last_seq)
            if context.deferred_error is not None:
                raise context.deferred_error

"""Filesystem watcher for external edits (Obsidian, git, text editors).

watchdog (inotify on Linux) reports events on its own thread. They are handed to the event
loop, collected into batches and debounced: a batch closes after `debounce_s` without new
events, or at the latest after `max_wait_s`, so a stream of saves is still processed within
about two seconds. Hidden entries (`.trash`, `.obsidian`, temporary files) are ignored.
PromptOS's own writes also trigger events; reconciliation finds their hash already indexed
and does nothing.
"""

from __future__ import annotations

import asyncio
import os
import time
from collections.abc import Awaitable, Callable
from pathlib import Path

import structlog
from watchdog.events import FileSystemEvent, FileSystemEventHandler
from watchdog.observers import Observer
from watchdog.observers.api import BaseObserver

from app.vault.storage import is_ignored_name

log = structlog.get_logger(__name__)

BatchHandler = Callable[[set[str]], Awaitable[None]]


def _relative(root: Path, raw: str | bytes) -> str | None:
    text = os.fsdecode(raw)
    try:
        relative = os.path.relpath(text, root)
    except ValueError:
        return None
    if relative == "." or relative.startswith(".."):
        return None
    relative = relative.replace(os.sep, "/")
    if any(is_ignored_name(part) for part in relative.split("/")):
        return None
    return relative


class _Handler(FileSystemEventHandler):
    def __init__(
        self, root: Path, loop: asyncio.AbstractEventLoop, queue: asyncio.Queue[str]
    ) -> None:
        self._root = root
        self._loop = loop
        self._queue = queue

    def on_any_event(self, event: FileSystemEvent) -> None:
        if event.event_type in {"opened", "closed_no_write"}:
            return
        for raw in (event.src_path, getattr(event, "dest_path", "")):
            if not raw:
                continue
            relative = _relative(self._root, raw)
            if relative is not None:
                self._loop.call_soon_threadsafe(self._queue.put_nowait, relative)


class VaultWatcher:
    def __init__(
        self,
        root: Path,
        on_batch: BatchHandler,
        *,
        debounce_s: float = 0.5,
        max_wait_s: float = 1.5,
    ) -> None:
        self._root = root
        self._on_batch = on_batch
        self._debounce_s = debounce_s
        self._max_wait_s = max_wait_s
        self._queue: asyncio.Queue[str] = asyncio.Queue()
        self._observer: BaseObserver | None = None

    def start(self) -> None:
        loop = asyncio.get_running_loop()
        observer = Observer()
        observer.schedule(_Handler(self._root, loop, self._queue), str(self._root), recursive=True)
        observer.daemon = True
        observer.start()
        self._observer = observer
        log.info("watcher.started")

    def stop(self) -> None:
        if self._observer is not None:
            self._observer.stop()
            self._observer.join(timeout=5)
            self._observer = None
            log.info("watcher.stopped")

    async def run(self, stop_event: asyncio.Event) -> None:
        """Deliver debounced batches until `stop_event` is set."""
        while not stop_event.is_set():
            first = await self._next(stop_event, wait_s=None)
            if first is None:
                return
            batch = {first}
            started = time.monotonic()
            while True:
                remaining = self._max_wait_s - (time.monotonic() - started)
                if remaining <= 0:
                    break
                item = await self._next(stop_event, wait_s=min(self._debounce_s, remaining))
                if item is None:
                    break
                batch.add(item)
            try:
                await self._on_batch(batch)
            except Exception as exc:
                log.error("watcher.batch_failed", error=type(exc).__name__, exc_info=exc)

    async def _next(self, stop_event: asyncio.Event, wait_s: float | None) -> str | None:
        get = asyncio.ensure_future(self._queue.get())
        stop = asyncio.ensure_future(stop_event.wait())
        try:
            done, _ = await asyncio.wait(
                {get, stop}, timeout=wait_s, return_when=asyncio.FIRST_COMPLETED
            )
        finally:
            for task in (get, stop):
                if not task.done():
                    task.cancel()
        if get in done:
            return get.result()
        return None

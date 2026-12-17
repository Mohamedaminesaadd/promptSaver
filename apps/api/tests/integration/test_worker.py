"""Worker foundation: connects to PostgreSQL and shuts down gracefully."""

from __future__ import annotations

import asyncio
import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

import pytest
from pydantic import SecretStr

from app.core.config import API_DIR
from app.worker import run_worker
from tests.conftest import SettingsFactory, build_settings

pytestmark = pytest.mark.integration


async def test_run_worker_connects_and_stops_on_event(
    database_url: str, settings_factory: SettingsFactory
) -> None:
    stop = asyncio.Event()
    asyncio.get_running_loop().call_later(0.3, stop.set)

    exit_code = await run_worker(settings_factory(database_url=SecretStr(database_url)), stop)

    assert exit_code == 0


async def test_run_worker_fails_after_retries_without_database() -> None:
    exit_code = await run_worker(
        build_settings(), asyncio.Event(), max_attempts=2, initial_delay_s=0.05
    )
    assert exit_code == 1


def test_worker_process_handles_sigterm(database_url: str, vault_dir: Path) -> None:
    settings = build_settings(database_url=SecretStr(database_url), vault_path=vault_dir)
    env = {
        **os.environ,
        "DATABASE_URL": database_url,
        "PROMPTOS_SECRET_KEY": settings.promptos_secret_key.get_secret_value(),
        "PROMPTOS_ENCRYPTION_KEY": settings.promptos_encryption_key.get_secret_value(),
        "VAULT_PATH": str(vault_dir),
        "LOG_FORMAT": "json",
        "LOG_LEVEL": "INFO",
        "ENVIRONMENT": "test",
    }
    process = subprocess.Popen(
        [sys.executable, "-m", "app.worker"],
        cwd=API_DIR,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    events: list[str] = []
    try:
        assert process.stdout is not None
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            line = process.stdout.readline()
            if not line:
                break
            events.append(json.loads(line)["event"])
            if events[-1] == "worker.started":
                break
        assert "worker.started" in events, events

        process.send_signal(signal.SIGTERM)
        remaining, _ = process.communicate(timeout=15)
    finally:
        if process.poll() is None:
            process.kill()

    events += [json.loads(line)["event"] for line in remaining.splitlines() if line.strip()]
    assert process.returncode == 0
    # Background loops may log while they wind down, between "stopping" and "stopped".
    assert events.index("worker.signal_received") < events.index("worker.stopping")
    assert events[-1] == "worker.stopped"

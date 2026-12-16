"""Configuration loading and validation."""

from __future__ import annotations

import base64
import secrets
from pathlib import Path

import pytest
from pydantic import SecretStr, ValidationError

from app.core.config import PROJECT_ROOT, Settings
from tests.conftest import build_settings

GOOD_SECRET = "s" * 48
GOOD_KEY = base64.urlsafe_b64encode(b"k" * 32).decode()


def _env(monkeypatch: pytest.MonkeyPatch, **values: str) -> None:
    for name in (
        "DATABASE_URL",
        "PROMPTOS_SECRET_KEY",
        "PROMPTOS_ENCRYPTION_KEY",
        "ENVIRONMENT",
        "LOG_FORMAT",
        "CORS_ORIGINS",
        "VAULT_PATH",
    ):
        monkeypatch.delenv(name, raising=False)
    for name, value in values.items():
        monkeypatch.setenv(name, value)


def test_valid_settings_load_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    _env(
        monkeypatch,
        DATABASE_URL="postgresql+asyncpg://u:p@localhost:5432/promptos",
        PROMPTOS_SECRET_KEY=GOOD_SECRET,
        PROMPTOS_ENCRYPTION_KEY=GOOD_KEY,
        ENVIRONMENT="production",
        LOG_FORMAT="",
        CORS_ORIGINS="http://localhost:5173, https://notes.example.com",
    )
    settings = Settings(_env_file=None)

    assert settings.environment == "production"
    assert settings.effective_log_format == "json"
    assert settings.docs_enabled is False
    assert settings.cors_origins == ["http://localhost:5173", "https://notes.example.com"]


def test_missing_required_secrets_are_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    _env(monkeypatch, DATABASE_URL="postgresql+asyncpg://u:p@localhost:5432/promptos")

    with pytest.raises(ValidationError) as excinfo:
        Settings(_env_file=None)

    missing = {error["loc"][0] for error in excinfo.value.errors()}
    assert missing == {"promptos_secret_key", "promptos_encryption_key"}


@pytest.mark.parametrize(
    ("field", "value", "message"),
    [
        ("promptos_secret_key", "too-short", "at least 32 characters"),
        ("promptos_secret_key", "__GENERATE__" + "x" * 40, "placeholder"),
        ("promptos_encryption_key", "not base64 !!", "exactly 32 bytes"),
        ("promptos_encryption_key", base64.b64encode(b"short").decode(), "exactly 32 bytes"),
        ("database_url", "postgresql://u:p@localhost/promptos", "postgresql+asyncpg://"),
        ("database_url", "postgresql+asyncpg://u:__GENERATE__@localhost/p", "placeholder"),
    ],
)
def test_invalid_values_are_rejected(field: str, value: str, message: str) -> None:
    with pytest.raises(ValidationError) as excinfo:
        build_settings(**{field: SecretStr(value)})

    assert message in str(excinfo.value)
    # Secret inputs must never be echoed back in error messages.
    assert value not in str(excinfo.value)


def test_invalid_cors_origin_is_rejected() -> None:
    with pytest.raises(ValidationError, match="Invalid CORS origin"):
        build_settings(cors_origins=["localhost:5173/"])


def test_relative_vault_path_resolves_from_project_root() -> None:
    settings = build_settings(vault_path=Path("vault-data"))
    assert settings.vault_path == (PROJECT_ROOT / "vault-data").resolve()


def test_absolute_vault_path_is_kept(tmp_path: Path) -> None:
    assert build_settings(vault_path=tmp_path).vault_path == tmp_path.resolve()


def test_secrets_are_masked_in_repr() -> None:
    secret = secrets.token_urlsafe(48)
    settings = build_settings(promptos_secret_key=SecretStr(secret))
    assert secret not in repr(settings)
    assert secret not in str(settings.model_dump())


def test_console_logs_outside_production() -> None:
    assert build_settings(environment="development").effective_log_format == "console"
    assert build_settings(environment="development").docs_enabled is True

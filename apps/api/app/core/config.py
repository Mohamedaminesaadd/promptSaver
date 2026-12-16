"""Application settings loaded from the environment and `.env` files.

Precedence (highest first): explicit init arguments, environment variables,
`apps/api/.env`, the repository-root `.env`, defaults.
"""

from __future__ import annotations

import base64
import binascii
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import AnyHttpUrl, Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

API_DIR = Path(__file__).resolve().parents[2]
"""`apps/api` in a checkout, `/app` in the container image."""


def _find_project_root() -> Path:
    """Repository root in a checkout (the directory holding docker-compose.yml)."""
    candidate = API_DIR.parent.parent
    if (candidate / "docker-compose.yml").is_file():
        return candidate
    return Path.cwd()


PROJECT_ROOT = _find_project_root()

_PLACEHOLDERS = ("__GENERATE__", "change-me", "changeme", "replace-me")
_MIN_SECRET_KEY_LENGTH = 32
_ENCRYPTION_KEY_BYTES = 32

Environment = Literal["development", "test", "production"]
LogFormat = Literal["console", "json"]


def _reject_placeholder(value: str, name: str) -> None:
    lowered = value.lower()
    if any(marker.lower() in lowered for marker in _PLACEHOLDERS):
        raise ValueError(f"{name} still contains a placeholder value; run `make env`")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(PROJECT_ROOT / ".env", API_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
        frozen=True,
    )

    app_name: str = "PromptOS"
    environment: Environment = "development"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    log_format: LogFormat | None = None

    database_url: SecretStr
    database_pool_size: int = Field(default=5, ge=1, le=50)
    database_max_overflow: int = Field(default=5, ge=0, le=50)
    database_connect_timeout_s: float = Field(default=5.0, gt=0, le=60)

    vault_path: Path = Path("vault-data")

    promptos_secret_key: SecretStr
    promptos_encryption_key: SecretStr

    public_base_url: AnyHttpUrl = AnyHttpUrl("http://localhost:5173")
    cors_origins: Annotated[list[str], NoDecode] = Field(default_factory=list)

    readiness_timeout_s: float = Field(default=3.0, gt=0, le=30)

    # --- validators -----------------------------------------------------------------

    @field_validator("log_format", mode="before")
    @classmethod
    def _empty_log_format_is_default(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("log_level", mode="before")
    @classmethod
    def _upper_log_level(cls, value: Any) -> Any:
        return value.upper() if isinstance(value, str) else value

    @field_validator("database_url")
    @classmethod
    def _validate_database_url(cls, value: SecretStr) -> SecretStr:
        url = value.get_secret_value()
        if not url.startswith("postgresql+asyncpg://"):
            raise ValueError("DATABASE_URL must use the postgresql+asyncpg:// scheme")
        _reject_placeholder(url, "DATABASE_URL")
        return value

    @field_validator("promptos_secret_key")
    @classmethod
    def _validate_secret_key(cls, value: SecretStr) -> SecretStr:
        secret = value.get_secret_value()
        _reject_placeholder(secret, "PROMPTOS_SECRET_KEY")
        if len(secret) < _MIN_SECRET_KEY_LENGTH:
            raise ValueError(
                f"PROMPTOS_SECRET_KEY must be at least {_MIN_SECRET_KEY_LENGTH} characters"
            )
        return value

    @field_validator("promptos_encryption_key")
    @classmethod
    def _validate_encryption_key(cls, value: SecretStr) -> SecretStr:
        raw = value.get_secret_value().strip()
        _reject_placeholder(raw, "PROMPTOS_ENCRYPTION_KEY")
        decoded: bytes | None = None
        for altchars in (b"-_", b"+/"):
            try:
                decoded = base64.b64decode(raw, altchars=altchars, validate=True)
                break
            except (binascii.Error, ValueError):
                continue
        if decoded is None or len(decoded) != _ENCRYPTION_KEY_BYTES:
            raise ValueError(
                "PROMPTOS_ENCRYPTION_KEY must be base64 encoding exactly "
                f"{_ENCRYPTION_KEY_BYTES} bytes"
            )
        return value

    @field_validator("vault_path")
    @classmethod
    def _resolve_vault_path(cls, value: Path) -> Path:
        path = value.expanduser()
        if not path.is_absolute():
            path = PROJECT_ROOT / path
        return path.resolve()

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_cors_origins(cls, value: Any) -> Any:
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        return value

    @field_validator("cors_origins")
    @classmethod
    def _validate_cors_origins(cls, value: list[str]) -> list[str]:
        for origin in value:
            if not origin.startswith(("http://", "https://")) or origin.endswith("/"):
                raise ValueError(
                    f"Invalid CORS origin {origin!r}: use scheme://host[:port] with no trailing /"
                )
        return value

    # --- derived values ------------------------------------------------------------------

    @property
    def effective_log_format(self) -> LogFormat:
        if self.log_format is not None:
            return self.log_format
        return "json" if self.environment == "production" else "console"

    @property
    def docs_enabled(self) -> bool:
        """Interactive API docs are served outside production only."""
        return self.environment != "production"


@lru_cache
def get_settings() -> Settings:
    """Process-wide settings, loaded once. Raises `ValidationError` on bad configuration."""
    return Settings()  # required values come from the environment

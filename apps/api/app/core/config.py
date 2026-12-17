"""Application settings loaded from the environment and `.env` files.

Precedence (highest first): explicit init arguments, environment variables,
`apps/api/.env`, the repository-root `.env`, defaults.
"""

from __future__ import annotations

import base64
import binascii
import re
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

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

    # --- authentication (ARCHITECTURE.md §14) ---------------------------------------------
    session_idle_days: int = Field(default=14, ge=1, le=365)
    session_absolute_days: int = Field(default=90, ge=1, le=365)
    # None: Secure cookies when PUBLIC_BASE_URL is HTTPS or ENVIRONMENT=production.
    session_cookie_secure: bool | None = None
    allow_registration: bool = False
    # Argon2id cost (RFC 9106 second recommended option by default). Tests lower these.
    argon2_time_cost: int = Field(default=3, ge=1, le=10)
    argon2_memory_kib: int = Field(default=65536, ge=1024, le=1048576)
    argon2_parallelism: int = Field(default=4, ge=1, le=16)
    login_rate_per_minute: int = Field(default=5, ge=1, le=1000)
    login_rate_per_hour_per_account: int = Field(default=20, ge=1, le=10000)

    # --- vault ----------------------------------------------------------------------------
    # Extra vault roots by key (JSON object), for deployments with more than one vault.
    # The default vault always maps to VAULT_PATH.
    vault_roots: dict[str, Path] = Field(default_factory=dict)
    max_upload_mb: int = Field(default=25, ge=1, le=1024)
    trash_retention_days: int = Field(default=30, ge=1, le=3650)
    write_ids_to_frontmatter: bool = True
    rescan_interval_s: int = Field(default=300, ge=0, le=86400)
    watcher_enabled: bool = True
    watcher_debounce_ms: int = Field(default=500, ge=50, le=10000)

    # --- backups and worker ---------------------------------------------------------------
    backup_dir: Path = Path("backups")
    backup_keep: int = Field(default=7, ge=1, le=365)
    backup_interval_hours: int = Field(default=24, ge=0, le=8760)
    pg_dump_path: str = "pg_dump"
    worker_heartbeat_s: float = Field(default=10.0, gt=0, le=300)
    worker_poll_s: float = Field(default=1.0, gt=0, le=60)
    job_visibility_s: int = Field(default=600, ge=10, le=86400)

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

    @field_validator("vault_path", "backup_dir")
    @classmethod
    def _resolve_project_path(cls, value: Path) -> Path:
        return _absolute_path(value)

    @field_validator("vault_roots")
    @classmethod
    def _resolve_vault_roots(cls, value: dict[str, Path]) -> dict[str, Path]:
        roots: dict[str, Path] = {}
        for key, path in value.items():
            if key == DEFAULT_VAULT_KEY or not _VAULT_KEY_PATTERN.fullmatch(key):
                raise ValueError(f"Invalid vault root key {key!r}")
            roots[key] = _absolute_path(path)
        return roots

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

    @property
    def cookie_secure(self) -> bool:
        if self.session_cookie_secure is not None:
            return self.session_cookie_secure
        return self.environment == "production" or self.public_base_url.scheme == "https"

    @property
    def session_cookie_name(self) -> str:
        """`__Host-` cookies must be Secure, so plain-HTTP setups use the unprefixed name."""
        return SECURE_SESSION_COOKIE if self.cookie_secure else INSECURE_SESSION_COOKIE

    @property
    def public_origin(self) -> str:
        return url_origin(str(self.public_base_url))

    @property
    def trusted_origins(self) -> frozenset[str]:
        """Origins allowed to send cookie-authenticated unsafe requests (besides same-origin)."""
        return frozenset({self.public_origin, *self.cors_origins})

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    def vault_root(self, root_key: str) -> Path:
        """Directory of a vault. `root_key` is a configuration key, never a path."""
        if root_key == DEFAULT_VAULT_KEY:
            return self.vault_path
        try:
            return self.vault_roots[root_key]
        except KeyError:
            raise KeyError(f"No vault root is configured for {root_key!r}") from None


DEFAULT_VAULT_KEY = "default"
SECURE_SESSION_COOKIE = "__Host-promptos_session"
INSECURE_SESSION_COOKIE = "promptos_session"
_VAULT_KEY_PATTERN = re.compile(r"[a-z0-9][a-z0-9_-]{0,62}")
_DEFAULT_PORTS = {"http": 80, "https": 443}


def _absolute_path(value: Path) -> Path:
    path = value.expanduser()
    if not path.is_absolute():
        path = PROJECT_ROOT / path
    return path.resolve()


def url_origin(url: str) -> str:
    """`scheme://host[:port]` of a URL, lowercased, default port omitted."""
    parts = urlsplit(url)
    scheme = parts.scheme.lower()
    host = (parts.hostname or "").lower()
    if ":" in host:  # IPv6 literal
        host = f"[{host}]"
    port = parts.port
    if port is None or port == _DEFAULT_PORTS.get(scheme):
        return f"{scheme}://{host}"
    return f"{scheme}://{host}:{port}"


@lru_cache
def get_settings() -> Settings:
    """Process-wide settings, loaded once. Raises `ValidationError` on bad configuration."""
    return Settings()  # required values come from the environment

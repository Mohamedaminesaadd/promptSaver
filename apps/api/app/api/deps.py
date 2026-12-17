"""FastAPI dependencies shared by routers.

Process-wide objects (settings, database, services) live on `app.state`, created by the
application factory and lifespan, so tests can build isolated apps.

Authentication (ARCHITECTURE.md §14, API_DESIGN.md §1 and §10):

- `Authorization: Bearer pat_…` authenticates a personal access token. Scopes apply and
  CSRF does not (browsers never attach the header on their own).
- Otherwise the session cookie authenticates a browser. Unsafe methods then need a
  trusted `Origin` (when the browser sends one) and a valid `X-CSRF-Token`.
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, url_origin
from app.core.db import Database
from app.core.exceptions import (
    CsrfFailedError,
    ForbiddenError,
    InsufficientScopeError,
    NotAuthenticatedError,
    ServiceUnavailableError,
    SessionExpiredError,
)
from app.core.rate_limit import RateLimiter
from app.core.security import csrf_matches
from app.jobs.queue import JobQueue
from app.services.access import VaultAccess
from app.services.auth_service import AuthService, ClientInfo, Principal
from app.services.backup_service import BackupService
from app.services.health_service import HealthService
from app.services.prompt_service import PromptService
from app.services.search_service import SearchService
from app.services.settings_service import SettingsService
from app.services.vault.context import VaultRuntime
from app.services.vault.service import VaultService

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
CSRF_HEADER = "X-CSRF-Token"
DEVICE_HEADER = "X-Device-Id"


@dataclass(frozen=True)
class Services:
    """Long-lived service objects, built once per application in the lifespan."""

    runtime: VaultRuntime
    vault: VaultService
    auth: AuthService
    search: SearchService
    jobs: JobQueue
    backups: BackupService
    prompts: PromptService
    preferences: SettingsService

    @classmethod
    def build(cls, settings: Settings, database: Database) -> Services:
        runtime = VaultRuntime(settings, database)
        return cls(
            runtime=runtime,
            vault=VaultService(runtime),
            auth=AuthService(settings, database, runtime, RateLimiter()),
            search=SearchService(runtime),
            jobs=JobQueue(database),
            backups=BackupService(settings, runtime),
            prompts=PromptService(runtime),
            preferences=SettingsService(database),
        )


def get_settings_dep(request: Request) -> Settings:
    settings = getattr(request.app.state, "settings", None)
    if not isinstance(settings, Settings):
        raise ServiceUnavailableError("Application settings are not initialized.")
    return settings


def get_database(request: Request) -> Database:
    database = getattr(request.app.state, "database", None)
    if not isinstance(database, Database):
        raise ServiceUnavailableError("The database connection is not initialized.")
    return database


def get_services(request: Request) -> Services:
    services = getattr(request.app.state, "services", None)
    if not isinstance(services, Services):
        raise ServiceUnavailableError("Application services are not initialized.")
    return services


SettingsDep = Annotated[Settings, Depends(get_settings_dep)]
DatabaseDep = Annotated[Database, Depends(get_database)]
ServicesDep = Annotated[Services, Depends(get_services)]


async def get_session(database: DatabaseDep) -> AsyncIterator[AsyncSession]:
    async with database.sessionmaker() as session:
        yield session


SessionDep = Annotated[AsyncSession, Depends(get_session)]


def get_health_service(settings: SettingsDep, database: DatabaseDep) -> HealthService:
    return HealthService(settings, database)


HealthServiceDep = Annotated[HealthService, Depends(get_health_service)]


def get_auth_service(services: ServicesDep) -> AuthService:
    return services.auth


def get_vault_service(services: ServicesDep) -> VaultService:
    return services.vault


def get_search_service(services: ServicesDep) -> SearchService:
    return services.search


def get_prompt_service(services: ServicesDep) -> PromptService:
    return services.prompts


def get_settings_service(services: ServicesDep) -> SettingsService:
    return services.preferences


AuthServiceDep = Annotated[AuthService, Depends(get_auth_service)]
VaultServiceDep = Annotated[VaultService, Depends(get_vault_service)]
SearchServiceDep = Annotated[SearchService, Depends(get_search_service)]
PromptServiceDep = Annotated[PromptService, Depends(get_prompt_service)]
SettingsServiceDep = Annotated[SettingsService, Depends(get_settings_service)]


# --- client information ------------------------------------------------------------------


def device_id(request: Request) -> uuid.UUID | None:
    raw = request.headers.get(DEVICE_HEADER)
    if not raw:
        return None
    try:
        return uuid.UUID(raw)
    except ValueError:
        return None


def get_client(request: Request) -> ClientInfo:
    user_agent = request.headers.get("user-agent")
    return ClientInfo(
        ip_address=request.client.host if request.client else None,
        user_agent=user_agent[:500] if user_agent else None,
        device_id=device_id(request),
    )


ClientDep = Annotated[ClientInfo, Depends(get_client)]


# --- origin and CSRF ---------------------------------------------------------------------


def origin_allowed(request: Request, settings: Settings) -> bool:
    """A browser's `Origin` must be this server (same host) or a configured origin.

    Requests without `Origin` (same-origin GETs, non-browser clients) pass this check;
    cookie-authenticated unsafe requests still need the CSRF token.
    """
    raw = request.headers.get("origin")
    if raw is None:
        return True
    if raw == "null":
        return False
    origin = url_origin(raw)
    if origin in settings.trusted_origins:
        return True
    host = request.headers.get("host")
    return host is not None and urlsplit(raw).netloc.lower() == host.lower()


def require_trusted_origin(request: Request, settings: SettingsDep) -> None:
    if request.method not in SAFE_METHODS and not origin_allowed(request, settings):
        raise CsrfFailedError("The request comes from an origin this server does not trust.")


TrustedOrigin = Depends(require_trusted_origin)


def clear_cookie_header(settings: Settings) -> str:
    parts = [f"{settings.session_cookie_name}=", "Max-Age=0", "Path=/", "HttpOnly"]
    parts.append("SameSite=Lax")
    if settings.cookie_secure:
        parts.append("Secure")
    return "; ".join(parts)


# --- principals --------------------------------------------------------------------------


async def get_optional_principal(
    request: Request, settings: SettingsDep, auth: AuthServiceDep
) -> Principal | None:
    authorization = request.headers.get("authorization")
    if authorization:
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() != "bearer" or not token.strip():
            raise NotAuthenticatedError("Use `Authorization: Bearer pat_…`.")
        return await auth.authenticate_token(token.strip())
    cookie = request.cookies.get(settings.session_cookie_name)
    if not cookie:
        return None
    try:
        principal = await auth.authenticate_session(cookie)
    except SessionExpiredError as exc:
        # Drop the dead cookie so the browser stops sending it.
        exc.headers["Set-Cookie"] = clear_cookie_header(settings)
        raise
    if request.method not in SAFE_METHODS:
        if not origin_allowed(request, settings):
            raise CsrfFailedError("The request comes from an origin this server does not trust.")
        secret = settings.promptos_secret_key.get_secret_value()
        if principal.csrf_secret is None or not csrf_matches(
            secret, principal.csrf_secret, request.headers.get(CSRF_HEADER)
        ):
            raise CsrfFailedError("Send the token from GET /auth/csrf in X-CSRF-Token.")
    return principal


OptionalPrincipalDep = Annotated[Principal | None, Depends(get_optional_principal)]


async def get_principal(principal: OptionalPrincipalDep) -> Principal:
    if principal is None:
        raise NotAuthenticatedError("Sign in to continue.")
    return principal


PrincipalDep = Annotated[Principal, Depends(get_principal)]


def _require_scope(principal: Principal, scope: str) -> None:
    if not principal.has_scope(scope):
        raise InsufficientScopeError(f"This access token needs the {scope} scope.")


async def _vault_access(
    request: Request, principal: Principal, auth: AuthService, scope: str
) -> VaultAccess:
    _require_scope(principal, scope)
    return await auth.vault_access(principal, device_id=device_id(request))


async def get_read_access(
    request: Request, principal: PrincipalDep, auth: AuthServiceDep
) -> VaultAccess:
    return await _vault_access(request, principal, auth, "vault:read")


async def get_write_access(
    request: Request, principal: PrincipalDep, auth: AuthServiceDep
) -> VaultAccess:
    access = await _vault_access(request, principal, auth, "vault:write")
    access.require_write()
    return access


async def get_owner_access(
    request: Request, principal: PrincipalDep, auth: AuthServiceDep
) -> VaultAccess:
    access = await _vault_access(request, principal, auth, "vault:write")
    if not access.is_owner:
        raise ForbiddenError("Only the vault owner can do this.")
    return access


ReadAccess = Annotated[VaultAccess, Depends(get_read_access)]
WriteAccess = Annotated[VaultAccess, Depends(get_write_access)]
OwnerAccess = Annotated[VaultAccess, Depends(get_owner_access)]

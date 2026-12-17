"""Accounts, sessions and personal access tokens (ARCHITECTURE.md §14, API_DESIGN.md §10).

- Passwords: Argon2id, at least 12 characters, verified off the event loop.
- Sessions: 256-bit opaque tokens in an HttpOnly cookie; only their sha256 is stored.
  Idle expiry slides with use, absolute expiry does not. Revocation is immediate.
- CSRF: a per-session secret; the token is an HMAC of it with the server key.
- Personal access tokens: `pat_…`, shown once, stored as sha256, limited by scopes.
- Login and setup are rate limited per IP and per account.
"""

from __future__ import annotations

import asyncio
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import DEFAULT_VAULT_KEY, Settings
from app.core.db import Database
from app.core.exceptions import (
    ForbiddenError,
    InvalidCredentialsError,
    NotAuthenticatedError,
    NotFoundError,
    RateLimitedError,
    SessionExpiredError,
    SetupAlreadyDoneError,
    SetupRequiredError,
    ValidationAppError,
)
from app.core.ids import uuid7
from app.core.rate_limit import RateLimiter, RateLimitResult
from app.core.security import (
    PAT_DISPLAY_CHARS,
    PAT_PREFIX,
    PasswordPolicy,
    csrf_token,
    new_csrf_secret,
    new_personal_access_token,
    new_session_token,
    password_problem,
    token_digest,
)
from app.models import ApiToken, User, UserSession, UserSettings, Vault, VaultMember
from app.repositories.identity_repository import IdentityRepository
from app.schemas.auth import (
    LoginResponse,
    MeResponse,
    SessionInfo,
    TokenCreated,
    TokenInfo,
    UserInfo,
    VaultMembership,
)
from app.services.access import SCOPES, Actor, Origin, VaultAccess
from app.services.starter_content import initialize_vault
from app.services.vault.context import VaultRuntime, utc_now

log = structlog.get_logger(__name__)

TOUCH_INTERVAL = timedelta(minutes=1)
LOGIN_WINDOW_S = 60.0
ACCOUNT_WINDOW_S = 3600.0


@dataclass(frozen=True)
class Principal:
    user_id: uuid.UUID
    email: str
    is_admin: bool
    session_id: uuid.UUID | None = None
    token_id: uuid.UUID | None = None
    scopes: frozenset[str] = frozenset(SCOPES)
    csrf_secret: bytes | None = None

    @property
    def via_session(self) -> bool:
        return self.session_id is not None

    def has_scope(self, scope: str) -> bool:
        if scope in self.scopes:
            return True
        return scope == "vault:read" and "vault:write" in self.scopes


@dataclass(frozen=True)
class ClientInfo:
    ip_address: str | None
    user_agent: str | None
    device_id: uuid.UUID | None


@dataclass(frozen=True)
class NewSession:
    token: str
    expires_at: datetime
    response: LoginResponse


def user_info(user: User) -> UserInfo:
    return UserInfo(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        is_admin=user.is_admin,
        timezone=user.timezone,
        created_at=user.created_at,
        last_login_at=user.last_login_at,
    )


def token_info(token: ApiToken) -> TokenInfo:
    return TokenInfo(
        id=token.id,
        name=token.name,
        token_prefix=token.token_prefix,
        scopes=list(token.scopes),  # type: ignore[arg-type]
        created_at=token.created_at,
        last_used_at=token.last_used_at,
        expires_at=token.expires_at,
    )


def default_vault_settings(settings: Settings) -> dict[str, object]:
    return {
        "attachment_folder": "Attachments",
        "trash_retention_days": settings.trash_retention_days,
        "update_links": True,
        "ai_excluded_paths": [],
    }


class AuthService:
    def __init__(
        self,
        settings: Settings,
        database: Database,
        runtime: VaultRuntime,
        rate_limiter: RateLimiter,
    ) -> None:
        self._settings = settings
        self._database = database
        self._runtime = runtime
        self._limiter = rate_limiter
        self._passwords = PasswordPolicy(
            time_cost=settings.argon2_time_cost,
            memory_kib=settings.argon2_memory_kib,
            parallelism=settings.argon2_parallelism,
        )
        self._secret_key = settings.promptos_secret_key.get_secret_value()

    # --- helpers ----------------------------------------------------------------------------

    def csrf_token_for(self, csrf_secret: bytes) -> str:
        return csrf_token(self._secret_key, csrf_secret)

    def _limit(self, key: str, limit: int, window_s: float) -> RateLimitResult:
        result = self._limiter.hit(key, limit, window_s)
        if not result.allowed:
            raise RateLimitedError(
                "Too many attempts. Wait a moment and try again.", headers=result.headers
            )
        return result

    def _limit_ip(self, action: str, client: ClientInfo) -> None:
        self._limit(
            f"{action}:ip:{client.ip_address or 'unknown'}",
            self._settings.login_rate_per_minute,
            LOGIN_WINDOW_S,
        )

    async def _hash(self, password: str) -> str:
        return await asyncio.to_thread(self._passwords.hash, password)

    async def _verify(self, password_hash: str, password: str) -> bool:
        return await asyncio.to_thread(self._passwords.verify, password_hash, password)

    def _check_new_password(self, password: str) -> None:
        problem = password_problem(password)
        if problem:
            raise ValidationAppError(problem)

    def _expiry(self, created_at: datetime, now: datetime) -> datetime:
        idle = now + timedelta(days=self._settings.session_idle_days)
        absolute = created_at + timedelta(days=self._settings.session_absolute_days)
        return min(idle, absolute)

    async def _membership(
        self, repo: IdentityRepository, user_id: uuid.UUID
    ) -> tuple[VaultMember, Vault] | None:
        memberships = await repo.memberships(user_id)
        return memberships[0] if memberships else None

    async def _open_session(
        self, session: AsyncSession, user: User, client: ClientInfo, device_name: str | None
    ) -> NewSession:
        repo = IdentityRepository(session)
        now = utc_now()
        token = new_session_token()
        csrf_secret = new_csrf_secret()
        row = UserSession(
            id=uuid7(),
            user_id=user.id,
            token_hash=token_digest(token),
            csrf_secret=csrf_secret,
            device_id=client.device_id,
            device_name=(device_name or "").strip() or None,
            user_agent=(client.user_agent or "")[:500] or None,
            ip_address=client.ip_address,
            created_at=now,
            last_seen_at=now,
            expires_at=self._expiry(now, now),
        )
        repo.add(row)
        user.last_login_at = now
        await repo.flush()
        membership = await self._membership(repo, user.id)
        return NewSession(
            token=token,
            expires_at=row.expires_at,
            response=LoginResponse(
                user=user_info(user),
                vault=VaultMembership(
                    id=membership[1].id,
                    name=membership[1].name,
                    role=membership[0].role,  # type: ignore[arg-type]
                )
                if membership
                else None,
                csrf_token=self.csrf_token_for(csrf_secret),
            ),
        )

    # --- setup and status -------------------------------------------------------------------

    async def setup_required(self) -> bool:
        async with self._database.sessionmaker() as session:
            return await IdentityRepository(session).count_users() == 0

    async def setup(
        self,
        *,
        email: str,
        display_name: str,
        password: str,
        vault_name: str,
        timezone: str,
        starter_content: bool,
        device_name: str | None,
        client: ClientInfo,
    ) -> NewSession:
        self._limit_ip("setup", client)
        self._check_new_password(password)
        password_hash = await self._hash(password)
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            await repo.lock_users_table()
            if await repo.count_users() > 0:
                raise SetupAlreadyDoneError("PromptOS is already set up. Sign in instead.")
            user = User(
                id=uuid7(),
                email=email.strip(),
                display_name=display_name.strip(),
                password_hash=password_hash,
                is_admin=True,
                timezone=timezone.strip() or "UTC",
            )
            repo.add(user)
            vault = await repo.get_vault_by_root_key(DEFAULT_VAULT_KEY)
            if vault is None:
                vault = Vault(
                    id=uuid7(),
                    name=vault_name.strip(),
                    root_key=DEFAULT_VAULT_KEY,
                    settings=default_vault_settings(self._settings),
                )
                repo.add(vault)
            await repo.flush()
            repo.add(VaultMember(vault_id=vault.id, user_id=user.id, role="owner"))
            repo.add(UserSettings(user_id=user.id, settings={"theme": "system"}))
            await repo.flush()
            repo.audit("auth.setup", user_id=user.id, ip_address=client.ip_address)
            vault_id = vault.id
            user_id = user.id
        access = VaultAccess(vault_id, "owner", Actor(user_id=user_id, origin="system"))
        try:
            await initialize_vault(self._runtime, access, starter_content=starter_content)
        except Exception as exc:
            # The account exists; the worker's reconciliation indexes the vault later.
            log.error("setup.vault_initialization_failed", error=type(exc).__name__, exc_info=exc)
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            created = await repo.get_user(user_id)
            if created is None:  # pragma: no cover - committed above
                raise NotFoundError("The account was not created")
            log.info("auth.setup_completed", user_id=str(user_id))
            return await self._open_session(session, created, client, device_name)

    # --- login and logout -------------------------------------------------------------------

    async def login(
        self, *, email: str, password: str, device_name: str | None, client: ClientInfo
    ) -> NewSession:
        self._limit_ip("login", client)
        account_key = f"login:account:{email.strip().casefold()}"
        self._limit(account_key, self._settings.login_rate_per_hour_per_account, ACCOUNT_WINDOW_S)
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            if await repo.count_users() == 0:
                raise SetupRequiredError("Create the owner account first.")
            user = await repo.get_user_by_email(email.strip())
            if user is None:
                await asyncio.to_thread(self._passwords.burn, password)
                valid = False
            else:
                valid = await self._verify(user.password_hash, password) and user.is_active
            if not valid or user is None:
                # Committed before the error is raised, so failed attempts stay audited.
                repo.audit(
                    "auth.login_failed",
                    user_id=user.id if user else None,
                    ip_address=client.ip_address,
                )
                opened = None
            else:
                self._limiter.reset(account_key)
                if self._passwords.needs_rehash(user.password_hash):
                    user.password_hash = await self._hash(password)
                repo.audit("auth.login", user_id=user.id, ip_address=client.ip_address)
                opened = await self._open_session(session, user, client, device_name)
        if opened is None:
            raise InvalidCredentialsError("The email or password is incorrect.")
        return opened

    async def logout(self, principal: Principal) -> None:
        if principal.session_id is None:
            return
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            await repo.revoke_session(principal.session_id, utc_now())
            repo.audit("auth.logout", user_id=principal.user_id)

    # --- authentication ---------------------------------------------------------------------

    async def authenticate_session(self, token: str) -> Principal:
        now = utc_now()
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            found = await repo.get_session_by_hash(token_digest(token))
            if found is None:
                raise SessionExpiredError("Your session has ended. Sign in again.")
            row, user = found
            if row.revoked_at is not None or row.expires_at <= now or not user.is_active:
                raise SessionExpiredError("Your session has ended. Sign in again.")
            if now - row.last_seen_at >= TOUCH_INTERVAL:
                await repo.touch_session(row.id, now, self._expiry(row.created_at, now))
            return Principal(
                user_id=user.id,
                email=user.email,
                is_admin=user.is_admin,
                session_id=row.id,
                csrf_secret=row.csrf_secret,
            )

    async def authenticate_token(self, token: str) -> Principal:
        if not token.startswith(PAT_PREFIX):
            raise NotAuthenticatedError("The access token is not valid.")
        now = utc_now()
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            found = await repo.get_token_by_hash(token_digest(token))
            if found is None:
                raise NotAuthenticatedError("The access token is not valid.")
            row, user = found
            expired = row.expires_at is not None and row.expires_at <= now
            if row.revoked_at is not None or expired or not user.is_active:
                raise NotAuthenticatedError("The access token is not valid.")
            if row.last_used_at is None or now - row.last_used_at >= TOUCH_INTERVAL:
                await repo.touch_token(row.id, now)
            return Principal(
                user_id=user.id,
                email=user.email,
                is_admin=user.is_admin,
                token_id=row.id,
                scopes=frozenset(row.scopes),
            )

    async def vault_access(
        self,
        principal: Principal,
        *,
        device_id: uuid.UUID | None,
        origin: Origin = "web",
    ) -> VaultAccess:
        async with self._database.sessionmaker() as session:
            membership = await self._membership(IdentityRepository(session), principal.user_id)
        if membership is None:
            raise NotFoundError("You are not a member of any vault")
        member, vault = membership
        return VaultAccess(
            vault.id,
            member.role,  # type: ignore[arg-type]
            Actor(user_id=principal.user_id, origin=origin, device_id=device_id),
        )

    # --- account ----------------------------------------------------------------------------

    async def me(self, principal: Principal) -> MeResponse:
        async with self._database.sessionmaker() as session:
            repo = IdentityRepository(session)
            user = await repo.get_user(principal.user_id)
            if user is None:
                raise NotAuthenticatedError("The account no longer exists.")
            membership = await self._membership(repo, user.id)
            preferences = await repo.get_user_settings(user.id)
            return MeResponse(
                user=user_info(user),
                vault=VaultMembership(
                    id=membership[1].id,
                    name=membership[1].name,
                    role=membership[0].role,  # type: ignore[arg-type]
                )
                if membership
                else None,
                auth="session" if principal.via_session else "token",
                scopes=sorted(principal.scopes),  # type: ignore[arg-type]
                preferences=dict(preferences.settings) if preferences else {},
            )

    async def change_password(
        self, principal: Principal, *, current: str, new: str, client: ClientInfo
    ) -> None:
        self._require_session(principal)
        self._limit(
            f"password:account:{principal.user_id}",
            self._settings.login_rate_per_minute,
            LOGIN_WINDOW_S,
        )
        self._check_new_password(new)
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            user = await repo.get_user(principal.user_id)
            if user is None or not await self._verify(user.password_hash, current):
                raise InvalidCredentialsError("The current password is incorrect.")
            user.password_hash = await self._hash(new)
            user.updated_at = utc_now()
            revoked = await repo.revoke_other_sessions(user.id, principal.session_id, utc_now())
            repo.audit(
                "auth.password_change",
                user_id=user.id,
                ip_address=client.ip_address,
                details={"revoked_sessions": revoked},
            )

    # --- sessions ---------------------------------------------------------------------------

    def _require_session(self, principal: Principal) -> None:
        if not principal.via_session:
            raise ForbiddenError("Sign in with a browser session to manage sessions and tokens.")

    async def list_sessions(self, principal: Principal) -> list[SessionInfo]:
        self._require_session(principal)
        async with self._database.sessionmaker() as session:
            rows = await IdentityRepository(session).list_active_sessions(
                principal.user_id, utc_now()
            )
        return [
            SessionInfo(
                id=row.id,
                device_id=row.device_id,
                device_name=row.device_name,
                user_agent=row.user_agent,
                ip_address=str(row.ip_address) if row.ip_address else None,
                created_at=row.created_at,
                last_seen_at=row.last_seen_at,
                expires_at=row.expires_at,
                current=row.id == principal.session_id,
            )
            for row in rows
        ]

    async def revoke_session(self, principal: Principal, session_id: uuid.UUID) -> bool:
        """Returns True when the revoked session is the caller's own."""
        self._require_session(principal)
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            row = await repo.get_session(session_id, principal.user_id)
            if row is None:
                raise NotFoundError("The session does not exist")
            await repo.revoke_session(row.id, utc_now())
            repo.audit("session.revoke", user_id=principal.user_id, target=str(row.id))
        return session_id == principal.session_id

    async def revoke_other_sessions(self, principal: Principal) -> int:
        self._require_session(principal)
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            count = await repo.revoke_other_sessions(
                principal.user_id, principal.session_id, utc_now()
            )
            repo.audit("session.revoke_others", user_id=principal.user_id, details={"count": count})
        return count

    # --- personal access tokens -------------------------------------------------------------

    async def list_tokens(self, principal: Principal) -> list[TokenInfo]:
        self._require_session(principal)
        async with self._database.sessionmaker() as session:
            rows = await IdentityRepository(session).list_tokens(principal.user_id)
        return [token_info(row) for row in rows]

    async def create_token(
        self, principal: Principal, *, name: str, scopes: list[str], expires_in_days: int | None
    ) -> TokenCreated:
        self._require_session(principal)
        unknown = set(scopes) - set(SCOPES)
        if unknown:
            raise ValidationAppError(f"Unknown scopes: {', '.join(sorted(unknown))}")
        token = new_personal_access_token()
        now = utc_now()
        row = ApiToken(
            id=uuid7(),
            user_id=principal.user_id,
            name=name.strip(),
            token_prefix=token[:PAT_DISPLAY_CHARS],
            token_hash=token_digest(token),
            scopes=sorted(set(scopes)),
            created_at=now,
            expires_at=now + timedelta(days=expires_in_days) if expires_in_days else None,
        )
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            repo.add(row)
            await repo.flush()
            repo.audit(
                "token.create",
                user_id=principal.user_id,
                target=str(row.id),
                details={"scopes": row.scopes},
            )
        return TokenCreated(**token_info(row).model_dump(), token=token)

    async def revoke_token(self, principal: Principal, token_id: uuid.UUID) -> None:
        self._require_session(principal)
        async with self._database.sessionmaker() as session, session.begin():
            repo = IdentityRepository(session)
            row = await repo.get_token(token_id, principal.user_id)
            if row is None or row.revoked_at is not None:
                raise NotFoundError("The token does not exist")
            row.revoked_at = utc_now()
            repo.audit("token.revoke", user_id=principal.user_id, target=str(row.id))

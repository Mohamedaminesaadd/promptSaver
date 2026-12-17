"""Users, sessions, access tokens, vaults, memberships, settings and the audit log.
SQL only: no business rules (those live in `services/auth_service.py`)."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    ApiToken,
    AuditLog,
    User,
    UserSession,
    UserSettings,
    Vault,
    VaultMember,
)


class IdentityRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # --- users ----------------------------------------------------------------------------

    async def count_users(self) -> int:
        result = await self._session.execute(select(func.count()).select_from(User))
        return int(result.scalar_one())

    async def get_user(self, user_id: uuid.UUID) -> User | None:
        return await self._session.get(User, user_id)

    async def get_user_by_email(self, email: str) -> User | None:
        result = await self._session.execute(select(User).where(User.email == email))
        return result.scalar_one_or_none()

    def add(self, row: Any) -> None:
        self._session.add(row)

    async def flush(self) -> None:
        await self._session.flush()

    async def lock_users_table(self) -> None:
        """Serializes first-run setup: two concurrent setups cannot both create an owner."""
        await self._session.execute(
            select(func.pg_advisory_xact_lock(func.hashtext("promptos.setup")))
        )

    # --- sessions -------------------------------------------------------------------------

    async def get_session_by_hash(self, token_hash: bytes) -> tuple[UserSession, User] | None:
        result = await self._session.execute(
            select(UserSession, User)
            .join(User, User.id == UserSession.user_id)
            .where(UserSession.token_hash == token_hash)
        )
        row = result.first()
        return (row[0], row[1]) if row else None

    async def get_session(self, session_id: uuid.UUID, user_id: uuid.UUID) -> UserSession | None:
        result = await self._session.execute(
            select(UserSession).where(UserSession.id == session_id, UserSession.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def list_active_sessions(
        self, user_id: uuid.UUID, now: datetime
    ) -> Sequence[UserSession]:
        result = await self._session.execute(
            select(UserSession)
            .where(
                UserSession.user_id == user_id,
                UserSession.revoked_at.is_(None),
                UserSession.expires_at > now,
            )
            .order_by(UserSession.last_seen_at.desc())
        )
        return result.scalars().all()

    async def touch_session(
        self, session_id: uuid.UUID, now: datetime, expires_at: datetime
    ) -> None:
        await self._session.execute(
            update(UserSession)
            .where(UserSession.id == session_id)
            .values(last_seen_at=now, expires_at=expires_at)
        )

    async def revoke_session(self, session_id: uuid.UUID, now: datetime) -> None:
        await self._session.execute(
            update(UserSession)
            .where(UserSession.id == session_id, UserSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )

    async def revoke_other_sessions(
        self, user_id: uuid.UUID, keep: uuid.UUID | None, now: datetime
    ) -> int:
        statement = (
            update(UserSession)
            .where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        if keep is not None:
            statement = statement.where(UserSession.id != keep)
        result = await self._session.execute(statement)
        return int(getattr(result, "rowcount", 0) or 0)

    # --- personal access tokens -----------------------------------------------------------

    async def get_token_by_hash(self, token_hash: bytes) -> tuple[ApiToken, User] | None:
        result = await self._session.execute(
            select(ApiToken, User)
            .join(User, User.id == ApiToken.user_id)
            .where(ApiToken.token_hash == token_hash)
        )
        row = result.first()
        return (row[0], row[1]) if row else None

    async def list_tokens(self, user_id: uuid.UUID) -> Sequence[ApiToken]:
        result = await self._session.execute(
            select(ApiToken)
            .where(ApiToken.user_id == user_id, ApiToken.revoked_at.is_(None))
            .order_by(ApiToken.created_at.desc())
        )
        return result.scalars().all()

    async def get_token(self, token_id: uuid.UUID, user_id: uuid.UUID) -> ApiToken | None:
        result = await self._session.execute(
            select(ApiToken).where(ApiToken.id == token_id, ApiToken.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def touch_token(self, token_id: uuid.UUID, now: datetime) -> None:
        await self._session.execute(
            update(ApiToken).where(ApiToken.id == token_id).values(last_used_at=now)
        )

    # --- vaults and memberships -----------------------------------------------------------

    async def get_vault(self, vault_id: uuid.UUID) -> Vault | None:
        return await self._session.get(Vault, vault_id)

    async def get_vault_by_root_key(self, root_key: str) -> Vault | None:
        result = await self._session.execute(select(Vault).where(Vault.root_key == root_key))
        return result.scalar_one_or_none()

    async def list_vaults(self) -> Sequence[Vault]:
        result = await self._session.execute(select(Vault).order_by(Vault.created_at))
        return result.scalars().all()

    async def memberships(self, user_id: uuid.UUID) -> Sequence[tuple[VaultMember, Vault]]:
        result = await self._session.execute(
            select(VaultMember, Vault)
            .join(Vault, Vault.id == VaultMember.vault_id)
            .where(VaultMember.user_id == user_id)
            .order_by(Vault.created_at)
        )
        return [(row[0], row[1]) for row in result.all()]

    async def membership(self, user_id: uuid.UUID, vault_id: uuid.UUID) -> VaultMember | None:
        return await self._session.get(VaultMember, (vault_id, user_id))

    async def get_user_settings(self, user_id: uuid.UUID) -> UserSettings | None:
        return await self._session.get(UserSettings, user_id)

    async def lock_user_settings(self, user_id: uuid.UUID) -> UserSettings | None:
        return await self._session.get(UserSettings, user_id, with_for_update=True)

    # --- audit ----------------------------------------------------------------------------

    def audit(
        self,
        action: str,
        *,
        user_id: uuid.UUID | None,
        target: str | None = None,
        ip_address: str | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        """Record a security-relevant action. `details` never holds secrets or note content."""
        self._session.add(
            AuditLog(
                user_id=user_id,
                action=action,
                target=target,
                ip_address=ip_address,
                details=details or {},
            )
        )

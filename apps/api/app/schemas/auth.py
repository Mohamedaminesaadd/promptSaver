"""Authentication, sessions and personal access tokens (API_DESIGN.md §5.1-§5.2)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

Scope = Literal["vault:read", "vault:write", "ai", "automation"]
Role = Literal["owner", "editor", "viewer"]


class AuthStatus(BaseModel):
    setup_required: bool
    authenticated: bool


class SetupRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320, pattern=r"^[^@\s]+@[^@\s]+$")
    display_name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=1024)
    vault_name: str = Field(default="My Vault", min_length=1, max_length=100)
    timezone: str = Field(default="UTC", max_length=64)
    starter_content: bool = Field(
        default=True, description="Create the starter folders and templates in an empty vault"
    )
    device_name: str | None = Field(default=None, max_length=100)


class LoginRequest(BaseModel):
    email: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=1024)
    device_name: str | None = Field(default=None, max_length=100)


class UserInfo(BaseModel):
    id: uuid.UUID
    email: str
    display_name: str
    is_admin: bool
    timezone: str
    created_at: datetime
    last_login_at: datetime | None


class VaultMembership(BaseModel):
    id: uuid.UUID
    name: str
    role: Role


class LoginResponse(BaseModel):
    user: UserInfo
    vault: VaultMembership | None
    csrf_token: str = Field(description="Send it in X-CSRF-Token on unsafe requests")


class MeResponse(BaseModel):
    user: UserInfo
    vault: VaultMembership | None
    auth: Literal["session", "token"]
    scopes: list[Scope]
    preferences: dict[str, Any]


class CsrfResponse(BaseModel):
    csrf_token: str


class SessionInfo(BaseModel):
    id: uuid.UUID
    device_id: uuid.UUID | None
    device_name: str | None
    user_agent: str | None
    ip_address: str | None
    created_at: datetime
    last_seen_at: datetime
    expires_at: datetime
    current: bool


class SessionList(BaseModel):
    items: list[SessionInfo]


class RevokedSessions(BaseModel):
    revoked: int


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=1, max_length=1024)


class TokenCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    scopes: list[Scope] = Field(min_length=1)
    expires_in_days: int | None = Field(default=None, ge=1, le=3650)


class TokenInfo(BaseModel):
    id: uuid.UUID
    name: str
    token_prefix: str = Field(description="First characters, for recognizing the token")
    scopes: list[Scope]
    created_at: datetime
    last_used_at: datetime | None
    expires_at: datetime | None


class TokenCreated(TokenInfo):
    token: str = Field(description="The token itself. It is shown only once.")


class TokenList(BaseModel):
    items: list[TokenInfo]

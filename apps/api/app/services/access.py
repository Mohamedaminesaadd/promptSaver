"""Who is acting, on which vault, with which role and origin (ARCHITECTURE.md §14).

Routers build these from the authenticated principal; services check them. Every vault
operation receives a `VaultAccess`, so authorization never depends on the route.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, replace
from typing import Literal

from app.core.exceptions import ReadOnlyRoleError

Role = Literal["owner", "editor", "viewer"]
Origin = Literal["web", "sync", "external", "workflow", "agent", "import", "restore", "system"]
Scope = Literal["vault:read", "vault:write", "ai", "automation"]

ROLES: tuple[Role, ...] = ("owner", "editor", "viewer")
SCOPES: tuple[Scope, ...] = ("vault:read", "vault:write", "ai", "automation")


@dataclass(frozen=True)
class Actor:
    user_id: uuid.UUID | None
    origin: Origin
    device_id: uuid.UUID | None = None
    origin_ref: str | None = None

    def with_origin(self, origin: Origin, origin_ref: str | None = None) -> Actor:
        return replace(self, origin=origin, origin_ref=origin_ref)


SYSTEM_ACTOR = Actor(user_id=None, origin="system")
EXTERNAL_ACTOR = Actor(user_id=None, origin="external")


@dataclass(frozen=True)
class VaultAccess:
    vault_id: uuid.UUID
    role: Role
    actor: Actor

    @property
    def can_write(self) -> bool:
        return self.role in ("owner", "editor")

    @property
    def is_owner(self) -> bool:
        return self.role == "owner"

    def require_write(self) -> None:
        if not self.can_write:
            raise ReadOnlyRoleError("Viewers cannot change this vault")

    def require_owner(self) -> None:
        if not self.is_owner:
            raise ReadOnlyRoleError("Only the vault owner can do this")

    def as_origin(self, origin: Origin, origin_ref: str | None = None) -> VaultAccess:
        return replace(self, actor=self.actor.with_origin(origin, origin_ref))

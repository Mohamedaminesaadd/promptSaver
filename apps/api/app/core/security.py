"""Password hashing, opaque tokens and CSRF tokens (ARCHITECTURE.md §14).

- Passwords: Argon2id via argon2-cffi; hashes are rehashed when the cost changes.
- Session cookies and personal access tokens are random 256-bit values. Only their
  sha256 is stored, so a database leak does not reveal usable credentials.
- CSRF tokens are HMAC-SHA256(PROMPTOS_SECRET_KEY, per-session secret): the database
  alone is not enough to forge one.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from dataclasses import dataclass
from functools import cached_property

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

PAT_PREFIX = "pat_"
PAT_DISPLAY_CHARS = 12
MIN_PASSWORD_LENGTH = 12
MAX_PASSWORD_LENGTH = 1024


@dataclass(frozen=True)
class PasswordPolicy:
    time_cost: int
    memory_kib: int
    parallelism: int

    @cached_property
    def hasher(self) -> PasswordHasher:
        return PasswordHasher(
            time_cost=self.time_cost,
            memory_cost=self.memory_kib,
            parallelism=self.parallelism,
            type=Type.ID,
        )

    @cached_property
    def _dummy_hash(self) -> str:
        return self.hasher.hash(secrets.token_urlsafe(16))

    def hash(self, password: str) -> str:
        return self.hasher.hash(password)

    def verify(self, password_hash: str, password: str) -> bool:
        try:
            return self.hasher.verify(password_hash, password)
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return False

    def needs_rehash(self, password_hash: str) -> bool:
        try:
            return self.hasher.check_needs_rehash(password_hash)
        except InvalidHashError:
            return True

    def burn(self, password: str) -> None:
        """Spend the same time as a real verification (unknown accounts)."""
        self.verify(self._dummy_hash, password)


def password_problem(password: str) -> str | None:
    """Why a new password is unacceptable, or None."""
    if len(password) < MIN_PASSWORD_LENGTH:
        return f"Passwords need at least {MIN_PASSWORD_LENGTH} characters."
    if len(password) > MAX_PASSWORD_LENGTH:
        return f"Passwords may have at most {MAX_PASSWORD_LENGTH} characters."
    if not password.strip():
        return "Passwords may not be blank."
    return None


def new_session_token() -> str:
    return secrets.token_urlsafe(32)


def new_personal_access_token() -> str:
    return f"{PAT_PREFIX}{secrets.token_urlsafe(32)}"


def token_digest(token: str) -> bytes:
    return hashlib.sha256(token.encode("utf-8")).digest()


def new_csrf_secret() -> bytes:
    return secrets.token_bytes(32)


def csrf_token(secret_key: str, csrf_secret: bytes) -> str:
    mac = hmac.new(secret_key.encode("utf-8"), b"promptos-csrf:" + csrf_secret, hashlib.sha256)
    return base64.urlsafe_b64encode(mac.digest()).rstrip(b"=").decode("ascii")


def csrf_matches(secret_key: str, csrf_secret: bytes, provided: str | None) -> bool:
    if not provided:
        return False
    return hmac.compare_digest(csrf_token(secret_key, csrf_secret), provided)

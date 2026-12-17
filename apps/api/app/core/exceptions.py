"""Domain exceptions. Raised by services and subsystems, rendered as RFC 9457 Problem
Details by `app.api.errors`. Subclass `AppError` for every new error code.

`extra` adds documented extension members to the problem body (for example the current
note on a 409 `revision_conflict`); `headers` adds response headers (`Retry-After`).
Neither may carry secrets, stack traces or submitted values.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any, ClassVar


class AppError(Exception):
    status_code: ClassVar[int] = 500
    code: ClassVar[str] = "internal_error"
    title: ClassVar[str] = "Internal Server Error"

    def __init__(
        self,
        detail: str | None = None,
        *,
        extra: Mapping[str, Any] | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        super().__init__(detail or self.title)
        self.detail = detail
        self.extra: dict[str, Any] = dict(extra or {})
        self.headers: dict[str, str] = dict(headers or {})


class ServiceUnavailableError(AppError):
    status_code = 503
    code = "service_unavailable"
    title = "Service Unavailable"


# --- 400 / 401 / 403 -----------------------------------------------------------------------


class BadRequestError(AppError):
    status_code = 400
    code = "bad_request"
    title = "Bad Request"


class NotAuthenticatedError(AppError):
    status_code = 401
    code = "not_authenticated"
    title = "Authentication required"


class SessionExpiredError(AppError):
    status_code = 401
    code = "session_expired"
    title = "Your session has expired"


class InvalidCredentialsError(AppError):
    status_code = 401
    code = "invalid_credentials"
    title = "Invalid email or password"


class ForbiddenError(AppError):
    status_code = 403
    code = "forbidden"
    title = "Forbidden"


class CsrfFailedError(AppError):
    status_code = 403
    code = "csrf_failed"
    title = "CSRF check failed"


class InsufficientScopeError(AppError):
    status_code = 403
    code = "insufficient_scope"
    title = "The access token lacks the required scope"


class ReadOnlyRoleError(AppError):
    status_code = 403
    code = "read_only_role"
    title = "Your role in this vault is read-only"


# --- 404 / 409 / 413 / 415 / 422 / 428 / 429 ------------------------------------------------


class NotFoundError(AppError):
    status_code = 404
    code = "not_found"
    title = "Not Found"


class ConflictError(AppError):
    status_code = 409
    code = "conflict"
    title = "Conflict"


class PathExistsError(ConflictError):
    code = "path_exists"
    title = "Path already exists"


class FolderNotEmptyError(ConflictError):
    code = "folder_not_empty"
    title = "Folder is not empty"


class RevisionConflictError(ConflictError):
    code = "revision_conflict"
    title = "The note changed since you loaded it"


class SetupAlreadyDoneError(ConflictError):
    code = "setup_already_done"
    title = "PromptOS is already set up"


class SetupRequiredError(ConflictError):
    code = "setup_required"
    title = "PromptOS has not been set up yet"


class PayloadTooLargeError(AppError):
    status_code = 413
    code = "payload_too_large"
    title = "Payload Too Large"


class FileTypeNotAllowedError(AppError):
    status_code = 415
    code = "file_type_not_allowed"
    title = "File type not allowed"


class ValidationAppError(AppError):
    status_code = 422
    code = "validation_error"
    title = "Validation Error"


class InvalidPathError(ValidationAppError):
    code = "invalid_path"
    title = "Invalid path"


class InvalidFrontmatterError(ValidationAppError):
    code = "invalid_frontmatter"
    title = "Invalid frontmatter"


class ConfirmationRequiredError(AppError):
    status_code = 428
    code = "confirmation_required"
    title = "Confirmation required"


class RateLimitedError(AppError):
    status_code = 429
    code = "rate_limited"
    title = "Too many requests"

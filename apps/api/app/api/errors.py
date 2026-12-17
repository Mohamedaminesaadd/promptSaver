"""RFC 9457 Problem Details rendering for every error the API returns.

Internal details (stack traces, driver messages, input values) are never included in
responses; unexpected errors are logged with the request id instead.
"""

from __future__ import annotations

from http import HTTPStatus
from typing import Any

import structlog
from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.exceptions import AppError
from app.schemas.problem import FieldError, ProblemDetails

log = structlog.get_logger(__name__)

PROBLEM_MEDIA_TYPE = "application/problem+json"
PROBLEM_TYPE_PREFIX = "urn:promptos:problem:"

_HTTP_STATUS_CODES: dict[int, str] = {
    400: "bad_request",
    401: "not_authenticated",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    406: "not_acceptable",
    409: "conflict",
    413: "payload_too_large",
    415: "unsupported_media_type",
    422: "validation_error",
    429: "rate_limited",
    500: "internal_error",
    502: "bad_gateway",
    503: "service_unavailable",
    504: "gateway_timeout",
}


def _status_title(status: int) -> str:
    try:
        return HTTPStatus(status).phrase
    except ValueError:
        return "Error"


def problem_response(
    *,
    status: int,
    code: str,
    title: str | None = None,
    detail: str | None = None,
    instance: str | None = None,
    request_id: str | None = None,
    errors: list[FieldError] | None = None,
    headers: dict[str, str] | None = None,
    extra: dict[str, Any] | None = None,
) -> JSONResponse:
    problem = ProblemDetails(
        type=f"{PROBLEM_TYPE_PREFIX}{code}",
        title=title or _status_title(status),
        status=status,
        code=code,
        detail=detail,
        instance=instance,
        request_id=request_id,
        errors=errors,
    )
    body = problem.model_dump(exclude_none=True)
    for key, value in (extra or {}).items():
        # Extension members never replace the standard ones.
        body.setdefault(key, value)
    response_headers = dict(headers or {})
    if request_id:
        response_headers["X-Request-Id"] = request_id
    return JSONResponse(
        status_code=status,
        content=jsonable_encoder(body),
        media_type=PROBLEM_MEDIA_TYPE,
        headers=response_headers,
    )


def _request_id(request: Request) -> str | None:
    value = getattr(request.state, "request_id", None)
    return value if isinstance(value, str) else None


async def app_error_handler(request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, AppError):
        raise exc
    if exc.status_code >= 500:
        log.error("request.app_error", code=exc.code, status=exc.status_code)
    return problem_response(
        status=exc.status_code,
        code=exc.code,
        title=exc.title,
        detail=exc.detail,
        instance=request.url.path,
        request_id=_request_id(request),
        headers=exc.headers or None,
        extra=exc.extra or None,
    )


async def http_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, StarletteHTTPException):
        raise exc
    status = exc.status_code
    detail = exc.detail if isinstance(exc.detail, str) and status < 500 else None
    if detail == _status_title(status):
        detail = None
    return problem_response(
        status=status,
        code=_HTTP_STATUS_CODES.get(status, "http_error"),
        detail=detail,
        instance=request.url.path,
        request_id=_request_id(request),
        headers=dict(exc.headers) if exc.headers else None,
    )


async def validation_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, RequestValidationError):
        raise exc
    errors = [_field_error(error) for error in exc.errors()]
    return problem_response(
        status=422,
        code="validation_error",
        title="Validation Error",
        detail="The request contains invalid values.",
        instance=request.url.path,
        request_id=_request_id(request),
        errors=errors,
    )


async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    log.error("request.unhandled_exception", error=type(exc).__name__, exc_info=exc)
    return internal_error_response(request.url.path, _request_id(request))


def internal_error_response(instance: str | None, request_id: str | None) -> JSONResponse:
    return problem_response(
        status=500,
        code="internal_error",
        detail="An unexpected error occurred.",
        instance=instance,
        request_id=request_id,
    )


def _field_error(error: Any) -> FieldError:
    # Never echo the rejected input back: it may contain secrets.
    location = [str(part) for part in error.get("loc", ())]
    return FieldError(
        field=".".join(location) or "request",
        message=str(error.get("msg", "Invalid value")),
        type=str(error["type"]) if "type" in error else None,
    )


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, app_error_handler)
    app.add_exception_handler(StarletteHTTPException, http_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(Exception, unhandled_exception_handler)

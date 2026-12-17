"""Pure-ASGI request middleware (safe for streaming/SSE responses).

For every HTTP request it:
- accepts a well-formed inbound `X-Request-Id` or generates one, exposes it on
  `request.state.request_id`, binds it to log context and echoes it in the response;
- adds baseline security headers;
- logs one `http.request` line with status and duration;
- turns any exception that escapes the app into a Problem Details 500 response.
"""

from __future__ import annotations

import re
import time
import uuid

import structlog
from starlette.datastructures import Headers, MutableHeaders
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.errors import internal_error_response, problem_response

log = structlog.get_logger("promptos.http")

REQUEST_ID_HEADER = "X-Request-Id"
_REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,128}$")

SECURITY_HEADERS: tuple[tuple[str, str], ...] = (
    ("X-Content-Type-Options", "nosniff"),
    ("X-Frame-Options", "DENY"),
    ("Referrer-Policy", "no-referrer"),
    ("Cross-Origin-Resource-Policy", "same-origin"),
)


def _resolve_request_id(scope: Scope) -> str:
    inbound = Headers(scope=scope).get(REQUEST_ID_HEADER)
    if inbound and _REQUEST_ID_PATTERN.fullmatch(inbound):
        return inbound
    return uuid.uuid4().hex


class RequestContextMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = _resolve_request_id(scope)
        scope.setdefault("state", {})["request_id"] = request_id
        started = time.perf_counter()
        status_code = 500
        response_started = False

        async def send_with_headers(message: Message) -> None:
            nonlocal status_code, response_started
            if message["type"] == "http.response.start":
                response_started = True
                status_code = message["status"]
                headers = MutableHeaders(scope=message)
                headers[REQUEST_ID_HEADER] = request_id
                for name, value in SECURITY_HEADERS:
                    if name not in headers:
                        headers[name] = value
                if "Cache-Control" not in headers:
                    headers["Cache-Control"] = "no-store"
            await send(message)

        with structlog.contextvars.bound_contextvars(request_id=request_id):
            try:
                await self.app(scope, receive, send_with_headers)
            except Exception as exc:
                log.error("request.unhandled_exception", error=type(exc).__name__, exc_info=exc)
                if response_started:
                    raise
                response = internal_error_response(scope.get("path"), request_id)
                await response(scope, receive, send_with_headers)
            finally:
                log.info(
                    "http.request",
                    method=scope.get("method"),
                    path=scope.get("path"),
                    status=status_code,
                    duration_ms=round((time.perf_counter() - started) * 1000, 2),
                )


# --- request body limits (API_DESIGN.md §1) ------------------------------------------------

MIB = 1024 * 1024
DEFAULT_BODY_LIMIT = 2 * MIB
NOTE_BODY_LIMIT = 10 * MIB + 64 * 1024  # 10 MB of content plus the JSON envelope
UPLOAD_OVERHEAD = 1 * MIB  # multipart boundaries and the folder field
_NOTE_WRITE_PATH = re.compile(r"^/api/v1/notes(?:/[^/]+(?:/metadata)?)?$")
_UPLOAD_PATH = "/api/v1/attachments"
_BODY_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})


def body_limit(method: str, path: str, max_upload_bytes: int) -> int | None:
    """The largest body accepted for this request, or None when no body is read."""
    if method not in _BODY_METHODS:
        return None
    if method == "POST" and path == _UPLOAD_PATH:
        return max_upload_bytes + UPLOAD_OVERHEAD
    if _NOTE_WRITE_PATH.fullmatch(path):
        return NOTE_BODY_LIMIT
    return DEFAULT_BODY_LIMIT


class BodyLimitMiddleware:
    """Refuse oversized bodies before they are buffered.

    A declared `Content-Length` over the limit is answered with 413 at once. Chunked bodies
    are counted as they arrive and abort with 413 when they cross the limit.
    """

    def __init__(self, app: ASGIApp, *, max_upload_bytes: int) -> None:
        self.app = app
        self._max_upload_bytes = max_upload_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = body_limit(scope["method"], scope["path"], self._max_upload_bytes)
        if limit is None:
            await self.app(scope, receive, send)
            return
        declared = Headers(scope=scope).get("content-length")
        if declared is not None:
            try:
                too_large = int(declared) > limit
            except ValueError:
                too_large = False
            if too_large:
                await _too_large(limit, scope)(scope, receive, send)
                return

        received = 0

        async def limited_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    raise HTTPException(413, _limit_detail(limit))
            return message

        await self.app(scope, limited_receive, send)


def _limit_detail(limit: int) -> str:
    return f"The request body is larger than the {limit // MIB} MB limit for this route."


def _too_large(limit: int, scope: Scope) -> JSONResponse:
    request_id = scope.get("state", {}).get("request_id")
    return problem_response(
        status=413,
        code="payload_too_large",
        detail=_limit_detail(limit),
        instance=scope.get("path"),
        request_id=request_id if isinstance(request_id, str) else None,
    )

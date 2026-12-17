"""Setup, login and logout, the current account, sessions and personal access tokens
(API_DESIGN.md §5.1, §5.2 and §10).

The session token only ever travels in an HttpOnly cookie. The CSRF token is returned
in response bodies so the browser can hold it in memory; it is never stored in
localStorage by the client.
"""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Request, Response, status

from app.api.deps import (
    AuthServiceDep,
    ClientDep,
    PrincipalDep,
    SettingsDep,
    TrustedOrigin,
    clear_cookie_header,
)
from app.core.config import Settings
from app.core.exceptions import AppError, ForbiddenError
from app.schemas.auth import (
    AuthStatus,
    ChangePasswordRequest,
    CsrfResponse,
    LoginRequest,
    LoginResponse,
    MeResponse,
    RevokedSessions,
    SessionList,
    SetupRequest,
    TokenCreated,
    TokenCreateRequest,
    TokenList,
)
from app.services.auth_service import NewSession

router = APIRouter(prefix="/auth", tags=["auth"])

_RATE_LIMITED: dict[int | str, dict[str, Any]] = {
    429: {"description": "Too many attempts; see Retry-After."},
}


def _set_session_cookie(response: Response, settings: Settings, opened: NewSession) -> None:
    # The cookie lives as long as the absolute session lifetime; the server enforces the
    # idle timeout, so an active session is not cut off by a stale cookie expiry.
    response.set_cookie(
        settings.session_cookie_name,
        opened.token,
        max_age=settings.session_absolute_days * 86400,
        path="/",
        secure=settings.cookie_secure,
        httponly=True,
        samesite="lax",
    )


def _clear_session_cookie(response: Response, settings: Settings) -> None:
    response.headers.append("Set-Cookie", clear_cookie_header(settings))


@router.get("/status", name="get_auth_status", response_model=AuthStatus)
async def get_auth_status(request: Request, settings: SettingsDep, auth: AuthServiceDep) -> Any:
    """Whether first-run setup is still needed and whether this browser is signed in."""
    authenticated = False
    cookie = request.cookies.get(settings.session_cookie_name)
    if cookie:
        try:
            await auth.authenticate_session(cookie)
            authenticated = True
        except AppError:
            authenticated = False
    return AuthStatus(setup_required=await auth.setup_required(), authenticated=authenticated)


@router.post(
    "/setup",
    name="setup_owner",
    response_model=LoginResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[TrustedOrigin],
    responses=_RATE_LIMITED,
)
async def setup_owner(
    body: SetupRequest,
    response: Response,
    settings: SettingsDep,
    auth: AuthServiceDep,
    client: ClientDep,
) -> Any:
    """First run only: create the owner account and the vault, then sign in.
    Returns 409 `setup_already_done` once an account exists."""
    opened = await auth.setup(
        email=body.email,
        display_name=body.display_name,
        password=body.password,
        vault_name=body.vault_name,
        timezone=body.timezone,
        starter_content=body.starter_content,
        device_name=body.device_name,
        client=client,
    )
    _set_session_cookie(response, settings, opened)
    return opened.response


@router.post(
    "/login",
    name="login",
    response_model=LoginResponse,
    dependencies=[TrustedOrigin],
    responses=_RATE_LIMITED,
)
async def login(
    body: LoginRequest,
    response: Response,
    settings: SettingsDep,
    auth: AuthServiceDep,
    client: ClientDep,
) -> Any:
    """Sign in with email and password. Sets the HttpOnly session cookie."""
    opened = await auth.login(
        email=body.email, password=body.password, device_name=body.device_name, client=client
    )
    _set_session_cookie(response, settings, opened)
    return opened.response


@router.post("/logout", name="logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(principal: PrincipalDep, settings: SettingsDep, auth: AuthServiceDep) -> Response:
    """Revoke the current session and clear the cookie."""
    await auth.logout(principal)
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    if principal.via_session:
        _clear_session_cookie(response, settings)
    return response


@router.get("/me", name="get_me", response_model=MeResponse)
async def get_me(principal: PrincipalDep, auth: AuthServiceDep) -> Any:
    return await auth.me(principal)


@router.get("/csrf", name="get_csrf_token", response_model=CsrfResponse)
async def get_csrf_token(principal: PrincipalDep, auth: AuthServiceDep) -> Any:
    """The CSRF token of the current browser session (send it in X-CSRF-Token)."""
    if principal.csrf_secret is None:
        raise ForbiddenError("Access tokens do not use CSRF tokens.")
    return CsrfResponse(csrf_token=auth.csrf_token_for(principal.csrf_secret))


@router.post("/password", name="change_password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    body: ChangePasswordRequest,
    principal: PrincipalDep,
    auth: AuthServiceDep,
    client: ClientDep,
) -> Response:
    """Change the password. Every other session of the account is revoked."""
    await auth.change_password(
        principal, current=body.current_password, new=body.new_password, client=client
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/sessions", name="list_sessions", response_model=SessionList)
async def list_sessions(principal: PrincipalDep, auth: AuthServiceDep) -> Any:
    return SessionList(items=await auth.list_sessions(principal))


@router.post(
    "/sessions/revoke-others", name="revoke_other_sessions", response_model=RevokedSessions
)
async def revoke_other_sessions(principal: PrincipalDep, auth: AuthServiceDep) -> Any:
    """Sign out every other device."""
    return RevokedSessions(revoked=await auth.revoke_other_sessions(principal))


@router.delete(
    "/sessions/{session_id}", name="revoke_session", status_code=status.HTTP_204_NO_CONTENT
)
async def revoke_session(
    session_id: uuid.UUID, principal: PrincipalDep, settings: SettingsDep, auth: AuthServiceDep
) -> Response:
    current = await auth.revoke_session(principal, session_id)
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    if current:
        _clear_session_cookie(response, settings)
    return response


@router.get("/tokens", name="list_tokens", response_model=TokenList)
async def list_tokens(principal: PrincipalDep, auth: AuthServiceDep) -> Any:
    return TokenList(items=await auth.list_tokens(principal))


@router.post(
    "/tokens",
    name="create_token",
    response_model=TokenCreated,
    status_code=status.HTTP_201_CREATED,
)
async def create_token(
    body: TokenCreateRequest, principal: PrincipalDep, auth: AuthServiceDep
) -> Any:
    """Create a personal access token. The plaintext `token` is returned only here."""
    return await auth.create_token(
        principal, name=body.name, scopes=list(body.scopes), expires_in_days=body.expires_in_days
    )


@router.delete("/tokens/{token_id}", name="revoke_token", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_token(
    token_id: uuid.UUID, principal: PrincipalDep, auth: AuthServiceDep
) -> Response:
    await auth.revoke_token(principal, token_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

"""Setup, login, sessions, CSRF, Origin, rate limits and personal access tokens."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.conftest import OWNER_EMAIL, OWNER_PASSWORD, ApiClient, SettingsFactory
from tests.integration.helpers import add_user, execute, scalar, second_client

pytestmark = pytest.mark.integration


def _problem(response: object) -> str:
    body = response.json()  # type: ignore[attr-defined]
    assert response.headers["content-type"].startswith("application/problem+json")  # type: ignore[attr-defined]
    return str(body["code"])


# --- setup ---------------------------------------------------------------------------------


async def test_status_before_setup(api: ApiClient) -> None:
    response = await api.get("/api/v1/auth/status")
    assert response.json() == {"setup_required": True, "authenticated": False}


async def test_login_before_setup_is_refused(api: ApiClient) -> None:
    response = await api.login()
    assert response.status_code == 409
    assert _problem(response) == "setup_required"


async def test_setup_creates_owner_vault_and_session(api: ApiClient, vault_dir: Path) -> None:
    body = await api.setup(starter_content=True, vault_name="Lab")

    assert body["user"]["email"] == OWNER_EMAIL
    assert body["user"]["is_admin"] is True
    assert body["vault"]["name"] == "Lab"
    assert body["vault"]["role"] == "owner"
    assert "password" not in str(body).lower()

    status = (await api.get("/api/v1/auth/status")).json()
    assert status == {"setup_required": False, "authenticated": True}

    # Starter folders and templates are real files in the vault.
    assert (vault_dir / "Programming" / "Python").is_dir()
    templates = sorted(p.name for p in (vault_dir / "Templates").glob("*.md"))
    assert "Meeting notes.md" in templates
    assert len(templates) == 6
    vault = (await api.get("/api/v1/vault")).json()
    assert vault["counts"]["notes"] == 6
    assert vault["counts"]["notes_by_type"] == {"template": 6}
    assert await scalar(api, "SELECT count(*) FROM revisions") == 6


async def test_setup_without_starter_content_leaves_vault_empty(
    api: ApiClient, vault_dir: Path
) -> None:
    await api.setup(starter_content=False)
    assert list(vault_dir.iterdir()) == []
    assert (await api.get("/api/v1/vault")).json()["counts"]["notes"] == 0


async def test_setup_cookie_is_http_only_and_lax(api: ApiClient) -> None:
    response = await api.post(
        "/api/v1/auth/setup",
        json={"email": OWNER_EMAIL, "display_name": "O", "password": OWNER_PASSWORD},
    )
    assert response.status_code == 201
    cookie = response.headers["set-cookie"]
    assert cookie.startswith("promptos_session=")
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie or "SameSite=Lax" in cookie
    assert "Path=/" in cookie
    token = cookie.split(";")[0].split("=", 1)[1]
    # The session token never appears in the body; the CSRF token is a different value.
    assert token not in response.text
    assert response.json()["csrf_token"] != token


async def test_secure_cookie_uses_host_prefix(api_settings: SettingsFactory) -> None:
    from app.main import create_app
    from tests.conftest import _http_client

    app = create_app(api_settings(session_cookie_secure=True))
    async with app.router.lifespan_context(app), _http_client(app) as http:
        client = ApiClient(http, app)
        response = await client.post(
            "/api/v1/auth/setup",
            json={"email": OWNER_EMAIL, "display_name": "O", "password": OWNER_PASSWORD},
        )
    cookie = response.headers["set-cookie"]
    assert cookie.startswith("__Host-promptos_session=")
    assert "Secure" in cookie


async def test_setup_only_once(owner: ApiClient) -> None:
    response = await owner.post(
        "/api/v1/auth/setup",
        json={"email": "second@example.test", "display_name": "x", "password": "x" * 20},
    )
    assert response.status_code == 409
    assert _problem(response) == "setup_already_done"
    assert await scalar(owner, "SELECT count(*) FROM users") == 1


async def test_setup_rejects_short_password(api: ApiClient) -> None:
    response = await api.post(
        "/api/v1/auth/setup",
        json={"email": OWNER_EMAIL, "display_name": "O", "password": "short-pass"},
    )
    assert response.status_code == 422
    assert "12" in response.json()["detail"]
    assert await scalar(api, "SELECT count(*) FROM users") == 0


async def test_password_hash_is_argon2id(owner: ApiClient) -> None:
    stored = await scalar(owner, "SELECT password_hash FROM users")
    assert stored.startswith("$argon2id$")
    assert OWNER_PASSWORD not in stored


async def test_no_public_registration_route(api: ApiClient) -> None:
    schema = api.app.openapi()
    assert not any("register" in path or "signup" in path for path in schema["paths"])


# --- login and logout ----------------------------------------------------------------------


async def test_login_logout_cycle(owner: ApiClient) -> None:
    await owner.post("/api/v1/auth/logout")
    assert (await owner.get("/api/v1/auth/me")).status_code == 401

    wrong = await owner.login(password="not the right password")
    assert wrong.status_code == 401
    assert _problem(wrong) == "invalid_credentials"
    unknown = await owner.login(email="nobody@example.test")
    assert unknown.status_code == 401
    assert unknown.json()["detail"] == wrong.json()["detail"]

    ok = await owner.login()
    assert ok.status_code == 200
    me = (await owner.get("/api/v1/auth/me")).json()
    assert me["user"]["email"] == OWNER_EMAIL
    assert me["auth"] == "session"
    assert me["vault"]["role"] == "owner"

    actions = await scalar(
        owner,
        "SELECT string_agg(action, ',' ORDER BY id) FROM audit_log WHERE action LIKE 'auth.%'",
    )
    assert actions.split(",").count("auth.login_failed") == 2
    assert "auth.logout" in actions
    assert actions.endswith("auth.login")


async def test_login_email_is_case_insensitive(owner: ApiClient) -> None:
    await owner.post("/api/v1/auth/logout")
    assert (await owner.login(email=OWNER_EMAIL.upper())).status_code == 200


async def test_logout_clears_cookie_and_revokes_session(owner: ApiClient) -> None:
    cookie_name = "promptos_session"
    token = owner.http.cookies.get(cookie_name)
    assert token
    response = await owner.post("/api/v1/auth/logout")
    assert response.status_code == 204
    assert "Max-Age=0" in response.headers["set-cookie"]

    # Replaying the old cookie fails: the session is revoked server-side.
    owner.http.cookies.set(cookie_name, token)
    replay = await owner.get("/api/v1/auth/me")
    assert replay.status_code == 401
    assert _problem(replay) == "session_expired"
    assert "Max-Age=0" in replay.headers["set-cookie"]


async def test_unauthenticated_requests_are_refused(api: ApiClient) -> None:
    await api.setup()
    api.http.cookies.clear()
    for method, url in [
        ("GET", "/api/v1/auth/me"),
        ("GET", "/api/v1/vault"),
        ("GET", "/api/v1/notes"),
        ("GET", "/api/v1/search?q=x"),
        ("POST", "/api/v1/folders"),
    ]:
        response = await api.request(method, url, json={"path": "x"})
        assert response.status_code == 401, url
        assert _problem(response) == "not_authenticated"


async def test_expired_session_reports_session_expired(owner: ApiClient) -> None:
    await execute(owner, "UPDATE sessions SET expires_at = now() - interval '1 second'")
    response = await owner.get("/api/v1/vault")
    assert response.status_code == 401
    assert _problem(response) == "session_expired"


async def test_idle_session_is_extended_when_used(owner: ApiClient) -> None:
    await execute(
        owner,
        "UPDATE sessions SET last_seen_at = now() - interval '2 days', "
        "expires_at = now() + interval '1 hour'",
    )
    assert (await owner.get("/api/v1/auth/me")).status_code == 200
    remaining = await scalar(owner, "SELECT extract(epoch FROM expires_at - now()) FROM sessions")
    assert remaining > 13 * 86400


# --- CSRF and Origin -------------------------------------------------------------------------


async def test_unsafe_requests_need_csrf_token(owner: ApiClient) -> None:
    token = owner.csrf
    owner.csrf = None
    missing = await owner.post("/api/v1/folders", json={"path": "A"})
    assert missing.status_code == 403
    assert _problem(missing) == "csrf_failed"

    wrong = await owner.post(
        "/api/v1/folders", json={"path": "A"}, headers={"X-CSRF-Token": "forged"}
    )
    assert wrong.status_code == 403

    owner.csrf = token
    assert (await owner.post("/api/v1/folders", json={"path": "A"})).status_code == 201
    # Safe methods do not need it.
    owner.csrf = None
    assert (await owner.get("/api/v1/folders")).status_code == 200


async def test_csrf_endpoint_returns_session_token(owner: ApiClient) -> None:
    response = await owner.get("/api/v1/auth/csrf")
    assert response.json()["csrf_token"] == owner.csrf


async def test_csrf_token_is_bound_to_the_session(owner: ApiClient) -> None:
    other = second_client(owner)
    async with other.http:
        assert (await other.login()).status_code == 200
        assert other.csrf != owner.csrf
        other.csrf, stolen = owner.csrf, other.csrf
        response = await other.post("/api/v1/folders", json={"path": "B"})
        assert response.status_code == 403
        assert stolen


async def test_foreign_origin_is_refused(owner: ApiClient) -> None:
    response = await owner.post(
        "/api/v1/folders", json={"path": "A"}, headers={"Origin": "https://evil.example"}
    )
    assert response.status_code == 403
    assert _problem(response) == "csrf_failed"
    null_origin = await owner.post(
        "/api/v1/folders", json={"path": "A"}, headers={"Origin": "null"}
    )
    assert null_origin.status_code == 403


async def test_configured_public_origin_is_trusted(owner: ApiClient) -> None:
    response = await owner.post(
        "/api/v1/folders", json={"path": "A"}, headers={"Origin": "http://localhost:5173"}
    )
    assert response.status_code == 201


async def test_login_from_foreign_origin_is_refused(owner: ApiClient) -> None:
    response = await owner.post(
        "/api/v1/auth/login",
        json={"email": OWNER_EMAIL, "password": OWNER_PASSWORD},
        headers={"Origin": "https://evil.example"},
    )
    assert response.status_code == 403
    assert _problem(response) == "csrf_failed"


# --- rate limiting -------------------------------------------------------------------------


async def test_login_is_rate_limited_per_ip(owner: ApiClient) -> None:
    statuses = []
    for _ in range(6):
        response = await owner.login(password="wrong password here")
        statuses.append(response.status_code)
    assert statuses == [401] * 5 + [429]
    assert _problem(response) == "rate_limited"
    assert int(response.headers["retry-after"]) >= 1


async def test_login_is_rate_limited_per_account(api_settings: SettingsFactory) -> None:
    from app.main import create_app
    from tests.conftest import _http_client

    app = create_app(api_settings(login_rate_per_minute=100, login_rate_per_hour_per_account=3))
    async with app.router.lifespan_context(app), _http_client(app) as http:
        client = ApiClient(http, app)
        await client.setup()
        codes = [(await client.login(password="wrong password here")).status_code for _ in range(4)]
    assert codes == [401, 401, 401, 429]


# --- sessions and password -------------------------------------------------------------------


async def test_list_and_revoke_sessions(owner: ApiClient) -> None:
    other = second_client(owner)
    async with other.http:
        await other.login()
        sessions = (await owner.get("/api/v1/auth/sessions")).json()["items"]
        assert len(sessions) == 2
        assert sum(item["current"] for item in sessions) == 1
        other_id = next(item["id"] for item in sessions if not item["current"])

        assert (await owner.delete(f"/api/v1/auth/sessions/{other_id}")).status_code == 204
        response = await other.get("/api/v1/auth/me")
        assert response.status_code == 401
        assert _problem(response) == "session_expired"
        assert (await owner.get("/api/v1/auth/me")).status_code == 200


async def test_revoke_other_sessions(owner: ApiClient) -> None:
    clients = [second_client(owner) for _ in range(2)]
    for client in clients:
        await client.login()
    response = await owner.post("/api/v1/auth/sessions/revoke-others")
    assert response.json() == {"revoked": 2}
    for client in clients:
        assert (await client.get("/api/v1/auth/me")).status_code == 401
        await client.http.aclose()
    assert (await owner.get("/api/v1/auth/me")).status_code == 200


async def test_cannot_revoke_someone_elses_session(owner: ApiClient) -> None:
    await add_user(owner, "viewer@example.test", "viewer password 123")
    viewer = second_client(owner)
    async with viewer.http:
        await viewer.login("viewer@example.test", "viewer password 123")
        owner_session = await scalar(
            owner,
            "SELECT s.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = :email",
            email=OWNER_EMAIL,
        )
        response = await viewer.delete(f"/api/v1/auth/sessions/{owner_session}")
        assert response.status_code == 404
    assert (await owner.get("/api/v1/auth/me")).status_code == 200


async def test_change_password_revokes_other_sessions(owner: ApiClient) -> None:
    other = second_client(owner)
    async with other.http:
        await other.login()
        wrong = await owner.post(
            "/api/v1/auth/password",
            json={"current_password": "not it at all", "new_password": "x" * 16},
        )
        assert wrong.status_code == 401
        short = await owner.post(
            "/api/v1/auth/password",
            json={"current_password": OWNER_PASSWORD, "new_password": "short"},
        )
        assert short.status_code == 422

        new_password = "a much longer new passphrase"
        ok = await owner.post(
            "/api/v1/auth/password",
            json={"current_password": OWNER_PASSWORD, "new_password": new_password},
        )
        assert ok.status_code == 204
        assert (await other.get("/api/v1/auth/me")).status_code == 401
        assert (await owner.get("/api/v1/auth/me")).status_code == 200

    await owner.post("/api/v1/auth/logout")
    assert (await owner.login()).status_code == 401
    assert (await owner.login(password=new_password)).status_code == 200


# --- personal access tokens ------------------------------------------------------------------


async def _create_token(owner: ApiClient, scopes: list[str]) -> str:
    response = await owner.post("/api/v1/auth/tokens", json={"name": "script", "scopes": scopes})
    assert response.status_code == 201, response.text
    token: str = response.json()["token"]
    assert token.startswith("pat_")
    return token


async def test_token_plaintext_is_shown_once_and_never_stored(owner: ApiClient) -> None:
    token = await _create_token(owner, ["vault:read"])
    listed = (await owner.get("/api/v1/auth/tokens")).json()["items"]
    assert len(listed) == 1
    assert "token" not in listed[0]
    assert "token_hash" not in listed[0]
    assert token.startswith(listed[0]["token_prefix"])
    assert token not in (await owner.get("/api/v1/auth/tokens")).text
    stored = await scalar(owner, "SELECT encode(token_hash, 'hex') FROM api_tokens")
    assert token not in stored
    assert len(stored) == 64


async def test_token_scopes_are_enforced(owner: ApiClient) -> None:
    read_token = await _create_token(owner, ["vault:read"])
    write_token = await _create_token(owner, ["vault:write"])
    bare = second_client(owner)
    async with bare.http:
        read = {"Authorization": f"Bearer {read_token}"}
        write = {"Authorization": f"Bearer {write_token}"}
        assert (await bare.get("/api/v1/vault", headers=read)).status_code == 200
        refused = await bare.post("/api/v1/folders", json={"path": "X"}, headers=read)
        assert refused.status_code == 403
        assert _problem(refused) == "insufficient_scope"
        # vault:write implies read; tokens need no CSRF token.
        assert (await bare.get("/api/v1/vault", headers=write)).status_code == 200
        created = await bare.post(
            "/api/v1/folders", json={"path": "X"}, headers={**write, "Origin": ""}
        )
        assert created.status_code == 201
        # Session and token management is for browser sessions only.
        assert (await bare.get("/api/v1/auth/tokens", headers=write)).status_code == 403
        me = (await bare.get("/api/v1/auth/me", headers=read)).json()
        assert me["auth"] == "token"
        assert me["scopes"] == ["vault:read"]


async def test_revoked_and_invalid_tokens_are_refused(owner: ApiClient) -> None:
    token = await _create_token(owner, ["vault:read"])
    token_id = (await owner.get("/api/v1/auth/tokens")).json()["items"][0]["id"]
    assert (await owner.delete(f"/api/v1/auth/tokens/{token_id}")).status_code == 204
    bare = second_client(owner)
    async with bare.http:
        for header in [f"Bearer {token}", "Bearer pat_forged", "Basic abc", "Bearer "]:
            response = await bare.get("/api/v1/vault", headers={"Authorization": header})
            assert response.status_code == 401, header


async def test_expired_token_is_refused(owner: ApiClient) -> None:
    token = await _create_token(owner, ["vault:read"])
    await execute(owner, "UPDATE api_tokens SET expires_at = now() - interval '1 minute'")
    bare = second_client(owner)
    async with bare.http:
        response = await bare.get("/api/v1/vault", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401

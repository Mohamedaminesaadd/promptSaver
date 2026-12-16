"""RFC 9457 Problem Details responses and request-id propagation."""

from __future__ import annotations

from collections.abc import AsyncIterator

import pytest
from fastapi import FastAPI, HTTPException
from httpx import ASGITransport, AsyncClient

from app.core.exceptions import AppError
from app.main import create_app
from tests.conftest import SettingsFactory

SECRET_IN_EXCEPTION = "password=hunter2 /etc/promptos/secret"


class TeapotError(AppError):
    status_code = 418
    code = "teapot"
    title = "I'm a teapot"


def _add_test_routes(app: FastAPI) -> None:
    async def boom() -> None:
        raise RuntimeError(SECRET_IN_EXCEPTION)

    async def teapot() -> None:
        raise TeapotError("Short and stout.")

    async def conflict() -> None:
        raise HTTPException(status_code=409, detail="Path already exists.")

    async def needs_int(limit: int) -> dict[str, int]:
        return {"limit": limit}

    app.add_api_route("/api/v1/_test/boom", boom)
    app.add_api_route("/api/v1/_test/teapot", teapot)
    app.add_api_route("/api/v1/_test/conflict", conflict)
    app.add_api_route("/api/v1/_test/needs-int", needs_int)


@pytest.fixture
async def test_client(settings_factory: SettingsFactory) -> AsyncIterator[AsyncClient]:
    app = create_app(settings_factory())
    _add_test_routes(app)
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=transport, base_url="http://testserver") as http,
    ):
        yield http


def _assert_problem(response_json: dict[str, object], status: int, code: str) -> None:
    assert response_json["status"] == status
    assert response_json["code"] == code
    assert response_json["type"] == f"urn:promptos:problem:{code}"
    assert isinstance(response_json["title"], str)
    assert isinstance(response_json["request_id"], str)


async def test_unknown_route_returns_not_found_problem(test_client: AsyncClient) -> None:
    response = await test_client.get("/api/v1/does-not-exist")

    assert response.status_code == 404
    assert response.headers["content-type"] == "application/problem+json"
    body = response.json()
    _assert_problem(body, 404, "not_found")
    assert body["instance"] == "/api/v1/does-not-exist"
    assert body["request_id"] == response.headers["x-request-id"]


async def test_method_not_allowed_problem(test_client: AsyncClient) -> None:
    response = await test_client.post("/api/v1/health")

    assert response.status_code == 405
    _assert_problem(response.json(), 405, "method_not_allowed")


async def test_validation_error_lists_fields_without_echoing_input(
    test_client: AsyncClient,
) -> None:
    response = await test_client.get("/api/v1/_test/needs-int", params={"limit": "hunter2"})

    assert response.status_code == 422
    assert response.headers["content-type"] == "application/problem+json"
    body = response.json()
    _assert_problem(body, 422, "validation_error")
    assert body["errors"][0]["field"] == "query.limit"
    assert "hunter2" not in response.text


async def test_http_exception_keeps_client_detail(test_client: AsyncClient) -> None:
    response = await test_client.get("/api/v1/_test/conflict")

    assert response.status_code == 409
    body = response.json()
    _assert_problem(body, 409, "conflict")
    assert body["detail"] == "Path already exists."


async def test_app_error_maps_to_its_code(test_client: AsyncClient) -> None:
    response = await test_client.get("/api/v1/_test/teapot")

    assert response.status_code == 418
    body = response.json()
    _assert_problem(body, 418, "teapot")
    assert body["title"] == "I'm a teapot"
    assert body["detail"] == "Short and stout."


async def test_unhandled_exception_hides_internals(test_client: AsyncClient) -> None:
    response = await test_client.get("/api/v1/_test/boom")

    assert response.status_code == 500
    assert response.headers["content-type"] == "application/problem+json"
    body = response.json()
    _assert_problem(body, 500, "internal_error")
    assert body["detail"] == "An unexpected error occurred."
    assert "hunter2" not in response.text
    assert "Traceback" not in response.text
    assert "RuntimeError" not in response.text
    assert response.headers["x-request-id"] == body["request_id"]


async def test_inbound_request_id_is_propagated(test_client: AsyncClient) -> None:
    response = await test_client.get(
        "/api/v1/does-not-exist", headers={"X-Request-Id": "client-req.42"}
    )

    assert response.headers["x-request-id"] == "client-req.42"
    assert response.json()["request_id"] == "client-req.42"


@pytest.mark.parametrize("bad_id", ["has spaces", "x" * 129, "<script>"])
async def test_malformed_request_id_is_replaced(test_client: AsyncClient, bad_id: str) -> None:
    response = await test_client.get("/api/v1/health", headers={"X-Request-Id": bad_id})

    request_id = response.headers["x-request-id"]
    assert request_id != bad_id
    assert len(request_id) == 32

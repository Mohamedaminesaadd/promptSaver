"""Attachment uploads, sandboxed content responses and upload validation."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.conftest import ApiClient, SettingsFactory
from tests.integration.helpers import scalar

pytestmark = pytest.mark.integration

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + b"\x00" * 64
PDF = b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'


async def upload(
    owner: ApiClient, name: str, data: bytes, folder: str | None = None, mime: str = "image/png"
) -> object:
    form = {"folder": folder} if folder is not None else None
    return await owner.post("/api/v1/attachments", files={"file": (name, data, mime)}, data=form)


async def test_upload_png_into_attachment_folder(owner: ApiClient, vault_dir: Path) -> None:
    response = await upload(owner, "diagram.png", PNG)
    assert response.status_code == 201, response.text  # type: ignore[attr-defined]
    body = response.json()  # type: ignore[attr-defined]
    assert body["path"] == "Attachments/diagram.png"
    assert body["mime_type"] == "image/png"
    assert body["size_bytes"] == len(PNG)
    assert body["embed"] == "![[diagram.png]]"
    assert (vault_dir / "Attachments" / "diagram.png").read_bytes() == PNG
    listed = (await owner.get("/api/v1/attachments")).json()["items"]
    assert [item["id"] for item in listed] == [body["id"]]


async def test_content_headers_are_sandboxed(owner: ApiClient) -> None:
    attachment = (await upload(owner, "pic.png", PNG)).json()  # type: ignore[attr-defined]
    response = await owner.get(f"/api/v1/attachments/{attachment['id']}/content")
    assert response.status_code == 200
    assert response.content == PNG
    assert response.headers["content-type"] == "image/png"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["content-security-policy"].startswith("sandbox")
    assert response.headers["content-disposition"].startswith("inline;")

    etag = response.headers["etag"]
    cached = await owner.get(
        f"/api/v1/attachments/{attachment['id']}/content", headers={"If-None-Match": etag}
    )
    assert cached.status_code == 304

    by_path = await owner.get("/api/v1/attachments/content", params={"path": "Attachments/pic.png"})
    assert by_path.content == PNG


async def test_svg_is_always_a_download(owner: ApiClient) -> None:
    attachment = (await upload(owner, "logo.svg", SVG, mime="image/svg+xml")).json()  # type: ignore[attr-defined]
    response = await owner.get(f"/api/v1/attachments/{attachment['id']}/content")
    assert response.headers["content-disposition"].startswith("attachment;")
    assert response.headers["content-security-policy"].startswith("sandbox")
    assert response.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("evil.html", b"<html><script>alert(1)</script></html>"),
        ("run.exe", b"MZ\x90\x00"),
        ("script.js", b"alert(1)"),
        ("fake.png", b"GIF89a not a png at all"),
        ("fake.pdf", b"just text"),
        ("noext", PNG),
        ("bad.svg", b"<html>no svg root</html>"),
        ("bad.txt", b"text with \x00 nul"),
        ("bad.json", b"{not json"),
    ],
)
async def test_rejected_uploads(owner: ApiClient, vault_dir: Path, name: str, data: bytes) -> None:
    response = await upload(owner, name, data)
    assert response.status_code == 415, (name, response.text)  # type: ignore[attr-defined]
    assert response.json()["code"] == "file_type_not_allowed"  # type: ignore[attr-defined]
    assert not any(p.is_file() for p in vault_dir.rglob("*"))
    assert await scalar(owner, "SELECT count(*) FROM attachments") == 0


@pytest.mark.parametrize(
    ("name", "stored"),
    [
        ("../../etc/passwd.png", "Attachments/passwd.png"),
        ("..\\..\\win.png", "Attachments/win.png"),
        (".hidden.png", "Attachments/hidden.png"),
        ("we:ird?.PNG", "Attachments/we-ird-.png"),
        ("\u202egnp.exe.png", "Attachments/-gnp.exe.png"),
    ],
)
async def test_filenames_are_sanitized(
    owner: ApiClient, vault_dir: Path, name: str, stored: str
) -> None:
    response = await upload(owner, name, PNG)
    assert response.status_code == 201, response.text  # type: ignore[attr-defined]
    assert response.json()["path"] == stored  # type: ignore[attr-defined]
    assert (vault_dir / stored).is_file()


async def test_duplicate_names_get_a_free_path(owner: ApiClient, vault_dir: Path) -> None:
    first = (await upload(owner, "same.png", PNG)).json()  # type: ignore[attr-defined]
    second = (await upload(owner, "SAME.png", PNG)).json()  # type: ignore[attr-defined]
    assert first["path"] == "Attachments/same.png"
    assert second["path"] == "Attachments/SAME 2.png"
    assert second["embed"] == "![[SAME 2.png]]"


async def test_upload_into_folder_and_traversal_folder(owner: ApiClient, vault_dir: Path) -> None:
    ok = await upload(owner, "doc.pdf", PDF, folder="Projects/Docs", mime="application/pdf")
    assert ok.json()["path"] == "Projects/Docs/doc.pdf"  # type: ignore[attr-defined]
    bad = await upload(owner, "x.png", PNG, folder="../outside")
    assert bad.status_code == 422  # type: ignore[attr-defined]
    content = await owner.get("/api/v1/attachments/content", params={"path": "../outside/x.png"})
    assert content.status_code == 422


async def test_upload_size_limit(api_settings: SettingsFactory) -> None:
    from app.main import create_app
    from tests.conftest import _http_client

    app = create_app(api_settings(max_upload_mb=1))
    async with app.router.lifespan_context(app), _http_client(app) as http:
        client = ApiClient(http, app)
        await client.setup()
        big = PNG + b"\x00" * (1024 * 1024)
        response = await upload(client, "big.png", big)
        assert response.status_code == 413  # type: ignore[attr-defined]
        assert response.json()["code"] == "payload_too_large"  # type: ignore[attr-defined]
        assert await scalar(client, "SELECT count(*) FROM attachments") == 0


async def test_delete_attachment_goes_to_trash(owner: ApiClient, vault_dir: Path) -> None:
    attachment = (await upload(owner, "bin.png", PNG)).json()  # type: ignore[attr-defined]
    response = await owner.delete(f"/api/v1/attachments/{attachment['id']}")
    assert response.status_code == 200
    assert response.json()["entity_type"] == "attachment"
    assert not (vault_dir / "Attachments" / "bin.png").exists()
    assert (vault_dir / ".trash" / "Attachments" / "bin.png").is_file()
    gone = await owner.get(f"/api/v1/attachments/{attachment['id']}/content")
    assert gone.status_code == 404
    restored = await owner.post(f"/api/v1/trash/{response.json()['id']}/restore", json={})
    assert restored.status_code == 200
    assert (vault_dir / "Attachments" / "bin.png").read_bytes() == PNG


async def test_embeds_resolve_to_attachments(owner: ApiClient) -> None:
    attachment = (await upload(owner, "chart.png", PNG)).json()  # type: ignore[attr-defined]
    note = (
        await owner.post(
            "/api/v1/notes", json={"path": "Report.md", "content": f"{attachment['embed']}\n"}
        )
    ).json()
    link = note["outgoing_links"][0]
    assert link["kind"] == "embed"
    assert link["target_attachment_id"] == attachment["id"]
    assert link["resolved"] is True

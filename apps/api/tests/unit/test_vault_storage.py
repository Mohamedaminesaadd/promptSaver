"""VaultPath validation and VaultStorage file operations, verified on disk."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

import pytest

from app.core.exceptions import InvalidPathError
from app.vault.exceptions import (
    FileChangedOnDiskError,
    FileTooLargeError,
    UnsafePathError,
    UnsupportedFileError,
    VaultPathExistsError,
)
from app.vault.filetypes import check_upload, safe_filename
from app.vault.path import VaultPath, path_key
from app.vault.storage import ANY_REVISION, TEMP_SUFFIX, VaultStorage

# --- VaultPath -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "raw",
    [
        "../x.md",
        "a/../../x.md",
        "a/..",
        "/abs.md",
        "\\\\server\\share.md",
        "a\\b.md",
        "./a/./b.md",
        "C:\\x.md",
        "C:x.md",
        "a/\x00.md",
        "a/\x07.md",
        ".trash/x.md",
        ".obsidian/app.json",
        "CON.md",
        "nul",
        "a/com1.txt",
        "trailing.",
        "trailing ",
        "bidi\u202e.md",
        "x" * 300 + ".md",
        "",
        123,
        None,
    ],
)
def test_invalid_paths_are_rejected(raw: object) -> None:
    with pytest.raises(InvalidPathError):
        VaultPath.parse(raw)


@pytest.mark.parametrize(
    ("raw", "value"),
    [
        ("Programming/Python/Decorators.md", "Programming/Python/Decorators.md"),
        ("a//b.md", "a/b.md"),
        ("Café/Ñote.md", "Café/Ñote.md"),
        ("Cafe\u0301.md", "Café.md"),  # NFC normalization
    ],
)
def test_valid_paths_are_normalized(raw: str, value: str) -> None:
    assert VaultPath.parse(raw).value == value


def test_root_needs_permission() -> None:
    with pytest.raises(InvalidPathError):
        VaultPath.parse("")
    assert VaultPath.parse("", allow_root=True).is_root


def test_keys_are_case_insensitive() -> None:
    assert VaultPath.parse("Notes/ÉTÉ.md").key == VaultPath.parse("notes/été.MD").key
    assert path_key("Straße") == path_key("STRASSE")


def test_path_helpers() -> None:
    path = VaultPath.parse("A/B/Note.md")
    assert path.name == "Note.md"
    assert path.stem == "Note"
    assert path.suffix == ".md"
    assert path.is_markdown
    assert path.parent.value == "A/B"
    assert path.is_within(VaultPath.parse("A"))
    assert not path.is_within(VaultPath.parse("A/Bx"))
    assert path.relative_to(VaultPath.parse("A")) == "B/Note.md"
    moved = path.rebase(VaultPath.parse("A"), VaultPath.parse("Z/Y"))
    assert moved.value == "Z/Y/B/Note.md"
    assert VaultPath.system(".trash", path).value == ".trash/A/B/Note.md"


# --- VaultStorage ------------------------------------------------------------------------------


@pytest.fixture
def storage(tmp_path: Path) -> VaultStorage:
    root = tmp_path / "vault"
    return VaultStorage.open(root, create=True)


def p(raw: str) -> VaultPath:
    return VaultPath.parse(raw)


def test_atomic_write_creates_parents_and_leaves_no_temp_files(storage: VaultStorage) -> None:
    info = storage.write_atomic(p("A/B/note.md"), b"hello\n", expected_sha256=None)
    file = storage.root / "A" / "B" / "note.md"
    assert file.read_bytes() == b"hello\n"
    assert info.sha256 == hashlib.sha256(b"hello\n").hexdigest()
    assert info.size == 6
    assert not [f for f in storage.root.rglob("*") if f.name.endswith(TEMP_SUFFIX)]


def test_write_checks_the_expected_revision(storage: VaultStorage) -> None:
    first = storage.write_atomic(p("n.md"), b"v1", expected_sha256=None)
    with pytest.raises(VaultPathExistsError):
        storage.write_atomic(p("n.md"), b"again", expected_sha256=None)
    second = storage.write_atomic(p("n.md"), b"v2", expected_sha256=first.sha256)
    with pytest.raises(FileChangedOnDiskError):
        storage.write_atomic(p("n.md"), b"v3", expected_sha256=first.sha256)
    assert (storage.root / "n.md").read_bytes() == b"v2"
    storage.write_atomic(p("n.md"), b"v4", expected_sha256=ANY_REVISION)
    assert second.sha256 != first.sha256


def test_write_keeps_the_file_mode(storage: VaultStorage) -> None:
    storage.write_atomic(p("mode.md"), b"x", expected_sha256=None)
    os.chmod(storage.root / "mode.md", 0o640)
    storage.write_atomic(p("mode.md"), b"y")
    assert (storage.root / "mode.md").stat().st_mode & 0o777 == 0o640


def test_case_variants_are_conflicts(storage: VaultStorage) -> None:
    storage.write_atomic(p("Note.md"), b"x", expected_sha256=None)
    assert storage.exists_ignore_case(p("note.MD"))
    with pytest.raises(VaultPathExistsError):
        storage.write_atomic(p("NOTE.md"), b"y", expected_sha256=None)
    with pytest.raises(VaultPathExistsError):
        storage.write_new(p("note.md"), [b"z"])


def test_write_new_enforces_the_size_limit(storage: VaultStorage) -> None:
    with pytest.raises(FileTooLargeError):
        storage.write_new(p("big.bin.png"), [b"x" * 10, b"y" * 10], max_bytes=15)
    assert list(storage.root.iterdir()) == []


def test_symlinks_are_never_followed(storage: VaultStorage, tmp_path: Path) -> None:
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "secret.md").write_text("secret")
    (storage.root / "link").symlink_to(outside, target_is_directory=True)
    (storage.root / "file-link.md").symlink_to(outside / "secret.md")

    with pytest.raises((UnsafePathError, InvalidPathError, FileNotFoundError, OSError)):
        storage.write_atomic(p("link/new.md"), b"x", expected_sha256=None)
    with pytest.raises((UnsafePathError, InvalidPathError, FileNotFoundError, OSError)):
        storage.read_bytes(p("link/secret.md"))
    with pytest.raises((UnsafePathError, FileNotFoundError, OSError)):
        storage.write_atomic(p("file-link.md"), b"overwrite")
    assert not (outside / "new.md").exists()
    assert (outside / "secret.md").read_text() == "secret"
    # Listings report links as links (never as folders or files) so callers skip them.
    for entry in storage.list_dir(VaultPath.root()):
        assert entry.is_symlink
        assert not entry.is_dir
        assert not entry.is_file
    assert storage.walk().files == []


def test_move_and_trash(storage: VaultStorage) -> None:
    storage.write_atomic(p("A/one.md"), b"1", expected_sha256=None)
    storage.move(p("A/one.md"), p("B/two.md"))
    assert (storage.root / "B" / "two.md").read_bytes() == b"1"
    assert not (storage.root / "A" / "one.md").exists()

    storage.move(p("B/two.md"), p("B/Two.md"))  # case-only rename
    assert [f.name for f in (storage.root / "B").iterdir()] == ["Two.md"]

    trashed = storage.move_to_trash(p("B/Two.md"))
    assert trashed.value == ".trash/B/Two.md"
    assert (storage.root / ".trash" / "B" / "Two.md").is_file()
    storage.write_atomic(p("B/Two.md"), b"again", expected_sha256=None)
    second = storage.move_to_trash(p("B/Two.md"))
    assert second.value != trashed.value  # never overwrites an older trashed copy
    storage.purge(second)
    assert not (storage.root / second.value).exists()


def test_walk_skips_hidden_and_temporary_files(storage: VaultStorage) -> None:
    storage.write_atomic(p("Visible.md"), b"x", expected_sha256=None)
    (storage.root / ".obsidian").mkdir()
    (storage.root / ".obsidian" / "app.json").write_text("{}")
    (storage.root / f".x{TEMP_SUFFIX}").write_text("partial")
    storage.move_to_trash(p("Visible.md"))
    storage.write_atomic(p("Kept.md"), b"y", expected_sha256=None)
    found = storage.walk()
    paths = {entry.path.value for entry in found.files}
    assert paths == {"Kept.md"}


# --- uploads and names -----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "safe"),
    [
        ("../../etc/passwd", "passwd"),
        ("C:\\x\\evil.PNG", "evil.png"),
        (".hidden.png", "hidden.png"),
        ("a:b?.pdf", "a-b-.pdf"),
        ("   ", "attachment"),
        ("CON.png", "CON-file.png"),
    ],
)
def test_safe_filename(raw: str, safe: str) -> None:
    result = safe_filename(raw)
    assert result == safe
    VaultPath.parse(result)  # always a valid vault name


def test_magic_bytes_are_checked() -> None:
    assert check_upload(".png", b"\x89PNG\r\n\x1a\n....").mime_type == "image/png"
    assert check_upload(".JPG", b"\xff\xd8\xff\xe0").mime_type == "image/jpeg"
    assert check_upload(".pdf", b"%PDF-1.4").mime_type == "application/pdf"
    with pytest.raises(UnsupportedFileError):
        check_upload(".png", b"GIF89a")
    with pytest.raises(UnsupportedFileError):
        check_upload(".html", b"<html>")
    with pytest.raises(UnsupportedFileError):
        check_upload(".svg", b"<html/>", b"<html/>")
    svg = b'<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'
    assert check_upload(".svg", svg[:10], svg).inline is False

"""Pure helpers: passwords and tokens, CSRF, rate limiting, ids, cursors, search query
parsing and highlights, revision thinning and request body limits."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.api.middleware import DEFAULT_BODY_LIMIT, NOTE_BODY_LIMIT, body_limit
from app.core.cursor import InvalidCursorError, decode_cursor, encode_cursor
from app.core.ids import parse_uuid, uuid7
from app.core.rate_limit import RateLimiter
from app.core.security import (
    PAT_PREFIX,
    PasswordPolicy,
    csrf_matches,
    csrf_token,
    new_csrf_secret,
    new_personal_access_token,
    new_session_token,
    password_problem,
    token_digest,
)
from app.repositories.search_repository import HIGHLIGHT_START, HIGHLIGHT_STOP
from app.services.maintenance_service import ThinCandidate, revisions_to_thin
from app.services.search_service import InvalidQueryError, highlight, parse_query

# --- passwords, tokens and CSRF -------------------------------------------------------------------

FAST = PasswordPolicy(time_cost=1, memory_kib=1024, parallelism=1)


def test_password_hashing_is_argon2id() -> None:
    hashed = FAST.hash("correct horse battery")
    assert hashed.startswith("$argon2id$")
    assert FAST.verify(hashed, "correct horse battery")
    assert not FAST.verify(hashed, "wrong password!!")
    assert not FAST.verify("not-a-hash", "anything")
    stronger = PasswordPolicy(time_cost=2, memory_kib=2048, parallelism=1)
    assert stronger.needs_rehash(hashed)


@pytest.mark.parametrize(
    ("password", "ok"),
    [("short", False), ("x" * 11, False), ("x" * 12, True), (" " * 20, False), ("x" * 2000, False)],
)
def test_password_policy(password: str, ok: bool) -> None:
    assert (password_problem(password) is None) is ok


def test_tokens_are_random_and_stored_as_digests() -> None:
    session = new_session_token()
    assert len(session) >= 43
    assert new_session_token() != session
    pat = new_personal_access_token()
    assert pat.startswith(PAT_PREFIX)
    digest = token_digest(pat)
    assert len(digest) == 32
    assert pat.encode() not in digest


def test_csrf_tokens_depend_on_key_and_session() -> None:
    secret = new_csrf_secret()
    token = csrf_token("k" * 40, secret)
    assert csrf_matches("k" * 40, secret, token)
    assert not csrf_matches("k" * 40, secret, token[:-1] + "A")
    assert not csrf_matches("k" * 40, secret, None)
    assert not csrf_matches("other-key" * 5, secret, token)
    assert not csrf_matches("k" * 40, new_csrf_secret(), token)


# --- rate limiting --------------------------------------------------------------------------------


def test_sliding_window_rate_limit() -> None:
    now = [1000.0]
    limiter = RateLimiter(clock=lambda: now[0])
    results = [limiter.hit("ip", 3, 60) for _ in range(4)]
    assert [r.allowed for r in results] == [True, True, True, False]
    assert results[-1].headers["Retry-After"] == "60"
    now[0] += 61
    assert limiter.hit("ip", 3, 60).allowed
    limiter.reset("ip")
    assert limiter.hit("ip", 3, 60).remaining == 2


# --- ids and cursors ------------------------------------------------------------------------------


def test_uuid7_is_time_ordered() -> None:
    ids = [uuid7() for _ in range(200)]
    assert all(value.version == 7 for value in ids)
    assert ids == sorted(ids)
    assert parse_uuid(str(ids[0])) == ids[0]
    assert parse_uuid("not-a-uuid") is None
    assert parse_uuid(12) is None


def test_cursors_round_trip_and_reject_tampering() -> None:
    cursor = encode_cursor({"k": "notes", "v": 3})
    assert decode_cursor(cursor, kind="notes") == {"k": "notes", "v": 3}
    assert decode_cursor(None, kind="notes") is None
    with pytest.raises(InvalidCursorError):
        decode_cursor(cursor, kind="search")
    with pytest.raises(InvalidCursorError):
        decode_cursor("%%%not-base64", kind="notes")


# --- search parsing and highlights ----------------------------------------------------------------


def test_parse_query() -> None:
    parsed = parse_query('rust "borrow checker" -unsafe tag:#learning path:Programming type:prompt')
    assert list(parsed.terms.words) == ["rust"]
    assert list(parsed.terms.phrases) == ["borrow checker"]
    assert list(parsed.terms.excluded) == ["unsafe"]
    assert parsed.tags == ["learning"]
    assert parsed.folder == "programming"
    assert parsed.type == "prompt"
    assert parse_query("x is:favorite").favorite is True
    with pytest.raises(InvalidQueryError):
        parse_query("x type:unknown")
    with pytest.raises(InvalidQueryError):
        parse_query(" ".join(f"w{i}" for i in range(25)))


def test_highlight_produces_plain_text_ranges() -> None:
    headline = f"a {HIGHLIGHT_START}rust{HIGHLIGHT_STOP} b <i>{HIGHLIGHT_START}x{HIGHLIGHT_STOP}"
    result = highlight(headline, "content")
    assert result is not None
    assert result.snippet == "a rust b <i>x"
    assert result.ranges == [[2, 6], [12, 13]]
    assert highlight("no markers", "title") is None


# --- revision thinning ----------------------------------------------------------------------------


def test_revision_thinning_policy() -> None:
    now = datetime(2026, 12, 16, 12, tzinfo=UTC)
    note = uuid.uuid4()

    def rev(version: int, age: timedelta, name: str | None = None) -> ThinCandidate:
        return ThinCandidate(uuid.uuid4(), note, version, now - age, name)

    recent = [rev(10, timedelta(hours=1)), rev(9, timedelta(hours=30))]
    same_hour = [rev(8, timedelta(days=3, minutes=10)), rev(7, timedelta(days=3, minutes=20))]
    same_day = [rev(6, timedelta(days=40, hours=1)), rev(5, timedelta(days=40, hours=3))]
    named = [rev(4, timedelta(days=40, hours=5), name="release")]
    candidates = recent + same_hour + same_day + named
    removed = set(revisions_to_thin(candidates, {note: 10}, now))
    # Last 48 h: everything kept. Then one per hour, then one per day; named kept.
    assert removed == {same_hour[1].id, same_day[1].id}


# --- body limits ----------------------------------------------------------------------------------


def test_body_limits_by_route() -> None:
    upload = 25 * 1024 * 1024
    assert body_limit("GET", "/api/v1/notes", upload) is None
    assert body_limit("POST", "/api/v1/folders", upload) == DEFAULT_BODY_LIMIT
    assert body_limit("POST", "/api/v1/notes", upload) == NOTE_BODY_LIMIT
    assert body_limit("PUT", f"/api/v1/notes/{uuid7()}", upload) == NOTE_BODY_LIMIT
    assert body_limit("PATCH", f"/api/v1/notes/{uuid7()}/metadata", upload) == NOTE_BODY_LIMIT
    attachment_limit = body_limit("POST", "/api/v1/attachments", upload)
    assert attachment_limit is not None
    assert attachment_limit > upload
    assert body_limit("POST", f"/api/v1/notes/{uuid7()}/move", upload) == DEFAULT_BODY_LIMIT

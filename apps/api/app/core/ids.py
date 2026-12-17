"""UUIDv7 identifiers (RFC 9562), used for every primary key and frontmatter `id`.

Python 3.12 has no `uuid.uuid7()` (it arrives in 3.14), and the generator is small, so it
lives here instead of in a dependency. Ids are time-ordered and monotonic within the
process: `rand_a` is a 12-bit counter seeded randomly each millisecond (RFC 9562 §6.2,
method 1); on overflow the timestamp borrows the next millisecond.
"""

from __future__ import annotations

import os
import threading
import time
import uuid

_MAX_COUNTER = 0xFFF
_lock = threading.Lock()
_last_ms = 0
_counter = 0


def uuid7() -> uuid.UUID:
    global _last_ms, _counter
    with _lock:
        now_ms = time.time_ns() // 1_000_000
        if now_ms > _last_ms:
            _last_ms = now_ms
            # Leave headroom so a burst within one millisecond rarely overflows.
            _counter = int.from_bytes(os.urandom(2)) & 0x3FF
        else:
            _counter += 1
            if _counter > _MAX_COUNTER:
                _last_ms += 1
                _counter = 0
        timestamp = _last_ms
        counter = _counter
    rand_b = int.from_bytes(os.urandom(8)) & ((1 << 62) - 1)
    value = (timestamp & ((1 << 48) - 1)) << 80 | 0x7 << 76 | counter << 64 | 0b10 << 62 | rand_b
    return uuid.UUID(int=value)


def parse_uuid(value: object) -> uuid.UUID | None:
    """A UUID from a frontmatter value or query string, or None when it is not one."""
    if isinstance(value, uuid.UUID):
        return value
    if not isinstance(value, str):
        return None
    text = value.strip()
    if len(text) != 36:
        return None
    try:
        return uuid.UUID(text)
    except ValueError:
        return None

"""In-process sliding-window rate limiter (API_DESIGN.md §12).

Counts live in the API process. The deployment runs one API process, so the limits hold;
running several would multiply them (documented limitation).
"""

from __future__ import annotations

import math
import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass

_PRUNE_THRESHOLD = 10_000


@dataclass(frozen=True)
class RateLimitResult:
    allowed: bool
    limit: int
    remaining: int
    reset_s: int

    @property
    def headers(self) -> dict[str, str]:
        headers = {
            "RateLimit-Limit": str(self.limit),
            "RateLimit-Remaining": str(self.remaining),
            "RateLimit-Reset": str(self.reset_s),
        }
        if not self.allowed:
            headers["Retry-After"] = str(max(self.reset_s, 1))
        return headers


class RateLimiter:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def hit(self, key: str, limit: int, window_s: float) -> RateLimitResult:
        """Record one attempt for `key`; refused attempts are not counted."""
        now = self._clock()
        with self._lock:
            if len(self._hits) > _PRUNE_THRESHOLD:
                self._prune(now, window_s)
            hits = self._hits.setdefault(key, deque())
            while hits and hits[0] <= now - window_s:
                hits.popleft()
            if len(hits) >= limit:
                reset = math.ceil(hits[0] + window_s - now)
                return RateLimitResult(False, limit, 0, reset)
            hits.append(now)
            reset = math.ceil(hits[0] + window_s - now)
            return RateLimitResult(True, limit, limit - len(hits), reset)

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)

    def _prune(self, now: float, window_s: float) -> None:
        stale = [key for key, hits in self._hits.items() if not hits or hits[-1] <= now - window_s]
        for key in stale:
            del self._hits[key]

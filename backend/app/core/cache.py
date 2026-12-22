"""Bounded in-memory TTL cache for external API responses."""

from collections import OrderedDict
from dataclasses import dataclass
from datetime import UTC, datetime
from time import monotonic


@dataclass(frozen=True)
class CacheEntry[T]:
    """Cached value with monotonic expiry and UTC storage timestamp."""

    value: T
    cached_at: datetime
    expires_at: float


class TTLCache[T]:
    """Simple LRU-bounded TTL cache suitable for single-process async services."""

    def __init__(self, ttl_seconds: int = 300, max_entries: int = 256) -> None:
        self._ttl_seconds = ttl_seconds
        self._max_entries = max_entries
        self._store: OrderedDict[str, CacheEntry[T]] = OrderedDict()

    def get(self, key: str) -> CacheEntry[T] | None:
        """Return a non-expired entry and refresh its LRU position, or None."""
        if self._ttl_seconds <= 0:
            return None
        entry = self._store.get(key)
        if entry is None:
            return None
        if monotonic() >= entry.expires_at:
            self._store.pop(key, None)
            return None
        self._store.move_to_end(key)
        return entry

    def set(self, key: str, value: T) -> CacheEntry[T]:
        """Store a value with the configured TTL, evicting oldest entries if full."""
        now_utc = datetime.now(UTC)
        entry = CacheEntry(
            value=value,
            cached_at=now_utc,
            expires_at=monotonic() + self._ttl_seconds,
        )
        if self._ttl_seconds <= 0:
            return entry
        if key in self._store:
            self._store.move_to_end(key)
        self._store[key] = entry
        while len(self._store) > self._max_entries:
            self._store.popitem(last=False)
        return entry

    def clear(self) -> None:
        """Remove all cached entries."""
        self._store.clear()

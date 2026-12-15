"""
Serializes read-modify-write cycles on the stored content of a TEI file, across all workers.

Several endpoints change a stored file in place from what they read of it: saving a document, and
the contributions of users who cannot edit it (review marks, comments, replies, people). Without a
common lock a cycle that starts later but ends earlier is overwritten by the one that read the
older content. This lock is distinct from the editor lock (`locking.py`), which belongs to a user
session and is held for minutes.
"""

import asyncio
import hashlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi_app.config import get_settings
from fastapi_app.lib.utils.file_lock import NonBlockingFileLock

# Files share a fixed number of lock files (by hash of the stable id), so none is left behind per file
LOCK_STRIPES = 64
POLL_INTERVAL_SECONDS = 0.01
DEFAULT_TIMEOUT_SECONDS = 30.0

_process_locks: dict[int, asyncio.Lock] = {}


class ContentLockTimeout(Exception):
    """The content lock of a file was not free within the timeout."""


def _stripe(stable_id: str) -> int:
    return int(hashlib.sha1(stable_id.encode("utf-8")).hexdigest()[:8], 16) % LOCK_STRIPES


def _lock_dir() -> Path:
    return get_settings().db_dir / "content-locks"


@asynccontextmanager
async def locked_content(stable_id: str, timeout: float = DEFAULT_TIMEOUT_SECONDS) -> AsyncIterator[None]:
    """
    Holds the content lock of a file. Keep the section short and do not await anything slow in it.

    Args:
        stable_id: Stable id of the file
        timeout: Seconds to wait for the lock

    Raises:
        ContentLockTimeout: If the lock is not free within `timeout`
    """
    stripe = _stripe(stable_id)
    process_lock = _process_locks.setdefault(stripe, asyncio.Lock())
    try:
        await asyncio.wait_for(process_lock.acquire(), timeout)
    except asyncio.TimeoutError:
        raise ContentLockTimeout(stable_id) from None
    file_lock = NonBlockingFileLock(_lock_dir() / f"{stripe:02d}.lock")
    try:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout
        while not file_lock.try_acquire():
            if loop.time() >= deadline:
                raise ContentLockTimeout(stable_id)
            await asyncio.sleep(POLL_INTERVAL_SECONDS)
        yield
    finally:
        file_lock.release()
        process_lock.release()

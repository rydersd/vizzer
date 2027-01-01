"""Exclusive advisory lock on a file, between threads and between processes."""
from __future__ import annotations

from contextlib import contextmanager
import errno
import os
from pathlib import Path
import threading
import time

try:
    import fcntl
except ImportError:  # pragma: no cover - Windows
    fcntl = None
try:
    import msvcrt
except ImportError:  # Unix
    msvcrt = None

_POLL_SECONDS = 0.01
# One lock per file, so a slow holder of one file never delays another file.
_THREAD_LOCKS: dict[str, threading.Lock] = {}


def _acquire(descriptor: int, wait: bool = True) -> None:
    if fcntl is not None:
        fcntl.flock(descriptor, fcntl.LOCK_EX | (0 if wait else fcntl.LOCK_NB))
    elif msvcrt is not None:
        # LK_LOCK gives up after about ten seconds; flock waits, so poll instead.
        while True:
            # The range starts at the file position: always lock byte 0.
            os.lseek(descriptor, 0, os.SEEK_SET)
            try:
                msvcrt.locking(descriptor, msvcrt.LK_NBLCK, 1)
                return
            except OSError as error:
                if error.errno != errno.EACCES:  # EACCES: another holder has it
                    raise
                if not wait:
                    raise BlockingIOError(errno.EAGAIN, "the file is locked") from error
            time.sleep(_POLL_SECONDS)


def _release(descriptor: int) -> None:
    if fcntl is not None:
        fcntl.flock(descriptor, fcntl.LOCK_UN)
    elif msvcrt is not None:
        os.lseek(descriptor, 0, os.SEEK_SET)
        msvcrt.locking(descriptor, msvcrt.LK_UNLCK, 1)


@contextmanager
def exclusive_file_lock(path: Path, *, wait: bool = True):
    """Hold ``path`` exclusively, waiting as long as needed. Not re-entrant.

    With ``wait=False`` raise BlockingIOError when somebody else holds it.

    Without fcntl or msvcrt only threads of this process are excluded.
    """
    key = os.path.normcase(os.path.realpath(path))
    thread_lock = _THREAD_LOCKS.setdefault(key, threading.Lock())
    if not thread_lock.acquire(blocking=wait):
        raise BlockingIOError(errno.EAGAIN, "the file is locked")
    try:
        with open(path, "a") as handle:
            _acquire(handle.fileno(), wait)
            try:
                yield
            finally:
                _release(handle.fileno())
    finally:
        thread_lock.release()

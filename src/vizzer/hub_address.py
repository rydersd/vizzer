"""Where this user's hub is, so a project page can link back to it."""
from __future__ import annotations

from contextlib import contextmanager
import re

try:
    import fcntl
except ImportError:  # the hub needs macOS or Linux
    fcntl = None

from . import local_themes

_LOCAL = re.compile(r"http://(?:127\.0\.0\.1|localhost):[0-9]{1,5}/?")


def _record():
    return local_themes.home() / "hub-address"


@contextmanager
def recorded(url: str):
    """Record the hub's address, holding a lock on it for as long as the hub runs.

    The lock is the sign of life: the system drops it when the hub ends, however it
    ends, so an address left behind by a crash is never linked.
    """
    path = _record()
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a", encoding="utf-8") as handle:
        handle.truncate(0)  # first: under the lock, an earlier hub's address would look live
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX)  # a reader holds it only for an instant
        handle.write(url + "\n")
        handle.flush()
        yield


def current() -> str:
    """The running hub's address, or "" when there is none to link to."""
    if fcntl is None:
        return ""
    try:
        with open(_record(), encoding="utf-8") as handle:
            try:
                fcntl.flock(handle.fileno(), fcntl.LOCK_SH | fcntl.LOCK_NB)
            except BlockingIOError:
                url = handle.read(100).strip()
                return url if _LOCAL.fullmatch(url) else ""
    except (OSError, UnicodeError):
        pass
    return ""  # no record, or nobody holds it

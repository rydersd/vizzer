"""Where this user's hub is, so a project page can link back to it."""
from __future__ import annotations

import os
import re
import socket

from . import local_themes

_LOCAL = re.compile(r"http://(?:127\.0\.0\.1|localhost):([0-9]{1,5})/?")


def _record():
    return local_themes.home() / "hub-address"


def record(url: str) -> None:
    """Note the running hub's address. Only the one hub per user calls this."""
    path = _record()
    path.parent.mkdir(parents=True, exist_ok=True)
    fresh = path.with_name(f".{path.name}.{os.getpid()}")
    fresh.write_text(url + "\n", encoding="utf-8")
    os.replace(fresh, path)


def forget() -> None:
    try:
        _record().unlink()
    except OSError:
        pass  # a leftover address is checked before it is linked


def _answers(port: int) -> bool:
    if not 0 < port < 65536:
        return False
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.2):
            return True
    except OSError:
        return False


def current() -> str:
    """The running hub's address, or "" when there is none to link to."""
    given = os.environ.get("VIZZER_HUB_URL", "")
    if given:  # the hub started this server, and stops it when it ends
        return given if _LOCAL.fullmatch(given) else ""
    try:
        with open(_record(), encoding="utf-8") as stream:
            url = stream.read(100).strip()
    except (OSError, UnicodeError):
        return ""
    match = _LOCAL.fullmatch(url)
    return url if match and _answers(int(match[1])) else ""

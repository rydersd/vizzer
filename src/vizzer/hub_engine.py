"""Which Vizzer the hub runs for a project: the project's own copy, or the hub's.

The hub's is a private snapshot of the hub's own code. Editing or updating the
checkout the hub came from therefore never changes a server that is running.
"""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import threading
from typing import Callable, Iterable, List, NamedTuple, Optional, Set

from . import RenderIdError, local_themes, render_id

OWN, SHARED = "own", "shared"
_KEEP = 3  # snapshots, so another hub's servers are not cut off by an update
_BADGE_BYTES = 1 << 20  # pages state their engine well before this
_BADGE = re.compile(rb'"renderId":\s*"([0-9a-f]{16})"')


def snapshots() -> Path:
    return local_themes.home() / "shared"


def own_engine(root) -> Path:
    return Path(root) / "vizzer" / "engine"


def is_snapshot(engine: Path) -> bool:
    """Whether an engine folder is ``<home>/shared/<id>/vizzer/engine``."""
    parts = Path(engine).resolve().parents
    return len(parts) > 2 and parts[2] == snapshots().resolve()


def running_from_snapshot() -> bool:
    return is_snapshot(Path(__file__).resolve().parents[1])


def drawn_by(root) -> Optional[str]:
    """The render identity stated by a project's constellation page."""
    from .config import Config
    try:
        output = Config.load(Path(root)).get("render.output_dir", "vizzer/views")
        with open(Path(root) / str(output) / "constellation.html", "rb") as stream:
            found = _BADGE.search(stream.read(_BADGE_BYTES))
    except Exception:  # unreadable settings or page: nobody's
        return None
    return found.group(1).decode() if found else None


class SharedEngine:
    """The hub's snapshot, made on first use."""

    def __init__(self):
        self._lock = threading.Lock()
        self._path: Optional[Path] = None

    @property
    def id(self) -> str:
        return self.path().parents[1].name

    def path(self) -> Path:
        with self._lock:
            if self._path is None:
                self._path = self._snapshot()
            return self._path

    def _snapshot(self) -> Path:
        from .install import _vendor
        home = snapshots()
        home.mkdir(parents=True, exist_ok=True)
        os.chmod(home, 0o700)  # the hub runs what is in here
        made = Path(tempfile.mkdtemp(prefix=".new-", dir=str(home)))
        try:
            _vendor(own_engine(made))
            identity = render_id(made)
            final = home / identity
            try:
                intact = render_id(final) == identity
            except (RenderIdError, OSError):
                intact = False
            if not intact:
                if final.exists():
                    shutil.rmtree(final)
                os.replace(made, final)
            os.utime(final)
        finally:
            shutil.rmtree(made, ignore_errors=True)
        self._prune(home, final)
        return own_engine(final.resolve())

    @staticmethod
    def _prune(home: Path, current: Path) -> None:
        others = [path for path in home.iterdir()
                  if path != current and re.fullmatch(r"[0-9a-f]{16}", path.name)]
        others.sort(key=lambda path: path.stat().st_mtime, reverse=True)
        for path in others[_KEEP - 1:]:
            shutil.rmtree(path, ignore_errors=True)

    def for_root(self, projects: Callable[[], Iterable]) -> Callable[[Path], Path]:
        """Look up a folder's engine each time, so a switch needs no restart."""
        def engine(root) -> Path:
            root = Path(root).resolve()
            shared = any(project.engine == SHARED and Path(project.root).resolve() == root
                         for project in projects())
            return self.path() if shared else own_engine(root)
        return engine


class Losses(NamedTuple):
    """What a project's own copy has that the hub's Vizzer does not."""

    only_here: List[str]
    edited: List[str]
    history_known: bool


def _recorded_blobs() -> Optional[Set[str]]:
    """Git ids of every engine file this checkout's history holds, if it has one."""
    package = Path(__file__).resolve().parent
    if package.parent.name != "src":
        return None
    try:
        listed = subprocess.run(
            ["git", "-C", str(package), "rev-list", "--objects", "HEAD", "--", "."],
            capture_output=True, text=True, timeout=30, check=True).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    return {line.split(" ", 1)[0] for line in listed.splitlines()}


def losses(root, shared: SharedEngine) -> Losses:
    """Compare a project's copy with the hub's Vizzer and its recorded history."""
    copy = own_engine(root) / "vizzer"
    current = shared.path() / "vizzer"
    recorded = _recorded_blobs()
    only_here, edited = [], []
    for path in sorted(copy.rglob("*")):
        relative = path.relative_to(copy)
        if (not path.is_file() or "__pycache__" in relative.parts
                or path.name == ".DS_Store" or path.suffix == ".pyc"):
            continue
        content = path.read_bytes().replace(b"\r\n", b"\n")
        twin = current / relative
        if twin.is_file() and twin.read_bytes().replace(b"\r\n", b"\n") == content:
            continue
        blob = hashlib.sha1(b"blob %d\0" % len(content) + content).hexdigest()
        if recorded is not None and blob in recorded:
            continue  # merely another version of Vizzer
        (edited if twin.is_file() else only_here).append(relative.as_posix())
    return Losses(only_here, edited, recorded is not None)

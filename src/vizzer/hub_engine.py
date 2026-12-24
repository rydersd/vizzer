"""Which Vizzer the hub runs for a project: the project's own copy, or the hub's.

The hub's is a private snapshot of the hub's own code. Editing or updating the
checkout the hub came from therefore never changes a server that is running.
"""
from __future__ import annotations

from contextlib import contextmanager
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import threading
from typing import Callable, Iterable, List, NamedTuple, Optional, Set, Tuple

from . import RenderIdError, local_themes, render_id

OWN, SHARED = "own", "shared"
_KEEP = 3  # snapshots, so a server that outlived a crashed hub keeps its files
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


def page_is_foreign(root, engine: str, shared: "SharedEngine") -> bool:
    """Whether the page needs redrawing because another Vizzer drew it.

    A project on its own copy is only asked about pages this hub's snapshots
    drew; what its copy or anyone else draws there is its own business.
    """
    drawn = drawn_by(root)
    if engine == SHARED:
        return drawn != shared.id
    if drawn is None or not (snapshots() / drawn).is_dir():
        return False
    try:
        return render_id(Path(root)) != drawn
    except (RenderIdError, OSError):
        return True


def chosen_for(root) -> bool:
    """Whether this process is a snapshot serving a project that still wants one."""
    if not running_from_snapshot():
        return False
    from .hub_registry import HubError, load
    root = Path(root).resolve()
    try:
        return any(project.engine == SHARED and Path(project.root).resolve() == root
                   for project in load())
    except HubError:
        return False


@contextmanager
def only_hub():
    """Hold the one-hub-per-user lock; yields False when another hub has it.

    Two hubs would refresh the same projects at once, and with different
    versions would redraw each other's pages forever.
    """
    import fcntl  # the hub needs macOS or Linux
    home = local_themes.home()
    home.mkdir(parents=True, exist_ok=True)
    with open(home / ".hub-serving", "a") as handle:
        try:
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            yield False
            return
        yield True


def _intact(folder: Path, made: Path, identity: str) -> bool:
    """Whether an earlier snapshot is exactly what was just made."""
    engine, fresh = own_engine(folder), own_engine(made)
    try:
        return (not folder.is_symlink() and not engine.is_symlink()
                and {p.name for p in engine.iterdir()} <= {"__main__.py", "vizzer", "__pycache__"}
                and (engine / "__main__.py").read_bytes() == (fresh / "__main__.py").read_bytes()
                and render_id(folder) == identity)
    except (RenderIdError, OSError):
        return False


class SharedEngine:
    """The hub's snapshot, made on first use. Only the one running hub makes any."""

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
            if not _intact(final, made, identity):
                if final.is_symlink():
                    final.unlink()
                elif final.exists():
                    shutil.rmtree(final)
                os.replace(made, final)
            os.utime(final)
        finally:
            shutil.rmtree(made, ignore_errors=True)
        self._prune(home, final)
        return own_engine(final.resolve())

    @staticmethod
    def _prune(home: Path, current: Path) -> None:
        """Empty old snapshots that nothing runs.

        The empty folder stays: its name still tells that a page drawn by that
        snapshot came from the hub.
        """
        others = [path for path in home.iterdir()
                  if path != current and re.fullmatch(r"[0-9a-f]{16}", path.name)
                  and (path / "vizzer").is_dir()]
        others.sort(key=lambda path: path.stat().st_mtime, reverse=True)
        if len(others) < _KEEP:
            return
        try:
            running = subprocess.run(["ps", "-axo", "command="], capture_output=True, text=True,
                                     errors="replace", timeout=10, check=True).stdout
        except (OSError, subprocess.SubprocessError):
            return  # cannot tell what is in use, so remove nothing
        for path in others[_KEEP - 1:]:
            if f"/{path.name}/vizzer/engine" not in running:
                shutil.rmtree(path / "vizzer", ignore_errors=True)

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


def _recorded_files() -> Optional[Set[Tuple[str, str]]]:
    """(path, Git id) of every engine file in this checkout's history, if it has one."""
    package = Path(__file__).resolve().parent
    if package.parent.name != "src":
        return None
    try:
        listed = subprocess.run(
            ["git", "-C", str(package), "rev-list", "--objects", "HEAD", "--", "."],
            capture_output=True, text=True, timeout=30, check=True).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    found = set()
    for line in listed.splitlines():
        blob, _, path = line.partition(" ")
        if path.startswith("src/vizzer/"):
            found.add((path[len("src/vizzer/"):], blob))
    return found


def losses(root) -> Losses:
    """Compare a project's copy with this Vizzer and its recorded history."""
    from .install import _vendor
    with tempfile.TemporaryDirectory() as folder:
        _vendor(Path(folder))
        return _losses(own_engine(root) / "vizzer", Path(folder) / "vizzer")


def _losses(copy: Path, current: Path) -> Losses:
    recorded = _recorded_files()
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
        if recorded is not None and (relative.as_posix(), blob) in recorded:
            continue  # merely another version of Vizzer
        (edited if twin.is_file() else only_here).append(relative.as_posix())
    return Losses(only_here, edited, recorded is not None)

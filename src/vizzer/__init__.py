"""Vizzer package and deterministic render identity."""
from __future__ import annotations

import hashlib
import os
import re
import sys
import tempfile
import threading
from importlib.resources import files
from pathlib import Path
from typing import NamedTuple


__version__ = "0.8.39"
RENDER_ID_PATTERN = re.compile(r"^[0-9a-f]{16}$")
MARKER_RELPATH = Path("vizzer/RENDER_ID")
RENDER_SOURCE_SUFFIXES = frozenset({".py", ".js", ".css", ".html", ".md", ".txt"})
DERIVED_DIRECTORY_NAMES = frozenset({
    "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache",
})
IGNORED_NAMES = frozenset({".DS_Store", "RENDER_ID"})
IGNORED_SUFFIXES = frozenset({".orig", ".rej", ".bak", ".swp", ".swo", ".log"})
_PROCESS_ID_ATTR = "_vizzer_process_render_id"
_PROCESS_ID_REASON_ATTR = "_vizzer_process_render_id_reason"


class RenderIdError(RuntimeError):
    """The running or installed package could not be identified honestly."""


class Marker(NamedTuple):
    render_id: str


def running_from_archive() -> str | None:
    return getattr(globals().get("__loader__", None), "archive", None)


def package_root() -> Path:
    """Return the source checkout or installed-project root for this process."""
    if running_from_archive():
        raise RenderIdError("an archive has no package directory to inspect")
    package = Path(__file__).resolve().parent
    if package.parent.name == "src":
        return package.parent.parent
    if package.parent.name == "engine" and package.parent.parent.name == "vizzer":
        return package.parents[2]
    raise RenderIdError(f"cannot locate a Vizzer root from {package}")


def _package_dir(root: Path) -> Path:
    root = Path(root)
    candidates = (root / "vizzer/engine/vizzer", root / "src/vizzer")
    present = [candidate for candidate in candidates if candidate.is_dir()]
    if len(present) != 1:
        raise RenderIdError(
            f"expected exactly one Vizzer package below {root}; found {len(present)}"
        )
    return present[0]


def _source_files(package: Path) -> list[Path]:
    result = []
    for path in sorted(package.rglob("*")):
        relative = path.relative_to(package)
        if path.is_symlink():
            raise RenderIdError(
                f"{relative.as_posix()} is a symlink; package identity requires real files"
            )
        if any(part in DERIVED_DIRECTORY_NAMES for part in relative.parts[:-1]):
            continue
        if path.is_dir():
            continue
        if not path.is_file():
            raise RenderIdError(f"{relative.as_posix()} is not a regular file")
        if path.name in IGNORED_NAMES or path.suffix in IGNORED_SUFFIXES:
            continue
        if path.suffix not in RENDER_SOURCE_SUFFIXES:
            raise RenderIdError(
                f"{relative.as_posix()} is unclassified package content; classify its suffix"
            )
        result.append(path)
    if not result:
        raise RenderIdError(f"no Vizzer package source found under {package}")
    return result


def _hash_package(package: Path) -> str:
    digest = hashlib.sha256()
    for path in _source_files(package):
        relative = (Path("vizzer") / path.relative_to(package)).as_posix().encode()
        blob = path.read_bytes().replace(b"\r\n", b"\n")
        digest.update(relative)
        digest.update(b"\0")
        digest.update(str(len(blob)).encode("ascii"))
        digest.update(b"\0")
        digest.update(blob)
    return digest.hexdigest()[:16]


def _archive_render_id() -> str:
    try:
        value = (files(__package__) / "RENDER_ID").read_text(encoding="utf-8").strip()
    except (OSError, UnicodeError, FileNotFoundError) as exc:
        raise RenderIdError("archive has no usable bundled render identity") from exc
    if not RENDER_ID_PATTERN.fullmatch(value):
        raise RenderIdError("archive render identity is malformed")
    return value


def render_id(root: Path | None = None) -> str:
    """Hash package bytes using logical paths that survive vendoring and zipapps."""
    if root is None and running_from_archive():
        return _archive_render_id()
    base = Path(root) if root is not None else package_root()
    return _hash_package(_package_dir(base))


def _stat_key(info: os.stat_result) -> tuple:
    # ctime moves on any write and cannot be set back, so a restored mtime does not hide an edit
    return (info.st_mtime_ns, info.st_ctime_ns, info.st_size, info.st_ino)


def _file_digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


class _PackageWatch:
    """Cheap "have this package's bytes changed since start" check for a long-running process.

    The baseline is each file's digest at capture. A check re-lists the package only when a
    directory's stat changed, and re-reads only files whose (mtime_ns, size, inode) changed;
    any difference from the baseline (content, file set, symlink, unclassified file) means
    changed. Thread-safe.
    """

    def __init__(self, package: Path, render: str) -> None:
        self.package = package
        self.render = render
        self._lock = threading.Lock()
        self._dirs = {}  # type: dict
        self._files = []  # type: list
        self._memo = {}  # type: dict
        self.baseline = self._digests()

    def _list(self) -> None:
        dirs = {}  # stat every directory first: a file added mid-listing leaves these stale
        for root, names, _ in os.walk(self.package):
            names[:] = [n for n in names if n not in DERIVED_DIRECTORY_NAMES]
            dirs[root] = _stat_key(os.lstat(root))
        files = _source_files(self.package)  # raises RenderIdError exactly as the full hash does
        self._files, self._dirs = files, dirs

    def _dirs_unchanged(self) -> bool:
        if not self._dirs:
            return False
        try:
            return all(_stat_key(os.lstat(d)) == key for d, key in self._dirs.items())
        except OSError:
            return False

    def _digests(self) -> dict:
        if not self._dirs_unchanged():
            self._list()
        out = {}
        for path in self._files:
            try:
                key = _stat_key(os.lstat(path))
                held = self._memo.get(path)
                if held is None or held[0] != key:
                    held = (key, _file_digest(path))
                    self._memo[path] = held
            except OSError as exc:
                raise RenderIdError(f"{path} could not be read: {exc}") from exc
            out[path.relative_to(self.package).as_posix()] = held[1]
        return out

    def unchanged(self) -> bool:
        with self._lock:
            return self._digests() == self.baseline


_WATCH = None  # type: _PackageWatch | None


def process_render_id() -> str | None:
    """Fixed identity of this process; later source replacement is a refusal."""
    global _WATCH
    cached = getattr(sys, _PROCESS_ID_ATTR, None)
    if cached is None:
        try:
            base = package_root()
            watch = None
            for _ in range(3):  # the id and the baseline must describe the same bytes
                cached = render_id()
                if running_from_archive():
                    break
                watch = _PackageWatch(_package_dir(base), cached)
                if render_id() == cached:
                    break
                watch = None
            _WATCH = watch
        except RenderIdError as exc:
            setattr(sys, _PROCESS_ID_REASON_ATTR, str(exc))
            return None
        setattr(sys, _PROCESS_ID_ATTR, cached)
    if running_from_archive():
        return cached
    watch = _WATCH
    try:
        if watch is not None and watch.render == cached:
            same = watch.unchanged()
        else:  # identity adopted elsewhere: full re-hash, as before
            same = render_id() == cached
    except RenderIdError as exc:
        setattr(sys, _PROCESS_ID_REASON_ATTR, str(exc))
        return None
    if not same:
        setattr(sys, _PROCESS_ID_REASON_ATTR, "package bytes changed after process start")
        return None
    return cached


def process_render_id_reason() -> str:
    process_render_id()
    return getattr(sys, _PROCESS_ID_REASON_ATTR, "") or "reason unrecorded"


def read_marker(root: Path) -> Marker | None:
    try:
        value = (Path(root) / MARKER_RELPATH).read_text(encoding="utf-8").strip()
    except (OSError, UnicodeError):
        return None
    return Marker(value) if RENDER_ID_PATTERN.fullmatch(value) else None


def write_marker(root: Path, value: str) -> None:
    """Atomically publish the installed identity; never expose a half-write."""
    if not RENDER_ID_PATTERN.fullmatch(value):
        raise RenderIdError("refusing to write a malformed render identity")
    destination = Path(root) / MARKER_RELPATH
    destination.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(
        dir=str(destination.parent), prefix=f".{destination.name}.", suffix=".tmp"
    )
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
            stream.write(f"{value}\n")
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, destination)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise

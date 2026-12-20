"""Project-safe persistence for story references from local session history."""
from __future__ import annotations

import hashlib
import json
import os
import secrets
import sqlite3
import stat
import tempfile
from datetime import datetime, timezone
from pathlib import Path

try:
    import fcntl
except ImportError:  # pragma: no cover - this writer requires POSIX locking
    fcntl = None

from .release_guide import _open_log_folder


DEFAULT_SESSIONS_PATH = "vizzer/session-touches.json"


def _ledger_path(cfg, root: Path) -> Path:
    configured = cfg.get("friction.sessions_path", DEFAULT_SESSIONS_PATH)
    if not isinstance(configured, str) or not configured:
        raise ValueError("friction.sessions_path must be a non-empty string")
    relative = Path(configured)
    if relative.is_absolute() or ".." in relative.parts or not relative.name:
        raise ValueError("friction.sessions_path must stay inside the project")
    project = Path(root).resolve()
    parent = project / relative.parent
    try:
        resolved_parent = parent.resolve()
        resolved_parent.relative_to(project)
    except (OSError, ValueError) as exc:
        raise ValueError("friction.sessions_path must stay inside the project") from exc
    current = project
    for part in relative.parts[:-1]:
        current /= part
        if current.is_symlink():
            raise ValueError("friction.sessions_path may not contain symlinks")
        if current.exists() and not current.is_dir():
            raise ValueError("friction.sessions_path parent must be a directory")
    path = resolved_parent / relative.name
    if path.is_symlink():
        raise ValueError("session touches ledger may not be a symlink")
    return path


def local_session_touches(history) -> list[tuple[str, str, str]]:
    """Return local ``(session id, story id, UTC timestamp)`` references.

    ``history`` normally is ``session_history.History``.  Accepting its database
    path as well lets refresh read an already-existing cache without constructing
    ``History`` (whose constructor intentionally creates the cache directory).
    """
    database = Path(getattr(history, "db", history)).resolve()
    connection = sqlite3.connect(f"{database.as_uri()}?mode=ro", uri=True)
    try:
        rows = connection.execute(
            """SELECT s.id, r.story, e.timestamp
               FROM sessions AS s
               JOIN events AS e ON e.session = s.id
               JOIN event_story_refs AS r ON r.event = e.id
               ORDER BY s.id, r.story, e.timestamp, e.id"""
        ).fetchall()
    finally:
        connection.close()
    result = []
    for session_id, story, timestamp in rows:
        if not isinstance(session_id, str) or not isinstance(story, str):
            continue
        if isinstance(timestamp, bool) or not isinstance(timestamp, (int, float)):
            continue
        try:
            stamp = datetime.fromtimestamp(timestamp, timezone.utc).isoformat().replace(
                "+00:00", "Z"
            )
        except (OverflowError, OSError, ValueError):
            continue
        result.append((session_id, story, stamp))
    return result


def _ledger_text(path: Path, folder_fd: int | None) -> str | None:
    """The ledger's text, opened without following links; ``None`` when absent."""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        if folder_fd is None:
            fd = os.open(path, flags)
        else:
            fd = os.open(path.name, flags, dir_fd=folder_fd)
    except FileNotFoundError:
        return None
    except OSError as exc:
        raise ValueError("session touches ledger must be a regular file") from exc
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise ValueError("session touches ledger must be a regular file")
        chunks = []
        while True:
            chunk = os.read(fd, 1 << 16)
            if not chunk:
                break
            chunks.append(chunk)
    finally:
        os.close(fd)
    try:
        return b"".join(chunks).decode("utf-8")
    except UnicodeError as exc:
        raise ValueError("session touches ledger is unreadable") from exc


def _read_ledger(path: Path, folder_fd: int | None = None) -> dict[str, dict[str, str]]:
    text = _ledger_text(path, folder_fd)
    if text is None:
        return {}
    try:
        payload = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError("session touches ledger is unreadable") from exc
    stories = payload.get("stories") if isinstance(payload, dict) else None
    if not isinstance(payload, dict) or payload.get("schema") != 1 or not isinstance(stories, dict):
        raise ValueError("session touches ledger must be a schema-1 object")
    cleaned: dict[str, dict[str, str]] = {}
    for story, sessions in stories.items():
        if not isinstance(story, str) or not isinstance(sessions, dict):
            raise ValueError("session touches ledger has invalid stories")
        values = {
            session: stamp for session, stamp in sessions.items()
            if isinstance(session, str) and isinstance(stamp, str)
        }
        if len(values) != len(sessions):
            raise ValueError("session touches ledger has invalid session values")
        cleaned[story] = values
    return cleaned


def _atomic_write(path: Path, text: str, folder_fd: int | None = None) -> None:
    """Replace the ledger durably, optionally relative to an open folder."""
    if folder_fd is None:
        path.parent.mkdir(parents=True, exist_ok=True)
        descriptor, name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
        temporary = Path(name)
    else:
        name = f".{path.name}.{secrets.token_hex(16)}"
        descriptor = os.open(
            name,
            os.O_CREAT | os.O_EXCL | os.O_WRONLY | getattr(os, "O_NOFOLLOW", 0),
            0o600,
            dir_fd=folder_fd,
        )
        temporary = None
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        if folder_fd is None:
            os.replace(temporary, path)
            directory_fd = os.open(
                path.parent,
                os.O_RDONLY | getattr(os, "O_DIRECTORY", 0),
            )
            try:
                os.fsync(directory_fd)
            finally:
                os.close(directory_fd)
        else:
            os.replace(name, path.name, src_dir_fd=folder_fd, dst_dir_fd=folder_fd)
            os.fsync(folder_fd)
    except BaseException:
        if folder_fd is None:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
        else:
            try:
                os.unlink(name, dir_fd=folder_fd)
            except FileNotFoundError:
                pass
        raise


def merge_session_touches(cfg, root: Path,
                          touches: list[tuple[str, str, str]]) -> None:
    """Union local touches into the portable, pseudonymous project ledger."""
    if fcntl is None:
        raise OSError("session touches need a POSIX file lock")
    root = Path(root).resolve()
    path = _ledger_path(cfg, root)
    relative = path.relative_to(root)
    folder_fd = _open_log_folder(root, relative.parts[:-1])
    try:
        lock_fd = os.open(
            ".session-touches.lock",
            os.O_CREAT | os.O_RDWR | getattr(os, "O_NOFOLLOW", 0),
            0o600,
            dir_fd=folder_fd,
        )
        try:
            # Closing the descriptor releases the lock, so no explicit unlock
            # is needed and a failed unlock can never leave it held.
            fcntl.flock(lock_fd, fcntl.LOCK_EX)
            stories = _read_ledger(path, folder_fd)
            for session_id, story, stamp in touches:
                if not all(isinstance(value, str) and value for value in (session_id, story, stamp)):
                    continue
                session_hash = hashlib.sha256(session_id.encode("utf-8")).hexdigest()[:16]
                existing = stories.setdefault(story, {}).get(session_hash)
                if existing is None or stamp < existing:
                    stories[story][session_hash] = stamp
            payload = {
                "schema": 1,
                "stories": {
                    story: {session: stories[story][session] for session in sorted(stories[story])}
                    for story in sorted(stories)
                },
            }
            _atomic_write(path, json.dumps(payload, indent=2, sort_keys=True) + "\n", folder_fd)
        finally:
            os.close(lock_fd)
    finally:
        os.close(folder_fd)


def read_session_touches(cfg, root: Path) -> dict[str, dict[str, str]] | None:
    """Read the touch ledger, returning ``None`` when it is unavailable."""
    try:
        path = _ledger_path(cfg, Path(root))
        return _read_ledger(path) if path.exists() else None
    except (OSError, ValueError):
        return None

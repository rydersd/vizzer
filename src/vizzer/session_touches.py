"""Project-safe persistence for story references from local session history."""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import tempfile
from datetime import datetime, timezone
from pathlib import Path


DEFAULT_SESSIONS_PATH = "vizzer/session-touches.json"


def _ledger_path(cfg, root: Path) -> Path:
    configured = cfg.get("friction.sessions_path", DEFAULT_SESSIONS_PATH)
    if not isinstance(configured, str) or not configured:
        raise ValueError("friction.sessions_path must be a non-empty string")
    relative = Path(configured)
    if relative.is_absolute() or ".." in relative.parts:
        raise ValueError("friction.sessions_path must stay inside the project")
    return Path(root) / relative


def local_session_touches(history) -> list[tuple[str, str, str]]:
    """Return local ``(session id, story id, UTC timestamp)`` references.

    ``history`` normally is ``session_history.History``.  Accepting its database
    path as well lets refresh read an already-existing cache without constructing
    ``History`` (whose constructor intentionally creates the cache directory).
    """
    database = Path(getattr(history, "db", history))
    connection = sqlite3.connect(database)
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


def _read_ledger(path: Path) -> dict[str, dict[str, str]]:
    if not path.exists():
        return {}
    if path.is_symlink() or not path.is_file():
        raise ValueError("session touches ledger must be a regular file")
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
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


def _atomic_write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


def merge_session_touches(cfg, root: Path,
                          touches: list[tuple[str, str, str]]) -> None:
    """Union local touches into the portable, pseudonymous project ledger."""
    path = _ledger_path(cfg, Path(root))
    stories = _read_ledger(path)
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
    _atomic_write(path, json.dumps(payload, indent=2, sort_keys=True) + "\n")


def read_session_touches(cfg, root: Path) -> dict[str, dict[str, str]] | None:
    """Read the touch ledger, returning ``None`` when it is unavailable."""
    try:
        path = _ledger_path(cfg, Path(root))
        return _read_ledger(path) if path.exists() else None
    except (OSError, ValueError):
        return None

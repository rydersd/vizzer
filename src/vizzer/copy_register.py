"""Append-only decisions for multi-catalog interface copy.

The register deliberately records decisions rather than a catalog snapshot, so
two branches can retain independent changes with Git's union merge driver.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import secrets

from .config import Config


_EVENT_FIELDS = {"id", "at", "by", "action", "catalog", "key", "basis", "fields"}
_COPY_FIELDS = {"kind", "category", "story", "rule"}
_WATCHER_NAME = re.compile(r"[A-Za-z0-9._-]{1,64}\Z")
_EVENT_ID = re.compile(r"[0-9a-f]{16}\Z")
_SHA256 = re.compile(r"[0-9a-f]{64}\Z")
_CATALOG_ID = re.compile(r"[a-z0-9-]+\Z")
_STAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[.]\d{6}Z\Z")


def _inventory_error_type() -> type[Exception]:
    # Keep one public error type without making copy_inventory import us while
    # it is initializing.
    from .copy_inventory import CopyInventoryError
    return CopyInventoryError


def _inventory_error(message: str) -> Exception:
    return _inventory_error_type()(message)


def _check_value(field: str, value: object, *, allow_null: bool, context: str) -> str | None:
    if value is None and allow_null:
        return None
    if not isinstance(value, str):
        raise _inventory_error(f"{context} {field} must be a string or null")
    if value != value.strip() or not value or "\n" in value or "\r" in value:
        raise _inventory_error(f"{context} {field} must be a trimmed single-line value")
    limit = 500 if field == "rule" else 120
    if len(value) > limit:
        raise _inventory_error(f"{context} {field} is too long")
    if field in {"kind", "category"} and ";" in value:
        raise _inventory_error(f"{context} {field} must not contain ';'")
    if field == "story" and not value.startswith("story:"):
        raise _inventory_error(f"{context} story must start with 'story:'")
    return value


def _register_location(root: Path, cfg: Config, *, create_parent: bool) -> tuple[int | None, str, Path]:
    from .copy_inventory import _open_directory, _relative_path

    relative = _relative_path(cfg.get("interface_copy.register_path"), "copy register path")
    if relative.suffix != ".jsonl":
        raise _inventory_error("copy register path must end in .jsonl")
    folder = _open_directory(root, relative.parts[:-1], "copy register path", create=create_parent,
                             missing_ok=not create_parent)
    return folder, relative.name, relative


def _parse_stamp(value: object, context: str) -> datetime:
    if not isinstance(value, str) or not _STAMP.fullmatch(value):
        raise _inventory_error(f"{context} at must be UTC with microseconds")
    try:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise _inventory_error(f"{context} at must be UTC with microseconds") from exc


def _unique_object(pairs: list[tuple[object, object]]) -> dict:
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate key {key!r}")
        result[key] = value
    return result


def _validate_event(value: object, line: int) -> dict:
    context = f"copy register line {line}"
    if not isinstance(value, dict) or set(value) != _EVENT_FIELDS:
        raise _inventory_error(f"{context} has missing or unknown fields")
    if not isinstance(value["id"], str) or not _EVENT_ID.fullmatch(value["id"]):
        raise _inventory_error(f"{context} id must be 16 lowercase hex characters")
    _parse_stamp(value["at"], context)
    if not isinstance(value["by"], str) or not _WATCHER_NAME.fullmatch(value["by"]):
        raise _inventory_error(f"{context} by is invalid")
    if value["action"] != "set":
        raise _inventory_error(f"{context} action is from a newer Vizzer")
    if not isinstance(value["catalog"], str) or not _CATALOG_ID.fullmatch(value["catalog"]):
        raise _inventory_error(f"{context} catalog is invalid")
    if not isinstance(value["key"], str) or not value["key"]:
        raise _inventory_error(f"{context} key is invalid")
    if not isinstance(value["basis"], str) or not _SHA256.fullmatch(value["basis"]):
        raise _inventory_error(f"{context} basis must be a sha256 hex string")
    fields = value["fields"]
    if not isinstance(fields, dict) or not fields or set(fields) - _COPY_FIELDS:
        raise _inventory_error(f"{context} fields are invalid")
    checked = {}
    for field, field_value in fields.items():
        checked[field] = _check_value(field, field_value, allow_null=True, context=context)
    return {**value, "fields": checked}


def _read_events(folder_fd: int | None, name: str) -> list[dict]:
    if folder_fd is None:
        return []
    from .copy_inventory import _read_regular_file

    try:
        payload = _read_regular_file(folder_fd, name, "copy register")
    except Exception as exc:
        if isinstance(exc, _inventory_error_type()) and isinstance(exc.__cause__, FileNotFoundError):
            return []
        raise
    try:
        text = payload.decode("utf-8")
    except UnicodeError as exc:
        raise _inventory_error("copy register is not UTF-8") from exc
    events: dict[str, dict] = {}
    # Not splitlines(): a key may hold U+2028 and similar, which JSON leaves as is.
    for number, line in enumerate(text.split("\n"), 1):
        if not line.strip():
            continue
        try:
            value = json.loads(line, object_pairs_hook=_unique_object)
        except (ValueError, json.JSONDecodeError) as exc:
            raise _inventory_error(f"copy register line {number} is not valid JSON") from exc
        event = _validate_event(value, number)
        existing = events.get(event["id"])
        if existing is not None and existing != event:
            raise _inventory_error(f"copy register line {number} repeats id {event['id']} with different data")
        events[event["id"]] = event
    return sorted(events.values(), key=lambda event: (event["at"], event["id"]))


def _compiled_rules(cfg: Config) -> list[tuple[dict, dict[str, re.Pattern[str]]]]:
    compiled = []
    for index, rule in enumerate(cfg.data.get("copy_rule", []), 1):
        patterns = {}
        for field in ("note", "text", "key"):
            if field in rule:
                try:
                    patterns[field] = re.compile(rule[field])
                except re.error as exc:  # Config.load normally catches this.
                    from .config import ConfigError
                    raise ConfigError(f"copy_rule #{index} has invalid {field} pattern") from exc
        compiled.append((rule, patterns))
    return compiled


def _rule_values(entry: dict, rules: list[tuple[dict, dict[str, re.Pattern[str]]]]) -> dict[str, str]:
    values: dict[str, str] = {}
    for rule, patterns in rules:
        candidate = {"note": entry.get("note", ""), "text": entry["text"], "key": entry["key"]}
        if all(pattern.search(candidate[field]) for field, pattern in patterns.items()):
            for field in ("kind", "category"):
                if field in rule and field not in values:
                    values[field] = rule[field]
    return values


def fold_copy_fields(root: Path, cfg: Config, entries: list[dict]) -> list[dict]:
    """Apply configured rules and registered decisions to multi-catalog entries."""
    folder_fd, name, _ = _register_location(Path(root), cfg, create_parent=False)
    try:
        events = _read_events(folder_fd, name)
    finally:
        if folder_fd is not None:
            os.close(folder_fd)
    values: dict[tuple[str, str], dict[str, str | None]] = {}
    for event in events:
        target = values.setdefault((event["catalog"], event["key"]), {})
        target.update(event["fields"])
    rules = _compiled_rules(cfg)
    for entry in entries:
        comment = entry.pop("_copy_comment", {})
        matched = _rule_values(entry, rules)
        set_values = values.get((entry["catalog"], entry["key"]), {})
        sources: dict[str, str] = {}
        for field, default in (("kind", "label"), ("category", "uncategorized"), ("rule", "")):
            if field in set_values and set_values[field] is not None:
                entry[field] = set_values[field]
                sources[field] = "set"
            elif field in comment:
                entry[field] = comment[field]
                sources[field] = "comment"
            elif field in matched and field in {"kind", "category"}:
                entry[field] = matched[field]
                sources[field] = "rule"
            else:
                entry[field] = default
                sources[field] = "default"
        if "story" in set_values and set_values["story"] is not None:
            entry["owner"] = set_values["story"]
            sources["owner"] = "set"
        elif comment.get("story"):
            owner = comment["story"]
            entry["owner"] = owner if owner.startswith("story:") else f"story:{owner}"
            sources["owner"] = "comment"
        else:
            entry["owner"] = None
            sources["owner"] = "default"
        entry["sources"] = sources
    return entries


def _check_change(change: object, entries: dict[tuple[str, str], dict], stories: set[str], seen: set[tuple[str, str, str]]) -> tuple[str, str, dict[str, str | None]]:
    if not isinstance(change, dict):
        raise _inventory_error("copy change must be an object")
    if set(change) - {"catalog", "key", *_COPY_FIELDS}:
        unknown = next(iter(set(change) - {"catalog", "key", *_COPY_FIELDS}))
        raise _inventory_error(f"copy change has unknown field {unknown!r}")
    catalog, key = change.get("catalog"), change.get("key")
    if not isinstance(catalog, str) or not _CATALOG_ID.fullmatch(catalog):
        raise _inventory_error(f"copy change catalog {catalog!r} is invalid")
    if not isinstance(key, str) or not key:
        raise _inventory_error(f"copy change key {key!r} is invalid")
    if (catalog, key) not in entries:
        label = catalog if catalog not in {item[0] for item in entries} else key
        raise _inventory_error(f"copy change names unknown catalog or key {label!r}")
    updates = {field: change[field] for field in _COPY_FIELDS if field in change}
    if not updates:
        raise _inventory_error(f"copy change {catalog}/{key} has no fields")
    checked = {}
    for field, value in updates.items():
        if field == "story" and isinstance(value, str) and value and not value.startswith("story:"):
            value = f"story:{value}"
        checked[field] = _check_value(field, value, allow_null=True, context=f"copy change {catalog}/{key}")
        if field == "story" and checked[field] is not None:
            story = checked[field]
            if story not in stories:
                raise _inventory_error(f"copy change {catalog}/{key} names unknown Story {story}")
            checked[field] = story
        for duplicate in [(catalog, key, field)]:
            if duplicate in seen:
                raise _inventory_error(f"copy change repeats {catalog}/{key} field {field}")
            seen.add(duplicate)
    return catalog, key, checked


def _write_bytes(folder_fd: int, name: str, payload: bytes) -> None:
    from .copy_inventory import _create_temporary

    descriptor, temporary = _create_temporary(folder_fd, name)
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, name, src_dir_fd=folder_fd, dst_dir_fd=folder_fd)
        os.fsync(folder_fd)
    except BaseException:
        try:
            os.unlink(temporary, dir_fd=folder_fd)
        except FileNotFoundError:
            pass
        raise


def _ensure_line(folder_fd: int, name: str, line: str) -> None:
    from .copy_inventory import _read_regular_file

    try:
        current = _read_regular_file(folder_fd, name, name).decode("utf-8")
    except Exception as exc:
        if isinstance(exc, _inventory_error_type()) and isinstance(exc.__cause__, FileNotFoundError):
            current = ""
        else:
            raise
    if line not in current.splitlines():
        separator = "" if not current or current.endswith("\n") else "\n"
        _write_bytes(folder_fd, name, f"{current}{separator}{line}\n".encode("utf-8"))


def set_copy_fields(root: Path, changes: list[object], *, by: str) -> dict[str, int]:
    """Validate and atomically append one all-or-nothing decision batch."""
    from .copy_inventory import _confirmation_lock, _read_catalogs, _read_regular_file, _story_sources

    root = Path(root)
    cfg = Config.load(root)
    if not cfg.data.get("copy_catalog", []):
        raise _inventory_error("copy set requires copy_catalog")
    if not isinstance(changes, list) or not changes:
        raise _inventory_error("copy set needs a non-empty batch")
    if not isinstance(by, str) or not _WATCHER_NAME.fullmatch(by):
        raise _inventory_error("copy set by must match [A-Za-z0-9._-]{1,64}")
    folder_fd, name, relative = _register_location(root, cfg, create_parent=True)
    assert folder_fd is not None
    try:
        with _confirmation_lock(folder_fd, name):
            # Re-read both sources and the register under the writer lock.  An
            # invalid existing register therefore remains byte-for-byte intact.
            entries, _, _, _, _ = _read_catalogs(root, cfg)
            known = {(entry["catalog"], entry["key"]): entry for entry in entries}
            stories = set(_story_sources(root, cfg))
            seen: set[tuple[str, str, str]] = set()
            checked = [_check_change(change, known, stories, seen) for change in changes]
            events = _read_events(folder_fd, name)
            try:
                existing = _read_regular_file(folder_fd, name, "copy register")
            except Exception as exc:
                if isinstance(exc, _inventory_error_type()) and isinstance(exc.__cause__, FileNotFoundError):
                    existing = b""
                else:
                    raise
            if not events:
                _ensure_line(folder_fd, ".gitattributes", f"{relative.name} merge=union")
            _ensure_line(folder_fd, ".gitignore", f".{name}.lock")
            last = max((_parse_stamp(event["at"], "copy register") for event in events), default=None)
            now = datetime.now(timezone.utc)
            start = now if last is None or now > last else last + timedelta(microseconds=1)
            additions = []
            for offset, (catalog, key, fields) in enumerate(checked):
                event = {
                    "id": secrets.token_hex(8),
                    "at": (start + timedelta(microseconds=offset)).strftime("%Y-%m-%dT%H:%M:%S.%fZ"),
                    "by": by,
                    "action": "set",
                    "catalog": catalog,
                    "key": key,
                    "basis": hashlib.sha256(known[(catalog, key)]["text"].encode("utf-8")).hexdigest(),
                    "fields": fields,
                }
                additions.append(json.dumps(event, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8"))
            prefix = existing if not existing or existing.endswith(b"\n") else existing + b"\n"
            _write_bytes(folder_fd, name, prefix + b"".join(line + b"\n" for line in additions))
    finally:
        os.close(folder_fd)
    return {"changed": len(checked)}

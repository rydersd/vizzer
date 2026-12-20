"""Read and confirm project-local interface-copy inventory baselines."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import tempfile

from .config import Config


SCHEMA = 1


class CopyInventoryError(ValueError):
    """A configured catalog or confirmation ledger is unsafe or invalid."""


def _project_path(root: Path, configured: object, label: str, *, create_parent: bool = False) -> Path:
    """Return a project-local path without accepting a symlinked component."""
    if not isinstance(configured, str) or not configured.strip():
        raise CopyInventoryError(f"{label} must be a non-empty project-relative path")
    relative = Path(configured)
    if relative.is_absolute() or ".." in relative.parts:
        raise CopyInventoryError(f"{label} must stay inside the project")
    project_root = root.resolve()
    candidate = project_root / relative
    current = project_root
    for part in relative.parts:
        current = current / part
        if current.is_symlink():
            raise CopyInventoryError(f"{label} must not traverse a symlink")
    if create_parent:
        candidate.parent.mkdir(parents=True, exist_ok=True)
        current = project_root
        for part in relative.parts[:-1]:
            current = current / part
            if current.is_symlink():
                raise CopyInventoryError(f"{label} must not traverse a symlink")
    try:
        candidate.resolve().relative_to(project_root)
    except (OSError, ValueError) as exc:
        raise CopyInventoryError(f"{label} must stay inside the project") from exc
    return candidate


def _entry_fields(comment: object) -> dict[str, str]:
    fields: dict[str, str] = {}
    if not isinstance(comment, str):
        return fields
    for part in comment.split(";"):
        key, separator, value = part.partition(":")
        if separator and key.strip():
            fields[key.strip()] = value.strip()
    return fields


def _entry_text(record: object, language: object) -> str:
    if not isinstance(record, dict) or not isinstance(language, str):
        return ""
    localizations = record.get("localizations")
    if not isinstance(localizations, dict):
        return ""
    localized = localizations.get(language)
    if not isinstance(localized, dict):
        return ""
    unit = localized.get("stringUnit")
    value = unit.get("value") if isinstance(unit, dict) else None
    return value if isinstance(value, str) else ""


def _read_catalog(root: Path, cfg: Config) -> list[dict]:
    path = _project_path(root, cfg.get("interface_copy.catalog_path"), "catalog path")
    if not path.is_file() or path.is_symlink():
        raise CopyInventoryError("catalog path must be a regular file, not a symlink")
    try:
        catalog = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise CopyInventoryError(f"could not read xcstrings catalog: {exc}") from exc
    if not isinstance(catalog, dict) or not isinstance(catalog.get("strings"), dict):
        raise CopyInventoryError("xcstrings catalog must contain a strings object")
    language = catalog.get("sourceLanguage")
    entries: list[dict] = []
    for key, record in catalog["strings"].items():
        if not isinstance(key, str):
            continue
        fields = _entry_fields(record.get("comment") if isinstance(record, dict) else None)
        owner_value = fields.get("story", "")
        owner = None
        if owner_value:
            owner = owner_value if owner_value.startswith("story:") else f"story:{owner_value}"
        entries.append({
            "key": key,
            "text": _entry_text(record, language),
            "kind": fields.get("kind", "label"),
            "category": fields.get("category", "uncategorized"),
            "owner": owner,
            "rule": fields.get("rule", ""),
        })
    return sorted(entries, key=lambda entry: entry["key"])


def _confirmation_path(root: Path, cfg: Config, *, create_parent: bool = False) -> Path:
    path = _project_path(
        root, cfg.get("interface_copy.confirmation_ledger_path"),
        "confirmation ledger path", create_parent=create_parent,
    )
    if path.is_symlink():
        raise CopyInventoryError("confirmation ledger must be a regular file, not a symlink")
    return path


def _read_ledger(path: Path) -> dict:
    if not path.exists():
        return {"schema": SCHEMA, "confirmations": {}}
    if not path.is_file() or path.is_symlink():
        raise CopyInventoryError("confirmation ledger must be a regular file, not a symlink")
    try:
        ledger = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise CopyInventoryError(f"could not read confirmation ledger: {exc}") from exc
    if (not isinstance(ledger, dict) or ledger.get("schema") != SCHEMA
            or not isinstance(ledger.get("confirmations"), dict)):
        raise CopyInventoryError("confirmation ledger must be schema-1 JSON")
    return ledger


def _story_sources(root: Path, cfg: Config) -> dict[str, Path]:
    # Use the exact graph construction route the CLI uses; its source metadata
    # remains the authority for Story ids and locations.
    from .cli import _build, _resolve_item_source

    graph = _build(cfg, root)
    sources: dict[str, Path] = {}
    for item in graph.items:
        if not item.id.startswith("story:"):
            continue
        candidate, _ = _resolve_item_source(root, graph, item.id)
        if candidate is not None and not candidate.is_symlink():
            sources[item.id] = candidate
    return sources


def _copy_hash(entries: list[dict]) -> str:
    records = [{field: entry[field] for field in (
        "key", "text", "kind", "category", "owner", "rule",
    )} for entry in entries]
    encoded = json.dumps(records, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _write_ledger(path: Path, ledger: dict) -> None:
    payload = json.dumps(ledger, indent=2, sort_keys=True) + "\n"
    descriptor, temporary_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    temporary = Path(temporary_name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
        try:
            directory_fd = os.open(path.parent, os.O_RDONLY)
        except OSError:  # Windows cannot open a directory this way.
            directory_fd = None
        if directory_fd is not None:
            try:
                os.fsync(directory_fd)
            finally:
                os.close(directory_fd)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


def read_interface_copy(root: Path) -> dict:
    """Read configured interface copy and compare it with confirmation baselines."""
    root = Path(root)
    cfg = Config.load(root)
    if cfg.get("interface_copy.adapter", "") == "":
        return {"available": False, "entries": [], "stories": {}}
    if cfg.get("interface_copy.adapter") != "xcstrings":
        raise CopyInventoryError("unsupported interface-copy adapter")
    entries = _read_catalog(root, cfg)
    ledger = _read_ledger(_confirmation_path(root, cfg))
    sources = _story_sources(root, cfg)
    owned: dict[str, list[dict]] = {}
    for entry in entries:
        if entry["owner"] is not None:
            owned.setdefault(entry["owner"], []).append(entry)
    stories: dict[str, dict] = {}
    for owner, owner_entries in owned.items():
        baseline = ledger["confirmations"].get(owner)
        if not isinstance(baseline, dict):
            baseline = None
        source = sources.get(owner)
        story_changed = bool(
            baseline is not None and source is not None
            and baseline.get("story_sha256") != hashlib.sha256(source.read_bytes()).hexdigest()
        )
        copy_changed = bool(
            baseline is not None
            and baseline.get("copy_sha256") != _copy_hash(owner_entries)
        )
        stories[owner] = {"copyChanged": copy_changed}
        for entry in owner_entries:
            entry["storyChanged"] = story_changed
    for entry in entries:
        entry.setdefault("storyChanged", False)
    return {"available": True, "entries": entries, "stories": stories}


def confirm_interface_copy(root: Path, story_id: str) -> None:
    """Atomically confirm one Story's current source and owned copy."""
    root = Path(root)
    cfg = Config.load(root)
    if cfg.get("interface_copy.adapter") != "xcstrings":
        raise CopyInventoryError("interface-copy adapter is unavailable")
    entries = _read_catalog(root, cfg)
    owner_entries = [entry for entry in entries if entry["owner"] == story_id]
    if not owner_entries:
        raise CopyInventoryError(f"no interface copy is owned by {story_id}")
    source = _story_sources(root, cfg).get(story_id)
    if source is None:
        raise CopyInventoryError(f"Story {story_id} has no source file")
    path = _confirmation_path(root, cfg, create_parent=True)
    ledger = _read_ledger(path)
    ledger["confirmations"][story_id] = {
        "story_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "copy_sha256": _copy_hash(owner_entries),
    }
    _write_ledger(path, ledger)

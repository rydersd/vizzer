"""Read and confirm project-local interface-copy inventory baselines."""
from __future__ import annotations

from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import stat
import time
import secrets

try:
    import fcntl
except ImportError:  # pragma: no cover - confirmation needs a POSIX lock
    fcntl = None

from .config import Config


SCHEMA = 1
_METADATA_FIELDS = {"story", "kind", "category", "rule"}


class CopyInventoryError(ValueError):
    """A configured catalog or confirmation ledger is unsafe or invalid."""


def _relative_path(configured: object, label: str) -> Path:
    """Validate a non-empty project-relative file path before opening it."""
    if not isinstance(configured, str) or not configured.strip():
        raise CopyInventoryError(f"{label} must be a non-empty project-relative path")
    relative = Path(configured)
    if relative.is_absolute() or ".." in relative.parts or not relative.name:
        raise CopyInventoryError(f"{label} must stay inside the project")
    return relative


def _open_directory(root: Path, parts: tuple[str, ...], label: str, *, create: bool,
                    missing_ok: bool = False) -> int | None:
    """Open project-relative directories component-by-component without links."""
    flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
    try:
        directory_fd = os.open(Path(root).resolve(), flags)
    except OSError as exc:
        raise CopyInventoryError(f"{label} project root is unavailable: {exc}") from exc
    try:
        for part in parts:
            if create:
                try:
                    os.mkdir(part, 0o755, dir_fd=directory_fd)
                except FileExistsError:
                    pass
                except OSError as exc:
                    raise CopyInventoryError(f"{label} directory {part!r} cannot be created: {exc}") from exc
            try:
                child_fd = os.open(part, flags, dir_fd=directory_fd)
            except FileNotFoundError:
                if missing_ok:
                    os.close(directory_fd)
                    return None
                raise CopyInventoryError(f"{label} directory {part!r} is unavailable") from None
            except OSError as exc:
                raise CopyInventoryError(
                    f"{label} directory {part!r} must not be a symlink or a file"
                ) from exc
            os.close(directory_fd)
            directory_fd = child_fd
        return directory_fd
    except BaseException:
        try:
            os.close(directory_fd)
        except OSError:
            pass
        raise


def _read_regular_file(folder_fd: int, name: str, label: str) -> bytes:
    """Read a regular file relative to an already trusted directory handle."""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        descriptor = os.open(name, flags, dir_fd=folder_fd)
    except OSError as exc:
        raise CopyInventoryError(f"{label} must be a regular file, not a symlink") from exc
    try:
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            raise CopyInventoryError(f"{label} must be a regular file, not a symlink")
        chunks = []
        while True:
            chunk = os.read(descriptor, 1 << 16)
            if not chunk:
                return b"".join(chunks)
            chunks.append(chunk)
    finally:
        os.close(descriptor)


def _entry_fields(catalog_key: str, comment: object) -> dict[str, str]:
    """Parse strict metadata, reserving the remaining comment for ``rule``."""
    fields: dict[str, str] = {}
    if not isinstance(comment, str):
        return fields
    parts = comment.split(";")
    for index, part in enumerate(parts):
        raw = part.strip()
        if not raw:
            continue
        field, separator, value = raw.partition(":")
        field = field.strip()
        if not separator or not field:
            raise CopyInventoryError(
                f"catalog entry {catalog_key!r} has unknown metadata field {field or raw!r}"
            )
        if field not in _METADATA_FIELDS:
            raise CopyInventoryError(
                f"catalog entry {catalog_key!r} has unknown metadata field {field!r}"
            )
        if field in fields:
            raise CopyInventoryError(
                f"catalog entry {catalog_key!r} has duplicate metadata field {field!r}"
            )
        if field == "rule":
            fields[field] = ";".join([value, *parts[index + 1:]]).strip()
            return fields
        fields[field] = value.strip()
    return fields


def _unit_text(value: object) -> str | None:
    unit = value.get("stringUnit") if isinstance(value, dict) else None
    text = unit.get("value") if isinstance(unit, dict) else None
    return text if isinstance(text, str) and text.strip() else None


def _entry_text(catalog_key: str, record: object, language: object) -> tuple[str, list[str] | None]:
    """Select usable source-language copy, including deterministic variations."""
    localized = None
    if isinstance(record, dict) and isinstance(language, str):
        localizations = record.get("localizations")
        if isinstance(localizations, dict):
            localized = localizations.get(language)
    if not isinstance(localized, dict):
        raise CopyInventoryError(f"catalog entry {catalog_key!r} has no usable source-language text")

    variations = localized.get("variations")
    if isinstance(variations, dict):
        if isinstance(variations.get("plural"), dict):
            forms = variations["plural"]
            selected = forms.get("other")
        elif isinstance(variations.get("device"), dict):
            forms = variations["device"]
            keys = sorted(key for key in forms if isinstance(key, str))
            selected = forms[keys[0]] if keys else None
        else:
            forms = {}
            selected = None
        variants = sorted(key for key in forms if isinstance(key, str))
        text = _unit_text(selected)
        if text is None:
            raise CopyInventoryError(f"catalog entry {catalog_key!r} has no usable source-language text")
        return text, variants

    text = _unit_text(localized)
    if text is None:
        raise CopyInventoryError(f"catalog entry {catalog_key!r} has no usable source-language text")
    return text, None


def _read_catalog(root: Path, cfg: Config) -> list[dict]:
    relative = _relative_path(cfg.get("interface_copy.catalog_path"), "catalog path")
    folder_fd = _open_directory(root, relative.parts[:-1], "catalog path", create=False)
    assert folder_fd is not None
    try:
        try:
            payload = _read_regular_file(folder_fd, relative.name, "catalog path")
            catalog = json.loads(payload.decode("utf-8"))
        except (UnicodeError, json.JSONDecodeError) as exc:
            raise CopyInventoryError(f"could not read xcstrings catalog: {exc}") from exc
    finally:
        os.close(folder_fd)
    if not isinstance(catalog, dict) or not isinstance(catalog.get("strings"), dict):
        raise CopyInventoryError("xcstrings catalog must contain a strings object")
    language = catalog.get("sourceLanguage")
    entries: list[dict] = []
    for key, record in catalog["strings"].items():
        if not isinstance(key, str):
            continue
        fields = _entry_fields(key, record.get("comment") if isinstance(record, dict) else None)
        text, variants = _entry_text(key, record, language)
        owner_value = fields.get("story", "")
        owner = None
        if owner_value:
            owner = owner_value if owner_value.startswith("story:") else f"story:{owner_value}"
        entry = {
            "key": key,
            "text": text,
            "kind": fields.get("kind", "label"),
            "category": fields.get("category", "uncategorized"),
            "owner": owner,
            "rule": fields.get("rule", ""),
        }
        if variants is not None:
            entry["variants"] = variants
        entries.append(entry)
    return sorted(entries, key=lambda entry: entry["key"])


def _ledger_location(root: Path, cfg: Config, *, create_parent: bool) -> tuple[int | None, str]:
    relative = _relative_path(
        cfg.get("interface_copy.confirmation_ledger_path"), "confirmation ledger path"
    )
    return (
        _open_directory(root, relative.parts[:-1], "confirmation ledger path", create=create_parent,
                        missing_ok=not create_parent),
        relative.name,
    )


def _read_ledger(folder_fd: int | None, name: str) -> dict:
    if folder_fd is None:
        return {"schema": SCHEMA, "confirmations": {}}
    try:
        data = _read_regular_file(folder_fd, name, "confirmation ledger")
    except CopyInventoryError as exc:
        if isinstance(exc.__cause__, FileNotFoundError):
            return {"schema": SCHEMA, "confirmations": {}}
        raise
    try:
        ledger = json.loads(data.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise CopyInventoryError(f"could not read confirmation ledger: {exc}") from exc
    if (not isinstance(ledger, dict) or ledger.get("schema") != SCHEMA
            or not isinstance(ledger.get("confirmations"), dict)):
        raise CopyInventoryError("confirmation ledger must be schema-1 JSON")
    return ledger


def _story_sources(root: Path, cfg: Config) -> dict[str, Path]:
    """Resolve Story sources from the configured spec-tree adapter only."""
    from .adapters import spec_tree

    sources: dict[str, Path] = {}
    for item in spec_tree.scan(cfg, root).items:
        if not item.id.startswith("story:") or item.source.get("adapter") != "spec_tree":
            continue
        raw_path = item.source.get("path")
        if not isinstance(raw_path, str):
            continue
        relative = Path(raw_path)
        if relative.is_absolute() or ".." in relative.parts:
            continue
        candidate = Path(root) / relative
        if candidate.is_file() and not candidate.is_symlink():
            sources[item.id] = candidate
    return sources


def _story_sha256(root: Path, source: Path) -> str:
    """Hash a Story through descriptors so no component can be swapped for a link."""
    relative = source.relative_to(root)
    folder_fd = _open_directory(root, relative.parts[:-1], "Story source", create=False)
    try:
        data = _read_regular_file(folder_fd, relative.name, "Story source")
    finally:
        os.close(folder_fd)
    return hashlib.sha256(data).hexdigest()


def _copy_hash(entries: list[dict]) -> str:
    records = []
    for entry in entries:
        record = {field: entry[field] for field in (
            "key", "text", "kind", "category", "owner", "rule",
        )}
        if "variants" in entry:
            record["variants"] = entry["variants"]
        records.append(record)
    encoded = json.dumps(records, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _create_temporary(folder_fd: int, name: str) -> tuple[int, str]:
    """Create an exclusive temporary file inside the trusted directory descriptor."""
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0)
    for _ in range(100):
        temporary_name = f".{name}.{secrets.token_hex(8)}"
        try:
            return os.open(temporary_name, flags, 0o644, dir_fd=folder_fd), temporary_name
        except FileExistsError:
            continue
    raise CopyInventoryError("confirmation ledger directory cannot create a safe temporary file")


def _write_ledger(folder_fd: int, name: str, ledger: dict) -> None:
    """Replace a ledger using only the trusted directory descriptor."""
    payload = json.dumps(ledger, indent=2, sort_keys=True) + "\n"
    descriptor, temporary_name = _create_temporary(folder_fd, name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary_name, name, src_dir_fd=folder_fd, dst_dir_fd=folder_fd)
        os.fsync(folder_fd)
    except BaseException:
        try:
            os.unlink(temporary_name, dir_fd=folder_fd)
        except FileNotFoundError:
            pass
        raise


@contextmanager
def _confirmation_lock(folder_fd: int, name: str):
    """Serialize complete confirmation read-modify-write operations."""
    if fcntl is None:
        raise OSError("interface-copy confirmation needs a POSIX file lock")
    # Darwin can report ENOENT when two processes create the same name at once;
    # the directory descriptor is trusted, so a bounded retry is safe.
    for attempt in range(20):
        try:
            descriptor = os.open(
                f".{name}.lock", os.O_CREAT | os.O_RDWR | getattr(os, "O_NOFOLLOW", 0), 0o600,
                dir_fd=folder_fd,
            )
            break
        except FileNotFoundError:
            if attempt == 19:
                raise
            time.sleep(0.005)
    try:
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            raise CopyInventoryError("confirmation ledger lock must be a regular file")
        fcntl.flock(descriptor, fcntl.LOCK_EX)
        yield
    finally:
        os.close(descriptor)


def read_interface_copy(root: Path) -> dict:
    """Read configured interface copy and compare it with confirmation baselines."""
    root = Path(root)
    cfg = Config.load(root)
    if cfg.get("interface_copy.adapter", "") == "":
        return {"available": False, "entries": [], "stories": {}}
    if cfg.get("interface_copy.adapter") != "xcstrings":
        raise CopyInventoryError("unsupported interface-copy adapter")
    entries = _read_catalog(root, cfg)
    folder_fd, name = _ledger_location(root, cfg, create_parent=False)
    try:
        ledger = _read_ledger(folder_fd, name)
    finally:
        if folder_fd is not None:
            os.close(folder_fd)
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
            and baseline.get("story_sha256") != _story_sha256(root, source)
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
    folder_fd, name = _ledger_location(root, cfg, create_parent=True)
    assert folder_fd is not None
    try:
        with _confirmation_lock(folder_fd, name):
            entries = _read_catalog(root, cfg)
            owner_entries = [entry for entry in entries if entry["owner"] == story_id]
            if not owner_entries:
                raise CopyInventoryError(f"no interface copy is owned by {story_id}")
            source = _story_sources(root, cfg).get(story_id)
            if source is None:
                raise CopyInventoryError(f"Story {story_id} has no source file")
            ledger = _read_ledger(folder_fd, name)
            ledger["confirmations"][story_id] = {
                "story_sha256": _story_sha256(root, source),
                "copy_sha256": _copy_hash(owner_entries),
            }
            _write_ledger(folder_fd, name, ledger)
    finally:
        os.close(folder_fd)

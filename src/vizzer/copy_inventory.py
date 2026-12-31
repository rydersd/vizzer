"""Read and confirm project-local interface-copy inventory baselines."""
from __future__ import annotations

from collections import OrderedDict
from contextlib import contextmanager
from copy import deepcopy
from threading import Lock
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import time
import secrets

try:
    import fcntl
except ImportError:  # pragma: no cover - confirmation needs a POSIX lock
    fcntl = None

from .config import Config, ConfigError, is_automated_reviewer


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


@contextmanager
def _regular_file(folder_fd: int, name: str, label: str):
    """Open a regular file relative to an already trusted directory handle."""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        descriptor = os.open(name, flags, dir_fd=folder_fd)
    except OSError as exc:
        raise CopyInventoryError(f"{label} must be a regular file, not a symlink") from exc
    try:
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            raise CopyInventoryError(f"{label} must be a regular file, not a symlink")
        yield descriptor
    finally:
        os.close(descriptor)


def _read_regular_file(folder_fd: int, name: str, label: str) -> bytes:
    with _regular_file(folder_fd, name, label) as descriptor:
        with os.fdopen(descriptor, "rb", closefd=False) as handle:
            return handle.read()


def _entry_fields(catalog_key: str, comment: object) -> tuple[dict[str, str], str]:
    """Parse strict metadata, reserving the remaining comment for ``rule``."""
    fields: dict[str, str] = {}
    if not isinstance(comment, str):
        return fields, ""
    first_field = comment.partition(":")[0].strip()
    if first_field not in _METADATA_FIELDS:
        return fields, comment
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
            return fields, ""
        fields[field] = value.strip()
    return fields, ""


def _unit(value: object) -> dict[str, str] | None:
    unit = value.get("stringUnit") if isinstance(value, dict) else None
    text = unit.get("value") if isinstance(unit, dict) else None
    if not isinstance(text, str) or not text.strip():
        return None
    state = unit.get("state", "")
    return {"text": text, "state": state if isinstance(state, str) else ""}


def _forms(localized: object, prefix: str = "") -> dict[str, dict[str, str]]:
    """Flatten the catalog's device/plural variation tree without losing forms."""
    direct = _unit(localized)
    if direct is not None:
        return {prefix: direct}
    variations = localized.get("variations") if isinstance(localized, dict) else None
    if not isinstance(variations, dict):
        return {}
    found: dict[str, dict[str, str]] = {}
    for variation in ("device", "plural"):
        options = variations.get(variation)
        if not isinstance(options, dict):
            continue
        for name in sorted(key for key in options if isinstance(key, str)):
            child_prefix = f"{prefix}.{name}" if prefix else name
            found.update(_forms(options[name], child_prefix))
    return found


def _selected_form(localized: object, prefix: str = "") -> tuple[str, dict[str, str]] | None:
    """Mirror the shipped source-text choice: first device and plural other."""
    direct = _unit(localized)
    if direct is not None:
        return prefix, direct
    variations = localized.get("variations") if isinstance(localized, dict) else None
    if not isinstance(variations, dict):
        return None
    plural = variations.get("plural")
    if isinstance(plural, dict):
        child = plural.get("other")
        if child is not None:
            return _selected_form(child, f"{prefix}.other" if prefix else "other")
        return None
    device = variations.get("device")
    if isinstance(device, dict):
        names = sorted(name for name in device if isinstance(name, str))
        if names:
            name = names[0]
            return _selected_form(device[name], f"{prefix}.{name}" if prefix else name)
    return None


def _entry_text(catalog_key: str, record: object, language: object) -> tuple[str, list[str] | None]:
    """Select usable source-language copy, including deterministic variations."""
    localized = None
    if isinstance(record, dict) and isinstance(language, str):
        localizations = record.get("localizations")
        if isinstance(localizations, dict):
            localized = localizations.get(language)
    if not isinstance(localized, dict):
        raise CopyInventoryError(f"catalog entry {catalog_key!r} has no usable source-language text")

    selected = _selected_form(localized)
    if selected is None:
        raise CopyInventoryError(f"catalog entry {catalog_key!r} has no usable source-language text")
    _, unit = selected
    forms = _forms(localized)
    return unit["text"], sorted(name for name in forms if name) or None


# Cache only the normalized catalog, never project settings, decisions or
# confirmation flags. Every caller owns its entire mutable tree.
_CATALOG_CACHE = OrderedDict()
_CACHE_LOCK = Lock()


def _cached_entries(identity, load, catalog_id, label):
    key = (identity, catalog_id is not None)
    with _CACHE_LOCK:
        parsed = _CATALOG_CACHE.get(key)
        if parsed is not None:
            _CATALOG_CACHE.move_to_end(key)
    if parsed is None:
        try:
            catalog = json.loads(load())
        except (UnicodeError, json.JSONDecodeError) as exc:
            raise CopyInventoryError(f"could not read xcstrings catalog {label}: {exc}") from exc
        if not isinstance(catalog, dict) or not isinstance(catalog.get("strings"), dict):
            raise CopyInventoryError(f"{label} must contain a strings object")
        parsed = _catalog_entries(catalog, catalog_id)
        with _CACHE_LOCK:
            _CATALOG_CACHE[key] = parsed
            if len(_CATALOG_CACHE) > 8:
                _CATALOG_CACHE.popitem(last=False)
    entries, languages, source = deepcopy(parsed)
    if catalog_id is not None:
        for entry in entries:
            entry["catalog"] = catalog_id
    return entries, languages, source


def _read_worktree_catalog(root: Path, relative: Path, label: str, catalog_id: str | None):
    folder_fd = _open_directory(root, relative.parts[:-1], label, create=False)
    assert folder_fd is not None
    try:
        with _regular_file(folder_fd, relative.name, label) as descriptor:
            info = os.fstat(descriptor)
            identity = (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)
            with os.fdopen(descriptor, "rb", closefd=False) as handle:
                return _cached_entries(identity, handle.read, catalog_id, label)
    finally:
        os.close(folder_fd)


def _git(root: Path, args: list[str], error: str) -> str:
    try:
        result = subprocess.run(["git", "-C", str(root), *args], capture_output=True,
                                encoding="utf-8", timeout=10, check=False)
    except (OSError, subprocess.SubprocessError, UnicodeError) as exc:
        raise CopyInventoryError(error) from exc
    if result.returncode:
        raise CopyInventoryError(error)
    return result.stdout


def _reference(root: Path, ref: str) -> dict[str, str]:
    commit = _git(root, ["rev-parse", "--verify", "--quiet", "--end-of-options", f"{ref}^{{commit}}"],
                  f"could not resolve interface-copy ref {ref!r}").strip()
    date = _git(root, ["show", "-s", "--format=%cI", commit],
                f"could not read interface-copy ref {ref!r}").strip()
    return {"name": ref, "commit": commit, "date": date}


def _read_ref_catalog(root: Path, relative: Path, ref: dict, label: str, catalog_id: str | None):
    error = f"could not read {label} from ref {ref['name']!r}"
    tree = _git(root, ["--literal-pathspecs", "ls-tree", ref["commit"], "--", relative.as_posix()], error)
    fields = tree.partition("\t")[0].split()
    if len(fields) != 3 or fields[0] not in {"100644", "100755"}:
        raise CopyInventoryError(f"{label} in ref {ref['name']!r} must be a regular file")
    blob = fields[2]
    return _cached_entries(blob, lambda: _git(root, ["cat-file", "blob", blob], error), catalog_id, label)


def _catalog_entries(catalog: dict, catalog_id: str | None = None) -> tuple[list[dict], set[str], str]:
    language = catalog.get("sourceLanguage")
    if not isinstance(language, str) or not language:
        raise CopyInventoryError("xcstrings catalog has no source language")
    entries: list[dict] = []
    found_languages = set()
    for key, record in catalog["strings"].items():
        if not isinstance(key, str):
            continue
        fields, note = _entry_fields(key, record.get("comment") if isinstance(record, dict) else None)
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
        if catalog_id is not None:
            # The public values are folded with the register after every catalog
            # is read.  Retain only the comment authority until then.
            entry["_copy_comment"] = fields
            localizations = record.get("localizations") if isinstance(record, dict) else None
            localized_languages = localizations if isinstance(localizations, dict) else {}
            found_languages.update(code for code in localized_languages if isinstance(code, str))
            entry["catalog"] = catalog_id
            entry["note"] = note
            translations: dict[str, dict] = {}
            for code, localized in localized_languages.items():
                if not isinstance(code, str):
                    continue
                selected = _selected_form(localized)
                forms = _forms(localized)
                if not forms:
                    continue
                unit = selected[1] if selected else next(iter(forms.values()))
                if code == language and variants:
                    # A device may itself be named "other". Distinguish it
                    # from a plural suffix before flattening loses that fact.
                    devices = localized.get("variations", {}).get("device")
                    if isinstance(devices, dict):
                        direct = [name for name in forms if name in devices]
                        if direct:
                            entry["deviceForms"] = direct
                language_entry: dict[str, object] = {"text": unit["text"], "state": unit["state"]}
                if forms and any(form for form in forms):
                    language_entry["forms"] = {name: forms[name] for name in sorted(forms) if name}
                translations[code] = language_entry
            entry["languages"] = translations
            should_translate = record.get("shouldTranslate", True) if isinstance(record, dict) else True
            entry["_should_translate"] = should_translate is not False
        elif note:
            entry["note"] = note
        entries.append(entry)
    return sorted(entries, key=lambda entry: entry["key"]), found_languages, language


def _catalog_specs(cfg: Config) -> list[dict[str, str]]:
    configured = cfg.data.get("copy_catalog", [])
    if configured:
        return [{"id": item["id"], "title": item["title"], "path": item["path"]} for item in configured]
    return [{"id": "", "title": "", "path": cfg.get("interface_copy.catalog_path")}]


def _catalog_snapshot(root: Path, cfg: Config) -> tuple[list[dict], list[dict], list[str], str, dict | None]:
    specs = _catalog_specs(cfg)
    multiple = bool(cfg.data.get("copy_catalog", []))
    ref_name = cfg.get("interface_copy.ref", "")
    ref = _reference(root, ref_name) if ref_name else None
    entries: list[dict] = []
    all_languages = set(cfg.get("interface_copy.languages", []))
    source_language = ""
    for spec in specs:
        relative = _relative_path(spec["path"], "catalog path")
        label = f"catalog {spec['title'] or relative.as_posix()!r}"
        catalog_id = spec["id"] if multiple else None
        if ref is not None:
            catalog_entries, languages, source = _read_ref_catalog(root, relative, ref, label, catalog_id)
        else:
            catalog_entries, languages, source = _read_worktree_catalog(root, relative, label, catalog_id)
        if source_language and source != source_language:
            raise CopyInventoryError(f"{label} is written in {source!r}, but the first catalog is in "
                                     f"{source_language!r}; catalogs must share one source language")
        source_language = source
        all_languages.update(languages)
        entries.extend(catalog_entries)
    if multiple:
        by_key: dict[str, list[str]] = {}
        for entry in entries:
            by_key.setdefault(entry["key"], []).append(entry["catalog"])
        target_languages = sorted(code for code in all_languages if code != source_language)
        for entry in entries:
            entry["alsoIn"] = [catalog for catalog in by_key[entry["key"]] if catalog != entry["catalog"]]
            if not entry.pop("_should_translate"):
                entry["missing"] = []
                continue
            missing = []
            for code in target_languages:
                language_entry = entry["languages"].get(code)
                if language_entry is None:
                    missing.append(code)
                    continue
                forms = language_entry.get("forms")
                if isinstance(forms, dict) and "other" in forms and not forms["other"].get("text", "").strip():
                    missing.append(code)
            entry["missing"] = missing
        allowed = {source_language, *cfg.get("interface_copy.languages")}
        for index, reviewer in enumerate(cfg.get("copy_reviewer", []), 1):
            for code in reviewer["languages"]:
                if is_automated_reviewer(reviewer["name"]) and code == source_language:
                    raise ConfigError(f"Automated copy_reviewer #{index} cannot review the source language {code!r}.")
                if code not in allowed:
                    raise ConfigError(f"copy_reviewer #{index} names unconfigured language {code!r}")
        return entries, specs, target_languages, source_language, ref
    for entry in entries:
        entry.pop("_copy_comment", None)
    return entries, [], [], source_language, ref


def _read_catalogs(root: Path, cfg: Config):
    entries, catalogs, languages, source, ref = _catalog_snapshot(root, cfg)
    if catalogs:
        from .copy_register import fold_copy_fields
        fold_copy_fields(root, cfg, entries, source, languages)
    return entries, catalogs, languages, source, ref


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


def _copy_hash(entries: list[dict], *, catalogs: bool = False, source_language: str = "") -> str:
    records = []
    if catalogs:  # the order the project lists its catalogs in is not copy
        entries = sorted(entries, key=lambda entry: (entry["catalog"], entry["key"]))
    for entry in entries:
        record = {field: entry[field] for field in (
            "key", "text", "kind", "category", "owner", "rule",
        )}
        if "variants" in entry:
            record["variants"] = entry["variants"]
        if catalogs:
            record["catalog"] = entry["catalog"]
            forms = entry["languages"].get(source_language, {}).get("forms", {})
            if forms:
                record["forms"] = {name: form["text"] for name, form in forms.items()}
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
    entries, catalogs, languages, source_language, ref = _read_catalogs(root, cfg)
    stories = _story_flags(root, cfg, entries, source_language, _story_sources(root, cfg))
    inventory = {"available": True, "entries": entries, "stories": stories}
    if catalogs:
        inventory.update({"catalogs": catalogs, "languages": languages,
                          "sourceLanguage": source_language})
    if ref is not None:
        inventory["ref"] = ref
    return inventory


def _story_flags(root: Path, cfg: Config, entries: list[dict], source_language: str, sources: dict) -> dict:
    folder_fd, name = _ledger_location(root, cfg, create_parent=False)
    try:
        ledger = _read_ledger(folder_fd, name)
    finally:
        if folder_fd is not None:
            os.close(folder_fd)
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
            and baseline.get("copy_sha256") != _copy_hash(
                owner_entries, catalogs=bool(cfg.get("copy_catalog")), source_language=source_language)
        )
        stories[owner] = {"copyChanged": copy_changed}
        for entry in owner_entries:
            entry["storyChanged"] = story_changed
    for entry in entries:
        entry.setdefault("storyChanged", False)
    return stories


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
            entries, catalogs, _, source_language, _ = _read_catalogs(root, cfg)
            owner_entries = [entry for entry in entries if entry["owner"] == story_id]
            if not owner_entries:
                raise CopyInventoryError(f"no interface text is owned by {story_id}")
            source = _story_sources(root, cfg).get(story_id)
            if source is None:
                raise CopyInventoryError(f"Story {story_id} has no source file")
            ledger = _read_ledger(folder_fd, name)
            ledger["confirmations"][story_id] = {
                "story_sha256": _story_sha256(root, source),
                "copy_sha256": _copy_hash(
                    owner_entries, catalogs=bool(catalogs), source_language=source_language),
            }
            _write_ledger(folder_fd, name, ledger)
    finally:
        os.close(folder_fd)

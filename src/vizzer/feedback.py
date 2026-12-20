"""Capture private raw feedback alongside a small tracked verdict ledger."""
from __future__ import annotations

from contextlib import contextmanager
from datetime import date
import fcntl
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess
import tempfile


SCHEMA = 1
DRIVER = "vizzer-feedback"
_ENTRY_FIELDS = {"id", "source", "sourceId", "captured", "summary"}
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}\Z")
# gh returns at most this many issues; reaching it means some may be missing.
ISSUE_LIMIT = 1000


def _inside(root: Path, relative: str) -> Path:
    """Resolve symlinks so a configured path cannot lead outside the project."""
    base = Path(root).resolve()
    path = (base / relative).resolve()
    try:
        path.relative_to(base)
    except ValueError:
        raise ValueError(f"feedback path {relative!r} must stay inside the project") from None
    return path


def ledger_path(cfg, root: Path) -> Path:
    return _inside(root, cfg.get("feedback.ledger_path"))


def _cache_dir(cfg, root: Path) -> Path:
    return _inside(root, cfg.get("feedback.cache_dir"))


def _check_cache_untracked(cfg, root: Path) -> Path:
    """The cache ignores itself, but that cannot untrack files git already tracks."""
    directory = _cache_dir(cfg, root)
    relative = directory.relative_to(Path(root).resolve()).as_posix()
    try:
        listed = subprocess.run(["git", "-C", str(root), "ls-files", "-z", "--",
                                 f":(literal){relative}"], capture_output=True, timeout=30)
    except OSError:
        return directory  # no git at all, so nothing can be tracked
    except subprocess.TimeoutExpired:
        raise ValueError("git ls-files timed out; cannot confirm the feedback cache "
                         "is untracked") from None
    if listed.returncode:
        inside = subprocess.run(["git", "-C", str(root), "rev-parse", "--is-inside-work-tree"],
                                capture_output=True, timeout=30)
        if inside.returncode == 0:  # a repository, but git could not answer: fail closed
            reason = listed.stderr.decode("utf-8", "replace").strip()
            raise ValueError(f"cannot confirm the feedback cache is untracked: {reason}")
        return directory
    if listed.stdout.strip(b"\0"):
        raise ValueError(f"feedback cache {cfg.get('feedback.cache_dir')!r} holds files "
                         "tracked by git; untrack them before capturing raw feedback")
    return directory


@contextmanager
def _ledger_lock(cfg, root: Path):
    """Serialise ledger read-modify-write across threads and processes."""
    directory = _check_cache_untracked(cfg, root)
    directory.mkdir(parents=True, exist_ok=True)
    _ensure_cache_ignored(directory)
    with (directory / ".ledger.lock").open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def _unique_keys(pairs: list[tuple[str, object]]) -> dict:
    value = dict(pairs)
    if len(value) != len(pairs):
        raise ValueError("a JSON object repeats a key")
    return value


def _validate_entry(entry: object) -> dict:
    if not isinstance(entry, dict):
        raise ValueError("feedback ledger entries must be objects")
    if not set(entry).issubset(_ENTRY_FIELDS) or set(entry) - _ENTRY_FIELDS:
        raise ValueError("feedback ledger entry has unknown fields")
    required = {"id", "source", "sourceId", "captured"}
    if set(entry) - {"summary"} != required:
        raise ValueError("feedback ledger entry has missing fields")
    if not all(isinstance(entry[field], str) and entry[field]
               for field in required):
        raise ValueError("feedback ledger entry fields must be non-empty strings")
    if entry["id"] != f"{entry['source']}:{entry['sourceId']}":
        raise ValueError("feedback ledger entry id does not match its source")
    if not _DATE.fullmatch(entry["captured"]):
        raise ValueError("feedback ledger captured must be YYYY-MM-DD")
    try:
        date.fromisoformat(entry["captured"])
    except ValueError:
        raise ValueError("feedback ledger captured must be YYYY-MM-DD") from None
    if "summary" in entry and (not isinstance(entry["summary"], str)
                                or not entry["summary"].strip()):
        raise ValueError("feedback ledger summary must be a non-empty string")
    return dict(entry)


def _validate_ledger(value: object) -> dict:
    if not isinstance(value, dict) or set(value) != {"schema", "entries"}:
        raise ValueError("feedback ledger must contain schema and entries")
    if value["schema"] != SCHEMA or not isinstance(value["entries"], list):
        raise ValueError("feedback ledger has an unsupported schema")
    entries = [_validate_entry(entry) for entry in value["entries"]]
    ids = [entry["id"] for entry in entries]
    if len(ids) != len(set(ids)):
        raise ValueError("feedback ledger has duplicate ids")
    return {"schema": SCHEMA, "entries": entries}


def read_ledger(cfg, root: Path) -> dict:
    path = ledger_path(cfg, root)
    if not path.exists():
        return {"schema": SCHEMA, "entries": []}
    return _validate_ledger(json.loads(path.read_text(encoding="utf-8"),
                                      object_pairs_hook=_unique_keys))


def _atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
        try:
            directory_fd = os.open(path.parent, os.O_RDONLY)
        except OSError:
            return
        try:
            os.fsync(directory_fd)
        finally:
            os.close(directory_fd)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


def _write_ledger(cfg, root: Path, ledger: dict) -> None:
    checked = _validate_ledger(ledger)
    _atomic_write(ledger_path(cfg, root), (
        json.dumps(checked, sort_keys=True, ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8"))


def _ensure_cache_ignored(directory: Path) -> None:
    ignored = directory / ".gitignore"
    current = ignored.read_text(encoding="utf-8") if ignored.exists() else ""
    if "*" not in current.splitlines():
        separator = "" if not current or current.endswith("\n") else "\n"
        _atomic_write(ignored, f"{current}{separator}*\n".encode("utf-8"))


def _write_cache(cfg, root: Path, source: str, source_id: str, payload: dict) -> None:
    directory = _cache_dir(cfg, root)
    directory.mkdir(parents=True, exist_ok=True)
    _ensure_cache_ignored(directory)
    folder = directory / source
    folder.mkdir(exist_ok=True)
    target = folder / f"{source_id}.json"
    try:
        folder.resolve().relative_to(directory.resolve())
    except ValueError:
        raise ValueError("feedback cache writes must stay inside the feedback cache") from None
    if folder.is_symlink() or target.is_symlink():
        raise ValueError("feedback cache writes must stay inside the feedback cache")
    _atomic_write(target, (
        json.dumps(payload, sort_keys=True, ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8"))


def _write_status(cfg, root: Path, statuses: list[dict]) -> None:
    directory = _cache_dir(cfg, root)
    directory.mkdir(parents=True, exist_ok=True)
    _ensure_cache_ignored(directory)
    _atomic_write(directory / "status.json", (
        json.dumps({"sources": statuses}, sort_keys=True, ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8"))


def _default_runner(root: Path, argv: list[str]) -> str:
    try:
        result = subprocess.run(argv, cwd=root, capture_output=True, text=True, timeout=60)
    except FileNotFoundError as exc:
        raise RuntimeError(str(exc)) from None
    except subprocess.TimeoutExpired:
        raise RuntimeError("gh issue list timed out after 60 seconds") from None
    if result.returncode:
        raise RuntimeError((result.stderr or result.stdout).strip())
    return result.stdout


def _today(today: str | None) -> str:
    value = today or date.today().isoformat()
    date.fromisoformat(value)
    return value


def capture(cfg, root: Path, *, runner=None, today: str | None = None) -> list[dict]:
    """Capture each configured adapter, retaining raw content only in cache."""
    captured_on = _today(today)
    run = runner or (lambda argv: _default_runner(root, argv))
    try:
        _check_cache_untracked(cfg, root)
    except ValueError as exc:
        return [{"id": source["id"], "adapter": source["adapter"],
                 "ok": source["adapter"] == "manual",
                 "reason": "" if source["adapter"] == "manual" else str(exc), "captured": 0}
                for source in cfg.feedback_sources()]
    with _ledger_lock(cfg, root):
        return _capture_locked(cfg, root, run, captured_on)


def _capture_locked(cfg, root: Path, run, captured_on: str) -> list[dict]:
    ledger = read_ledger(cfg, root)
    known = {entry["id"] for entry in ledger["entries"]}
    changed = False
    statuses = []
    for source in cfg.feedback_sources():
        source_id, adapter = source["id"], source["adapter"]
        if adapter == "manual":
            statuses.append({"id": source_id, "adapter": adapter, "ok": True,
                             "reason": "", "captured": 0})
            continue
        argv = ["gh", "issue", "list"]
        if source.get("query"):
            argv.extend(["--search", source["query"]])
        argv.extend(["--state", "all", "--limit", str(ISSUE_LIMIT), "--json",
                     "number,title,body,author,url,updatedAt"])
        try:
            issues = json.loads(run(argv))
            if not isinstance(issues, list):
                raise ValueError("gh issue list did not return a JSON list")
            for issue in issues:
                if not isinstance(issue, dict) or "number" not in issue:
                    raise ValueError("gh issue list returned an issue without a number")
                item_id = str(issue["number"])
                if not item_id.isdecimal():
                    raise ValueError("gh issue list returned an invalid issue number")
                _write_cache(cfg, root, source_id, item_id, issue)
                identifier = f"{source_id}:{item_id}"
                if identifier not in known:
                    ledger["entries"].append({"id": identifier, "source": source_id,
                                              "sourceId": item_id, "captured": captured_on})
                    known.add(identifier)
                    changed = True
            if len(issues) >= ISSUE_LIMIT:
                statuses.append({"id": source_id, "adapter": adapter, "ok": False,
                                 "reason": f"gh returned its {ISSUE_LIMIT}-issue limit; narrow "
                                           "the query so no issue is missed",
                                 "captured": len(issues)})
                continue
            statuses.append({"id": source_id, "adapter": adapter, "ok": True,
                             "reason": "", "captured": len(issues)})
        except (RuntimeError, ValueError, TypeError, json.JSONDecodeError) as exc:
            statuses.append({"id": source_id, "adapter": adapter, "ok": False,
                             "reason": str(exc), "captured": 0})
    if changed:
        _write_ledger(cfg, root, ledger)
    _write_status(cfg, root, statuses)
    return statuses


def add_manual(cfg, root: Path, source_id: str, text: str, *, summary: str | None = None,
               today: str | None = None) -> dict:
    source = next((candidate for candidate in cfg.feedback_sources()
                   if candidate["id"] == source_id and candidate["adapter"] == "manual"), None)
    if source is None:
        raise ValueError(f"feedback source {source_id!r} is not a declared manual source")
    if not isinstance(text, str) or not text:
        raise ValueError("feedback text must be non-empty")
    captured_on = _today(today)
    if summary is not None and not isinstance(summary, str):
        raise ValueError("feedback summary must be a string")
    with _ledger_lock(cfg, root):
        ledger = read_ledger(cfg, root)
        known = {row["id"] for row in ledger["entries"]}
        cache = _cache_dir(cfg, root) / source_id
        # Random: two people reporting the same words are two reports. A
        # collision is retried so it never overwrites an earlier report.
        for _ in range(8):
            item_id = secrets.token_hex(8)
            if (f"{source_id}:{item_id}" not in known
                    and not (cache / f"{item_id}.json").exists()):
                break
        else:
            raise ValueError("could not choose an unused feedback id")
        entry = {"id": f"{source_id}:{item_id}", "source": source_id,
                 "sourceId": item_id, "captured": captured_on}
        if summary is not None and summary.strip():
            entry["summary"] = summary
        _write_cache(cfg, root, source_id, item_id, {"text": text})
        ledger["entries"].append(entry)
        _write_ledger(cfg, root, ledger)
    return entry


def union_feedback_ledgers(ours: str, theirs: str) -> str:
    """Union two append-only ledgers without silently resolving disagreement."""
    ledgers = []
    for label, text in (("our", ours), ("their", theirs)):
        try:
            ledgers.append(_validate_ledger(json.loads(text, object_pairs_hook=_unique_keys)))
        except (ValueError, RecursionError, json.JSONDecodeError) as exc:
            raise ValueError(f"{label} feedback ledger: {exc}") from None
    entries, by_id = [], {}
    for ledger in ledgers:
        for entry in ledger["entries"]:
            existing = by_id.setdefault(entry["id"], entry)
            if existing != entry:
                raise ValueError(f"feedback id {entry['id']!r} has different content on each side")
            if existing is entry:
                entries.append(entry)
    return json.dumps({"schema": SCHEMA, "entries": entries}, sort_keys=True,
                      ensure_ascii=False, indent=2) + "\n"


def merge_files(ours: Path, theirs: Path) -> str | None:
    mine, other = ours.read_bytes(), theirs.read_bytes()
    try:
        merged = union_feedback_ledgers(mine.decode("utf-8"), other.decode("utf-8"))
    except (ValueError, UnicodeError) as exc:
        ours.write_bytes(b"<<<<<<< ours\n" + mine.rstrip(b"\n") + b"\n=======\n"
                         + other.rstrip(b"\n") + b"\n>>>>>>> theirs\n")
        return str(exc)
    ours.write_bytes(merged.encode("utf-8"))
    return None


def _git(root: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(root), *args], check=True,
                          capture_output=True, text=True, timeout=30).stdout.strip()


def install_merge(cfg, root: Path) -> str:
    root = root.resolve()
    ledger = ledger_path(cfg, root).resolve().relative_to(root).as_posix()
    if Path(ledger).name.casefold() == ".gitattributes":
        raise ValueError("feedback.ledger_path names Git's attributes file")
    if any(character in ledger for character in ' "\\*?[]!#\t\n'):
        raise ValueError(f"feedback.ledger_path {ledger!r} cannot be written as a Git attribute")
    top = Path(_git(root, "rev-parse", "--show-toplevel")).resolve()
    engine = (root / "vizzer/engine").relative_to(top).as_posix()
    command = f"python3 {shlex.quote(engine).replace('%', '%%')} feedback merge %A %B"
    attributes, line = root / ".gitattributes", f"/{ledger} merge={DRIVER}"
    current = attributes.read_text(encoding="utf-8") if attributes.exists() else ""
    if line not in current.splitlines():
        separator = "" if not current or current.endswith("\n") else "\n"
        _atomic_write(attributes, f"{current}{separator}{line}\n".encode("utf-8"))
    _git(root, "config", "--local", f"merge.{DRIVER}.name", "Vizzer feedback ledger")
    _git(root, "config", "--local", f"merge.{DRIVER}.driver", command)
    return line

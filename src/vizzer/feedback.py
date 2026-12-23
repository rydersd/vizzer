"""Capture private raw feedback alongside a small tracked verdict ledger."""
from __future__ import annotations

from contextlib import contextmanager
import base64
from datetime import date, datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request

try:
    import fcntl
except ImportError:  # pragma: no cover - Windows fallback
    fcntl = None

from .vision import load_vision


SCHEMA = 1
DRIVER = "vizzer-feedback"
# Always held, so threads exclude each other even where fcntl is missing.
_PROCESS_LOCK = threading.RLock()
_ASC_ENDPOINTS = {
    "testflight": (("betaFeedbackScreenshotSubmissions", "betaFeedbackCrashSubmissions"),
                     "app-store-testflight"),
    "reviews": (("customerReviews",), "app-store-reviews"),
}
_ASC_MAX_PAGES = 20
_ASC_MAX_RESPONSE_BYTES = 8 * 1024 * 1024
_ASC_API_ORIGIN = "https://api.appstoreconnect.apple.com"
_ENTRY_FIELDS = {"id", "source", "sourceId", "captured", "summary"}
_DRAFT_FIELDS = {"item", "capability", "verdict", "clause", "spec", "reason",
                 "summary", "by", "drafted"}
_RULING_FIELDS = {"item", "ruling", "by", "ruled", "proposal", "kind", "evidence"}
_VERDICTS = {"fits", "extends", "conflicts", "outside"}
_SPECS = {"defect", "new"}
_RULINGS = {"accept", "park", "decline"}
_PROPOSAL_KINDS = {"bug-gap", "story", "amendment", "spike", "split"}
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}\Z")
# Draft times: UTC to the second, so the newest draft is known after a merge.
_STAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\Z")
# Ledger ids name cache files; the ledger is tracked input, so they stay plain.
_SOURCE_ID = re.compile(r"[a-z0-9-]+\Z")
_ITEM_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]*\Z")
_WATCHER_NAME = re.compile(r"[A-Za-z0-9._-]{1,64}\Z")
_PROPOSAL_ID = re.compile(r"fp-[0-9a-f]{8}\Z")
_PATTERN_ID = re.compile(r"friction:[0-9a-f]{12}\Z")
_PATTERN_FINGERPRINT = re.compile(r"[0-9a-f]{16}\Z")
_PATTERN_FIELDS = {"id", "basis", "key", "stories", "signals", "proposes", "recorded", "active"}
_PATTERN_BASES = {"capability", "files", "failure"}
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


def theme_ledger_path(cfg, root: Path) -> Path:
    return _inside(root, cfg.get("feedback.theme_ledger_path"))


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
    """Serialise ledger read-modify-write across threads and, on Unix, processes."""
    directory = _check_cache_untracked(cfg, root)
    directory.mkdir(parents=True, exist_ok=True)
    with _PROCESS_LOCK:
        # Inside the lock: Windows refuses concurrent replacements of one file.
        _ensure_cache_ignored(directory)
        with (directory / ".ledger.lock").open("a") as handle:
            if fcntl is not None:
                fcntl.flock(handle, fcntl.LOCK_EX)
            try:
                yield
            finally:
                if fcntl is not None:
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
    if not _SOURCE_ID.fullmatch(entry["source"]) or not _ITEM_ID.fullmatch(entry["sourceId"]):
        raise ValueError("feedback ledger entry source and sourceId must be plain ids")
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


def _validate_draft(draft: object, entry_ids: set[str]) -> dict:
    if not isinstance(draft, dict) or set(draft) != _DRAFT_FIELDS:
        raise ValueError("feedback ledger draft has missing or unknown fields")
    if not all(isinstance(draft[field], str) and draft[field].strip()
               for field in _DRAFT_FIELDS):
        raise ValueError("feedback ledger draft fields must be non-empty strings")
    if draft["item"] not in entry_ids:
        raise ValueError(f"feedback ledger draft names unknown item {draft['item']!r}")
    if draft["verdict"] not in _VERDICTS:
        raise ValueError("feedback ledger draft verdict is invalid")
    if draft["spec"] not in _SPECS:
        raise ValueError("feedback ledger draft spec is invalid")
    if not _STAMP.fullmatch(draft["drafted"]):
        raise ValueError("feedback ledger draft drafted must be YYYY-MM-DDTHH:MM:SSZ")
    try:
        datetime.fromisoformat(draft["drafted"][:-1])
    except ValueError:
        raise ValueError("feedback ledger draft drafted must be YYYY-MM-DDTHH:MM:SSZ") from None
    return dict(draft)


def _validate_pattern(pattern: object) -> dict:
    if not isinstance(pattern, dict) or set(pattern) != _PATTERN_FIELDS:
        raise ValueError("feedback ledger pattern has missing or unknown fields")
    if (not isinstance(pattern["id"], str) or not _PATTERN_ID.fullmatch(pattern["id"])
            or not isinstance(pattern["basis"], str) or pattern["basis"] not in _PATTERN_BASES
            or not isinstance(pattern["key"], str) or not pattern["key"]
            or not isinstance(pattern["proposes"], str)
            or pattern["proposes"] not in {"spike", "split"}):
        raise ValueError("feedback ledger pattern fields are invalid")
    for field in ("stories", "signals"):
        values = pattern[field]
        if (not isinstance(values, list) or not values
                or not all(isinstance(value, str) and value for value in values)
                or values != sorted(set(values))):
            raise ValueError(f"feedback ledger pattern {field} must be sorted unique strings")
    if len(pattern["stories"]) < 2:
        raise ValueError("feedback ledger pattern needs at least two stories")
    if not isinstance(pattern["active"], bool):
        raise ValueError("feedback ledger pattern active must be a boolean")
    if not isinstance(pattern["recorded"], str) or not _STAMP.fullmatch(pattern["recorded"]):
        raise ValueError("feedback ledger pattern recorded must be YYYY-MM-DDTHH:MM:SSZ")
    try:
        datetime.fromisoformat(pattern["recorded"][:-1])
    except ValueError:
        raise ValueError("feedback ledger pattern recorded must be YYYY-MM-DDTHH:MM:SSZ") from None
    return dict(pattern)


def _pattern_fingerprint(record: dict) -> str:
    """Return the stable identity of one recorded pattern evidence record."""
    encoded = json.dumps(record, sort_keys=True, ensure_ascii=False,
                         separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()[:16]


def _validate_ruling(ruling: object, entry_ids: set[str], pattern_records: list[dict]) -> dict:
    if not isinstance(ruling, dict) or not set(ruling).issubset(_RULING_FIELDS):
        raise ValueError("feedback ledger ruling has missing or unknown fields")
    required = {"item", "ruling", "by", "ruled"}
    if not required.issubset(ruling):
        raise ValueError("feedback ledger ruling has missing or unknown fields")
    accepted = ruling["ruling"] == "accept"
    pattern_ids = {pattern["id"] for pattern in pattern_records}
    pattern_item = ruling.get("item") in pattern_ids
    expected = required | ({"proposal", "kind"} if accepted else set())
    if pattern_item:
        expected.add("evidence")
    if set(ruling) != expected:
        raise ValueError("feedback ledger ruling has missing or unknown fields")
    if not all(isinstance(ruling[field], str) and ruling[field].strip() for field in expected):
        raise ValueError("feedback ledger ruling fields must be non-empty strings")
    if ruling["item"] not in entry_ids | pattern_ids:
        raise ValueError(f"feedback ledger ruling names unknown item {ruling['item']!r}")
    if ruling["ruling"] not in _RULINGS:
        raise ValueError("feedback ledger ruling is invalid")
    if not _WATCHER_NAME.fullmatch(ruling["by"]):
        raise ValueError("feedback ledger ruler name is invalid")
    if not _STAMP.fullmatch(ruling["ruled"]):
        raise ValueError("feedback ledger ruling ruled must be YYYY-MM-DDTHH:MM:SSZ")
    try:
        datetime.fromisoformat(ruling["ruled"][:-1])
    except ValueError:
        raise ValueError("feedback ledger ruling ruled must be YYYY-MM-DDTHH:MM:SSZ") from None
    if accepted:
        if not _PROPOSAL_ID.fullmatch(ruling["proposal"]):
            raise ValueError("feedback ledger ruling proposal is invalid")
        if ruling["kind"] not in _PROPOSAL_KINDS:
            raise ValueError("feedback ledger ruling kind is invalid")
    if pattern_item:
        evidence = ruling["evidence"]
        if (not isinstance(evidence, str) or not _PATTERN_FINGERPRINT.fullmatch(evidence)
                or not any(pattern["id"] == ruling["item"]
                           and _pattern_fingerprint(pattern) == evidence
                           for pattern in pattern_records)):
            raise ValueError("feedback ledger ruling evidence is invalid")
    return dict(ruling)


def _validate_ledger(value: object) -> dict:
    if not isinstance(value, dict) or set(value) - {"schema", "entries", "drafts", "rulings", "patterns"}:
        raise ValueError("feedback ledger must contain schema, entries, and optional drafts or rulings")
    if not {"schema", "entries"}.issubset(value):
        raise ValueError("feedback ledger must contain schema and entries")
    schema = value["schema"]
    if (isinstance(schema, bool) or not isinstance(schema, int) or schema not in {1, 2}
            or not isinstance(value["entries"], list)):
        raise ValueError("feedback ledger has an unsupported schema; it may come from a newer "
                         "vizzer and the engine should be updated")
    if schema == 1 and "patterns" in value:
        raise ValueError("feedback ledger schema 1 must not carry patterns")
    entries = [_validate_entry(entry) for entry in value["entries"]]
    ids = [entry["id"] for entry in entries]
    if len(ids) != len(set(ids)):
        raise ValueError("feedback ledger has duplicate ids")
    drafts = value.get("drafts", [])
    if not isinstance(drafts, list):
        raise ValueError("feedback ledger drafts must be a list")
    result = {"schema": schema, "entries": entries}
    if drafts:
        result["drafts"] = [_validate_draft(draft, set(ids)) for draft in drafts]
    patterns = value.get("patterns", [])
    if not isinstance(patterns, list):
        raise ValueError("feedback ledger patterns must be a list")
    if patterns:
        result["patterns"] = [_validate_pattern(pattern) for pattern in patterns]
    rulings = value.get("rulings", [])
    if not isinstance(rulings, list):
        raise ValueError("feedback ledger rulings must be a list")
    if rulings:
        drafted = {draft["item"] for draft in result.get("drafts", [])}
        pattern_records = result.get("patterns", [])
        pattern_ids = {pattern["id"] for pattern in pattern_records}
        result["rulings"] = [_validate_ruling(ruling, set(ids), pattern_records)
                             for ruling in rulings]
        undrafted = [r["item"] for r in result["rulings"]
                     if r["item"] not in drafted and r["item"] not in pattern_ids]
        if undrafted:
            raise ValueError(f"feedback ledger rules on {undrafted[0]!r}, which has no draft")
    return result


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
    candidate = dict(ledger)
    candidate["schema"] = 2 if candidate.get("patterns") else 1
    checked = _validate_ledger(candidate)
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


def _cache_payload(cfg, root: Path, source: str, source_id: str) -> dict | None:
    if not _SOURCE_ID.fullmatch(source) or not _ITEM_ID.fullmatch(source_id):
        raise ValueError("feedback cache ids must be plain ids")
    directory = _cache_dir(cfg, root)
    path = directory / source / f"{source_id}.json"
    try:
        path.resolve().relative_to(directory.resolve())
    except ValueError:
        raise ValueError("feedback cache reads must stay inside the feedback cache") from None
    try:
        value = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=_unique_keys)
    except (OSError, UnicodeError, ValueError, json.JSONDecodeError):
        return None
    return value if isinstance(value, dict) else None


def _raw_text(cfg, root: Path, entry: dict) -> str:
    payload = _cache_payload(cfg, root, entry["source"], entry["sourceId"])
    if payload is None:
        return ""
    if "text" in payload:
        text = payload.get("text")
        return text if isinstance(text, str) else ""
    # App Store Connect rows keep their text under attributes: reviews carry
    # title/body, TestFlight feedback carries comment.
    attributes = payload.get("attributes")
    fields = attributes if isinstance(attributes, dict) else payload
    parts = [fields.get(name) for name in ("title", "body", "comment")]
    return "\n".join(part for part in parts if isinstance(part, str))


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


def _stamp(today: str | None) -> str:
    """UTC now to the second; a given day (tests, replays) is that day's midnight."""
    if today is not None:
        return f"{_today(today)}T00:00:00Z"
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _newest(records: list[dict], stamp: str) -> dict[str, dict]:
    """Newest record per item by time. Same-second records are ordered by their
    content, never by list position, so both sides of a merge agree."""
    latest: dict[str, dict] = {}
    for record in records:
        key = (record[stamp], json.dumps(record, sort_keys=True, ensure_ascii=False))
        current = latest.get(record["item"])
        if current is None or key > (current[stamp], json.dumps(
                current, sort_keys=True, ensure_ascii=False)):
            latest[record["item"]] = record
    return latest


def latest_drafts(ledger: dict) -> dict[str, dict]:
    """Newest draft per item (see `_newest`)."""
    return _newest(ledger.get("drafts", []), "drafted")


def latest_rulings(ledger: dict) -> dict[str, dict]:
    """Newest ruling per item (see `_newest`)."""
    return _newest(ledger.get("rulings", []), "ruled")


def latest_patterns(ledger: dict) -> dict[str, dict]:
    """Newest evidence record per deterministic friction pattern id."""
    latest: dict[str, dict] = {}
    for pattern in ledger.get("patterns", []):
        current = latest.get(pattern["id"])
        if current is None or pattern["recorded"] >= current["recorded"]:
            latest[pattern["id"]] = pattern
    return latest


def patterns_awaiting_ruling(ledger: dict) -> list[dict]:
    """Active pattern evidence with no ruling on its latest recorded state."""
    patterns = latest_patterns(ledger)
    rulings = latest_rulings(ledger)
    return [
        pattern for pattern_id, pattern in sorted(patterns.items())
        if pattern["active"] and (
            pattern_id not in rulings
            or rulings[pattern_id].get("evidence") != _pattern_fingerprint(pattern)
        )
    ]


def _proposal_kind(draft: dict) -> str:
    if draft["spec"] == "defect":
        return "bug-gap"
    return "story" if draft["capability"] == "none" else "amendment"


def rule_feedback(cfg, root: Path, *, by: str, accept=(), park=(), decline=(),
                  today: str | None = None) -> list[dict]:
    """Append one validated, all-or-nothing batch of feedback rulings."""
    if not _WATCHER_NAME.fullmatch(by):
        raise ValueError("ruler name must match [A-Za-z0-9._-]{1,64}")
    with _ledger_lock(cfg, root):
        ledger = read_ledger(cfg, root)
        entries = {entry["id"] for entry in ledger["entries"]}
        drafts = latest_drafts(ledger)
        patterns = latest_patterns(ledger)
        existing = {
            ruling["proposal"]: ruling["kind"]
            for ruling in ledger.get("rulings", []) if ruling["ruling"] == "accept"
        }
        seen: set[str] = set()
        planned: list[tuple[str, str, str | None]] = []

        def add(item: object, ruling: str, proposal: str | None = None) -> None:
            if not isinstance(item, str) or not item:
                raise ValueError("feedback item must be a non-empty string")
            if item in seen:
                raise ValueError(f"feedback item {item!r} appears more than once in this batch")
            seen.add(item)
            if item not in entries and item not in patterns:
                raise ValueError(f"unknown feedback item {item!r}")
            if item not in patterns and item not in drafts:
                raise ValueError(f"feedback item {item!r} has no draft")
            planned.append((item, ruling, proposal))

        for value in accept:
            if not isinstance(value, str) or value.count("=") > 1:
                raise ValueError("accepted feedback must be ITEM or ITEM=PROPOSAL_ID")
            item, separator, target = value.partition("=")
            if separator and not target:
                raise ValueError("accepted feedback must be ITEM or ITEM=PROPOSAL_ID")
            add(item, "accept", target if separator else None)
        for item in park:
            add(item, "park")
        for item in decline:
            add(item, "decline")

        batch: list[dict] = []
        proposal_kinds = dict(existing)
        for item, ruling, target in planned:
            record = {"item": item, "ruling": ruling, "by": by, "ruled": _stamp(today)}
            if item in patterns:
                record["evidence"] = _pattern_fingerprint(patterns[item])
            if ruling == "accept":
                if item in patterns:
                    if not patterns[item]["active"]:
                        raise ValueError(f"cannot accept retired friction pattern {item!r}")
                    own = patterns[item]["proposes"]
                else:
                    verdict = drafts[item]["verdict"]
                    if verdict in {"conflicts", "outside"}:
                        raise ValueError(f"cannot accept a {verdict} verdict; park or decline it")
                    own = _proposal_kind(drafts[item])
                if target is None:
                    for _ in range(8):
                        target = f"fp-{secrets.token_hex(4)}"
                        if target not in proposal_kinds:
                            break
                    else:
                        raise ValueError("could not choose an unused feedback proposal id")
                    kind = own
                else:
                    if target not in proposal_kinds:
                        raise ValueError(f"unknown feedback proposal {target!r}")
                    kind = proposal_kinds[target]
                    if own != kind:
                        raise ValueError(f"cannot attach a {own} report to {kind} proposal "
                                         f"{target}; accept it on its own")
                proposal_kinds[target] = kind
                record.update({"proposal": target, "kind": kind})
            batch.append(record)

        checked = [_validate_ruling(record, entries, ledger.get("patterns", [])) for record in batch]
        if checked:
            ledger.setdefault("rulings", []).extend(checked)
            _write_ledger(cfg, root, ledger)
        return checked


def feedback_by_capability(cfg, root: Path) -> dict[str, dict]:
    """Per capability: ruled items by their draft's verdict, plus unruled drafts.

    Unruled drafts are only "proposed" and never counted as verdicts. Items
    drafted against no capability, and capabilities without feedback, are absent.
    """
    ledger = read_ledger(cfg, root)
    ruled = latest_rulings(ledger)
    counts: dict[str, dict] = {}
    for item, draft in latest_drafts(ledger).items():
        if draft["capability"] == "none":
            continue
        entry = counts.setdefault(draft["capability"], {"verdicts": {}, "proposed": 0})
        if item in ruled:
            entry["verdicts"][draft["verdict"]] = entry["verdicts"].get(draft["verdict"], 0) + 1
        else:
            entry["proposed"] += 1
    # Sorted, so a merged ledger holding the same records in another order
    # renders the same page.
    return {capability: {"verdicts": dict(sorted(entry["verdicts"].items())),
                         "proposed": entry["proposed"]}
            for capability, entry in sorted(counts.items())}


def proposals(cfg, root: Path) -> list[dict]:
    """Derive live proposals from the latest ruling for each drafted item."""
    ledger = read_ledger(cfg, root)
    latest = latest_rulings(ledger)
    drafts = latest_drafts(ledger)
    patterns = latest_patterns(ledger)

    def pattern_at_ruling(item: str, evidence: str) -> dict | None:
        return next((pattern for pattern in ledger.get("patterns", [])
                     if pattern["id"] == item and _pattern_fingerprint(pattern) == evidence), None)
    records: dict[str, dict] = {}
    for ruling in ledger.get("rulings", []):
        if ruling["ruling"] != "accept":
            continue
        proposal_id = ruling["proposal"]
        proposal = records.get(proposal_id)
        if proposal is None:
            proposal = {"id": proposal_id, "kind": ruling["kind"], "items": [],
                        "created": ruling["ruled"], "by": ruling["by"]}
            records[proposal_id] = proposal
        if latest.get(ruling["item"]) is ruling:
            if (ruling["item"] not in patterns
                    or pattern_at_ruling(ruling["item"], ruling["evidence"]) is not None):
                proposal["items"].append(ruling["item"])

    result = []
    for proposal in records.values():
        first_item = next((item for item in proposal["items"]
                           if item in drafts or item in patterns), None)
        if first_item is None:  # no live item, or a merged ledger lost its source evidence
            continue
        if first_item in patterns:
            ruling = latest[first_item]
            pattern = pattern_at_ruling(first_item, ruling["evidence"])
            if pattern is None:
                continue
            capability = pattern["key"] if pattern["basis"] == "capability" else "none"
            clause = "friction"
            kind = pattern["proposes"]
            summary = (f"{len(pattern['stories'])} Stories share {pattern['basis']} "
                       f"{pattern['key']}: {', '.join(pattern['signals'])}")
        else:
            draft = drafts[first_item]
            capability, clause, summary = draft["capability"], draft["clause"], draft["summary"]
            kind = proposal["kind"]
        result.append({
            "id": proposal["id"], "kind": kind,
            "capability": capability, "clause": clause,
            "summary": summary, "items": proposal["items"],
            "count": len(proposal["items"]), "created": proposal["created"],
            "by": proposal["by"],
        })
    return result


def _today(today: str | None) -> str:
    value = today or date.today().isoformat()
    date.fromisoformat(value)
    return value


def _app_store_config(cfg) -> dict | None:
    value = cfg.get("feedback.app_store_connect")
    return value if isinstance(value, dict) else None


def _app_store_key_path(cfg, root: Path) -> Path:
    app_store = _app_store_config(cfg)
    if app_store is None:  # defensive: public callers receive the same error
        raise ValueError("App Store Connect is not configured")
    configured_path = Path(app_store["key_path"])
    key_path = configured_path.resolve()
    project = Path(root).resolve()
    # Refuse the key if either its configured path or its resolved path is in
    # the project.  A configured path inside the project that resolves outside
    # goes through a symlink git could track, so it is refused too; a path that
    # is outside on both counts cannot be tracked by this repository.
    for candidate in (configured_path, key_path):
        try:
            candidate.relative_to(project)
        except ValueError:
            continue
        raise ValueError("App Store Connect key_path must not be inside the project")
    return key_path


def _b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _der_length(value: bytes, index: int) -> tuple[int, int]:
    if index >= len(value):
        raise ValueError("invalid ECDSA signature from openssl")
    first = value[index]
    if first < 0x80:
        return first, index + 1
    count = first & 0x7f
    if count == 0 or count > 2 or index + 1 + count > len(value):
        raise ValueError("invalid ECDSA signature from openssl")
    if value[index + 1] == 0:
        raise ValueError("invalid ECDSA signature from openssl")
    length = int.from_bytes(value[index + 1:index + 1 + count], "big")
    if length < 0x80:
        raise ValueError("invalid ECDSA signature from openssl")
    return length, index + 1 + count


def _der_jose_signature(signature: bytes) -> bytes:
    """Convert the strict ASN.1 DER ECDSA form emitted by openssl to JOSE."""
    if not signature or signature[0] != 0x30:
        raise ValueError("invalid ECDSA signature from openssl")
    sequence_length, index = _der_length(signature, 1)
    end = index + sequence_length
    if end != len(signature):
        raise ValueError("invalid ECDSA signature from openssl")
    values = []
    for _ in range(2):
        if index >= end or signature[index] != 0x02:
            raise ValueError("invalid ECDSA signature from openssl")
        length, index = _der_length(signature, index + 1)
        integer = signature[index:index + length]
        index += length
        if (not integer or integer[0] & 0x80
                or (len(integer) > 1 and integer[0] == 0 and not integer[1] & 0x80)):
            raise ValueError("invalid ECDSA signature from openssl")
        integer = integer.lstrip(b"\0") or b"\0"
        if len(integer) > 32:
            raise ValueError("invalid ECDSA signature from openssl")
        values.append(integer.rjust(32, b"\0"))
    if index != end:
        raise ValueError("invalid ECDSA signature from openssl")
    return b"".join(values)


def app_store_token(cfg, root: Path, *, now=None) -> str:
    """Build an App Store Connect ES256 JWT without ever reading the key."""
    app_store = _app_store_config(cfg)
    key_path = _app_store_key_path(cfg, root)
    issued = int(time.time() if now is None else now)
    header = {"alg": "ES256", "kid": app_store["key_id"], "typ": "JWT"}
    claims = {"iss": app_store["issuer_id"], "iat": issued, "exp": issued + 1200,
              "aud": "appstoreconnect-v1"}
    signing_input = ".".join(_b64url(json.dumps(part, sort_keys=True, separators=(",", ":")).encode("utf-8"))
                             for part in (header, claims)).encode("ascii")
    try:
        signed = subprocess.run(
            ["openssl", "dgst", "-sha256", "-sign", str(key_path)], input=signing_input,
            capture_output=True, check=False, timeout=30,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise ValueError("could not sign App Store Connect token") from exc
    if signed.returncode:
        raise ValueError("could not sign App Store Connect token")
    return signing_input.decode("ascii") + "." + _b64url(_der_jose_signature(signed.stdout))


class _ASCNoRedirect(urllib.request.HTTPRedirectHandler):
    """Reject redirects before urllib can replay Authorization elsewhere."""

    def redirect_request(self, request, fp, code, msg, headers, newurl):
        raise ValueError(f"App Store Connect redirect refused: HTTP {code}")


def _default_app_store_fetcher(cfg, root: Path):
    token = app_store_token(cfg, root)
    opener = urllib.request.build_opener(_ASCNoRedirect())

    def fetch(endpoint: str) -> dict:
        url = (endpoint if endpoint.startswith(_ASC_API_ORIGIN + "/")
               else _ASC_API_ORIGIN + endpoint)
        request = urllib.request.Request(
            url,
            headers={"Authorization": f"Bearer {token}"}, method="GET",
        )
        with opener.open(request, timeout=30) as response:
            payload = response.read(_ASC_MAX_RESPONSE_BYTES + 1)
        if len(payload) > _ASC_MAX_RESPONSE_BYTES:
            raise ValueError("App Store Connect response exceeds the maximum allowed size")
        value = json.loads(payload.decode("utf-8"))
        if not isinstance(value, dict):
            raise ValueError("App Store Connect returned a non-object response")
        return value
    return fetch


def _app_store_endpoint(app_id: str, resource: str) -> str:
    return f"/v1/apps/{urllib.parse.quote(app_id, safe='')}/{resource}"


def _app_store_source_for_endpoint(endpoint: str) -> str | None:
    """Return the local ledger source for a scoped ASC endpoint."""
    if not isinstance(endpoint, str):
        return None
    parsed = urllib.parse.urlsplit(endpoint)
    if parsed.scheme or parsed.netloc:
        if parsed.scheme != "https" or parsed.netloc != "api.appstoreconnect.apple.com":
            return None
    match = re.fullmatch(r"/v1/apps/[0-9]+/([A-Za-z]+)", parsed.path)
    if match is None:
        return None
    resource = match.group(1)
    for resources, source in _ASC_ENDPOINTS.values():
        if resource in resources:
            return source
    return None


def _valid_app_store_pagination_endpoint(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    parsed = urllib.parse.urlsplit(value)
    if parsed.scheme or parsed.netloc:
        if parsed.scheme != "https" or parsed.netloc != "api.appstoreconnect.apple.com":
            return None
    if not parsed.path.startswith("/") or value.startswith("//"):
        return None
    return value


def _app_store_documents(fetch, endpoint: str) -> list[dict]:
    documents: list[dict] = []
    next_endpoint: str | None = endpoint
    for _ in range(_ASC_MAX_PAGES):
        if next_endpoint is None:
            return documents
        document = fetch(next_endpoint)
        if not isinstance(document, dict) or not isinstance(document.get("data"), list):
            raise ValueError("App Store Connect response must contain a data list")
        documents.extend(document["data"])
        links = document.get("links", {})
        next_value = links.get("next") if isinstance(links, dict) else None
        if next_value is None:
            return documents
        next_endpoint = _valid_app_store_pagination_endpoint(next_value)
        if next_endpoint is None:
            raise ValueError("App Store Connect pagination link is invalid")
    raise ValueError("App Store Connect pagination exceeded its limit")


def _capture_app_store_documents(cfg, root: Path, ledger: dict, known: set[str], *, documents: dict,
                                 captured_on: str) -> tuple[list[dict], bool]:
    changed, entries = False, []
    for endpoint, document in documents.items():
        source = _app_store_source_for_endpoint(endpoint)
        if source is None:
            continue
        if isinstance(document, dict) and isinstance(document.get("data"), list):
            rows = document["data"]
        elif isinstance(document, list):
            rows = document
        else:
            rows = [document]
        for row in rows:
            if not isinstance(row, dict) or not isinstance(row.get("id"), str):
                raise ValueError("App Store Connect item has no valid id")
            item_id = row["id"]
            if not _ITEM_ID.fullmatch(item_id):
                raise ValueError("App Store Connect item id is invalid")
            _write_cache(cfg, root, source, item_id, row)
            identifier = f"{source}:{item_id}"
            if identifier not in known:
                entry = {"id": identifier, "source": source, "sourceId": item_id,
                         "captured": captured_on}
                ledger["entries"].append(entry)
                known.add(identifier)
                entries.append(entry)
                changed = True
    return entries, changed


def import_app_store_export(cfg, root: Path, *, documents: dict, today: str | None = None) -> list[dict]:
    """Import offline endpoint documents using the same cache and ledger shape as ASC."""
    if not isinstance(documents, dict):
        raise ValueError("App Store Connect export documents must be a mapping")
    with _ledger_lock(cfg, root):
        ledger = read_ledger(cfg, root)
        entries, changed = _capture_app_store_documents(
            cfg, root, ledger, {entry["id"] for entry in ledger["entries"]}, documents=documents,
            captured_on=_today(today),
        )
        if changed:
            _write_ledger(cfg, root, ledger)
        return entries


def capture(cfg, root: Path, *, runner=None, app_store_fetcher=None,
            today: str | None = None) -> list[dict]:
    """Capture each configured adapter, retaining raw content only in cache."""
    captured_on = _today(today)
    run = runner or (lambda argv: _default_runner(root, argv))
    app_store = _app_store_config(cfg)
    app_store_fetch = None
    if app_store is not None:
        # This refusal is a configuration/security failure, not an empty or
        # failed remote source.  Check it before any cache or ledger mutation.
        _app_store_key_path(cfg, root)
        app_store_fetch = app_store_fetcher or _default_app_store_fetcher(cfg, root)
    try:
        _check_cache_untracked(cfg, root)
    except ValueError as exc:
        return [{"id": source["id"], "adapter": source["adapter"],
                 "ok": source["adapter"] == "manual",
                 "reason": "" if source["adapter"] == "manual" else str(exc), "captured": 0}
                for source in cfg.feedback_sources()]
    with _ledger_lock(cfg, root):
        return _capture_locked(cfg, root, run, captured_on, app_store_fetch)


def _capture_locked(cfg, root: Path, run, captured_on: str, app_store_fetcher) -> list[dict]:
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
    app_store = _app_store_config(cfg)
    if app_store is None:
        statuses.extend({"id": f"app-store-connect:{source}", "adapter": "app_store_connect",
                         "ok": True, "reason": "", "state": "not configured",
                         "captured": None}
                        for source in _ASC_ENDPOINTS)
    else:
        fetch = app_store_fetcher
        for kind in app_store["sources"]:
            try:
                resources, _ = _ASC_ENDPOINTS[kind]
                documents = {
                    _app_store_endpoint(app_store["app_id"], resource): _app_store_documents(
                        fetch, _app_store_endpoint(app_store["app_id"], resource)
                    )
                    for resource in resources
                }
                _, app_store_changed = _capture_app_store_documents(
                    cfg, root, ledger, known, documents=documents, captured_on=captured_on)
                changed = changed or app_store_changed
                statuses.append({"id": f"app-store-connect:{kind}", "adapter": "app_store_connect",
                                 "ok": True, "reason": "", "captured": sum(len(rows) for rows in documents.values())})
            except (OSError, ValueError, TypeError, json.JSONDecodeError) as exc:
                statuses.append({"id": f"app-store-connect:{kind}", "adapter": "app_store_connect",
                                 "ok": False, "reason": str(exc), "captured": 0})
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


def _normalized(value: str) -> str:
    # Words only: punctuation and spacing changes do not disguise copied text.
    return " ".join(re.findall(r"\w+", value.casefold()))


def _read_theme_ledger(cfg, root: Path) -> dict:
    path = theme_ledger_path(cfg, root)
    if not path.exists():
        return {"schema": 1, "proposals": [], "themes": [], "resolutions": []}
    try:
        value = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=_unique_keys)
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise ValueError("theme ledger is not valid JSON") from exc
    if (not isinstance(value, dict) or set(value) != {"schema", "proposals", "themes", "resolutions"}
            or value["schema"] != 1
            or not all(isinstance(value[field], list) for field in ("proposals", "themes", "resolutions"))):
        raise ValueError("theme ledger has an unsupported shape")
    proposal_ids, theme_ids = set(), set()
    for proposal in value["proposals"]:
        if (not isinstance(proposal, dict)
                or set(proposal) != {"id", "item", "capability", "label", "by", "proposed"}
                or not isinstance(proposal["id"], str) or not re.fullmatch(r"tp-[0-9a-f]{8}", proposal["id"])
                or proposal["id"] in proposal_ids):
            raise ValueError("theme ledger proposal is invalid")
        proposal_ids.add(proposal["id"])
        if not all(isinstance(proposal[field], str) and proposal[field].strip()
                   for field in ("item", "capability", "label", "by", "proposed")):
            raise ValueError("theme ledger proposal is invalid")
    for theme in value["themes"]:
        if (not isinstance(theme, dict)
                or set(theme) != {"id", "capability", "label", "aliases", "by", "confirmed"}
                or not isinstance(theme["id"], str) or not re.fullmatch(r"theme-[0-9a-f]{8}", theme["id"])
                or theme["id"] in theme_ids
                or not all(isinstance(theme[field], str) and theme[field].strip()
                           for field in ("capability", "label", "by", "confirmed"))
                or not isinstance(theme["aliases"], list)
                or not all(isinstance(alias, str) and _normalized(alias) for alias in theme["aliases"])):
            raise ValueError("theme ledger theme is invalid")
        theme_ids.add(theme["id"])
    resolved = set()
    for resolution in value["resolutions"]:
        if (not isinstance(resolution, dict)
                or set(resolution) != {"proposal", "theme", "by", "confirmed"}
                or resolution["proposal"] not in proposal_ids or resolution["theme"] not in theme_ids
                or resolution["proposal"] in resolved
                or not all(isinstance(resolution[field], str) and resolution[field].strip()
                           for field in ("by", "confirmed"))):
            raise ValueError("theme ledger resolution is invalid")
        resolved.add(resolution["proposal"])
    return value


def _write_theme_ledger(cfg, root: Path, ledger: dict) -> None:
    # Re-read validation before an atomic replacement, just like the feedback ledger.
    checked = _read_theme_value(ledger)
    _atomic_write(theme_ledger_path(cfg, root), (
        json.dumps(checked, sort_keys=True, ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8"))


def _read_theme_value(value: dict) -> dict:
    """Validate an in-memory theme ledger through the same strict reader."""
    # The reader intentionally owns validation.  A private temporary file is
    # unnecessary: validate a byte-for-byte independent object instead.
    if not isinstance(value, dict):
        raise ValueError("theme ledger has an unsupported shape")
    required = {"schema", "proposals", "themes", "resolutions"}
    if set(value) != required:
        raise ValueError("theme ledger has an unsupported shape")
    # Validate all fields without mutating the on-disk ledger.
    encoded = json.dumps(value, ensure_ascii=False)
    parsed = json.loads(encoded, object_pairs_hook=_unique_keys)
    # Inline the reader's validation on an isolated temporary-like value.
    if parsed["schema"] != 1 or not all(isinstance(parsed[field], list)
                                          for field in ("proposals", "themes", "resolutions")):
        raise ValueError("theme ledger has an unsupported shape")
    # These checks mirror the content conditions above and avoid a write-before-check.
    proposal_ids = {row.get("id") for row in parsed["proposals"] if isinstance(row, dict)}
    theme_ids = {row.get("id") for row in parsed["themes"] if isinstance(row, dict)}
    if len(proposal_ids) != len(parsed["proposals"]) or len(theme_ids) != len(parsed["themes"]):
        raise ValueError("theme ledger has duplicate ids")
    for row in parsed["proposals"]:
        if (not isinstance(row, dict) or set(row) != {"id", "item", "capability", "label", "by", "proposed"}
                or not isinstance(row.get("id"), str) or not re.fullmatch(r"tp-[0-9a-f]{8}", row["id"])
                or not all(isinstance(row.get(field), str) and row[field].strip()
                           for field in ("item", "capability", "label", "by", "proposed"))):
            raise ValueError("theme ledger proposal is invalid")
    for row in parsed["themes"]:
        if (not isinstance(row, dict) or set(row) != {"id", "capability", "label", "aliases", "by", "confirmed"}
                or not isinstance(row.get("id"), str) or not re.fullmatch(r"theme-[0-9a-f]{8}", row["id"])
                or not all(isinstance(row.get(field), str) and row[field].strip()
                           for field in ("capability", "label", "by", "confirmed"))
                or not isinstance(row.get("aliases"), list)
                or not all(isinstance(alias, str) and _normalized(alias) for alias in row["aliases"])):
            raise ValueError("theme ledger theme is invalid")
    if any(not isinstance(row, dict) or set(row) != {"proposal", "theme", "by", "confirmed"}
           or row.get("proposal") not in proposal_ids or row.get("theme") not in theme_ids
           for row in parsed["resolutions"]):
        raise ValueError("theme ledger resolution is invalid")
    return parsed


def _theme_label(cfg, root: Path, item: str, label: str) -> str:
    if not isinstance(label, str) or not _normalized(label):
        raise ValueError("theme label must contain words")
    entry = next((entry for entry in read_ledger(cfg, root)["entries"] if entry["id"] == item), None)
    if entry is None:
        raise ValueError(f"unknown feedback item {item!r}")
    if _cache_payload(cfg, root, entry["source"], entry["sourceId"]) is None:
        raise ValueError("could not load raw feedback to check theme label")
    raw = _raw_text(cfg, root, entry)
    if not _normalized(raw):
        raise ValueError("could not load raw feedback to check theme label")
    if (_normalized(label) in _normalized(raw)
            or _summary_copied_from_raw(label, raw)):
        raise ValueError("theme label appears copied from raw feedback")
    return label.strip()


def add_theme_proposal(cfg, root: Path, *, item: str, capability: str, label: str, by: str,
                       today: str | None = None) -> dict:
    """Record a private-text-free theme proposal for an existing feedback item."""
    if not isinstance(capability, str) or not capability.strip() or not _WATCHER_NAME.fullmatch(by):
        raise ValueError("theme proposal capability and author are invalid")
    with _ledger_lock(cfg, root):
        label = _theme_label(cfg, root, item, label)
        ledger = _read_theme_ledger(cfg, root)
        for _ in range(8):
            proposal_id = f"tp-{secrets.token_hex(4)}"
            if proposal_id not in {row["id"] for row in ledger["proposals"]}:
                break
        else:
            raise ValueError("could not choose an unused theme proposal id")
        proposal = {"id": proposal_id, "item": item, "capability": capability, "label": label,
                    "by": by, "proposed": _stamp(today)}
        ledger["proposals"].append(proposal)
        _write_theme_ledger(cfg, root, ledger)
        return proposal


def confirm_theme(cfg, root: Path, *, proposal_id: str, by: str, today: str | None = None,
                  merge_into: str | None = None) -> dict:
    """Confirm a proposal, optionally retaining its label as an alias of another theme."""
    if not _WATCHER_NAME.fullmatch(by):
        raise ValueError("theme confirmer name is invalid")
    with _ledger_lock(cfg, root):
        ledger = _read_theme_ledger(cfg, root)
        proposal = next((row for row in ledger["proposals"] if row["id"] == proposal_id), None)
        if proposal is None:
            raise ValueError(f"unknown theme proposal {proposal_id!r}")
        prior = next((row for row in ledger["resolutions"] if row["proposal"] == proposal_id), None)
        if prior is not None:
            return next(row for row in ledger["themes"] if row["id"] == prior["theme"])
        if merge_into is None:
            for _ in range(8):
                theme_id = f"theme-{secrets.token_hex(4)}"
                if theme_id not in {row["id"] for row in ledger["themes"]}:
                    break
            else:
                raise ValueError("could not choose an unused theme id")
            theme = {"id": theme_id, "capability": proposal["capability"], "label": proposal["label"],
                     "aliases": [], "by": by, "confirmed": _stamp(today)}
            ledger["themes"].append(theme)
        else:
            theme = next((row for row in ledger["themes"] if row["id"] == merge_into), None)
            if theme is None or theme["capability"] != proposal["capability"]:
                raise ValueError("merge target must be a confirmed theme for the same capability")
            normalized = _normalized(proposal["label"])
            if normalized not in {_normalized(value) for value in [theme["label"], *theme["aliases"]]}:
                theme["aliases"].append(proposal["label"])
        ledger["resolutions"].append({"proposal": proposal_id, "theme": theme["id"], "by": by,
                                      "confirmed": _stamp(today)})
        _write_theme_ledger(cfg, root, ledger)
        return dict(theme)


def match_confirmed_themes(cfg, root: Path, *, item: str, capability: str,
                           candidates: list[str]) -> list[dict]:
    """Match normalized candidate labels against confirmed labels and aliases."""
    if item not in {entry["id"] for entry in read_ledger(cfg, root)["entries"]}:
        raise ValueError(f"unknown feedback item {item!r}")
    if not isinstance(candidates, list) or not all(isinstance(value, str) for value in candidates):
        raise ValueError("theme candidates must be a list of strings")
    wanted = {_normalized(value) for value in candidates if _normalized(value)}
    if not wanted:
        return []
    ledger = _read_theme_ledger(cfg, root)
    return [{"id": theme["id"], "label": theme["label"], "state": "matched"}
            for theme in ledger["themes"] if theme["capability"] == capability
            and wanted & {_normalized(value) for value in [theme["label"], *theme["aliases"]]}]


def confirmed_theme_labels(cfg, root: Path, capability: str) -> list[str]:
    """Return confirmed, private-text-free labels for one product capability."""
    return sorted(
        theme["label"] for theme in _read_theme_ledger(cfg, root)["themes"]
        if theme["capability"] == capability
    )


def _summary_copied_from_raw(summary: str, raw: str) -> bool:
    normalized_summary, normalized_raw = _normalized(summary), _normalized(raw)
    if normalized_summary and normalized_summary in normalized_raw:
        return True
    words, raw_words = normalized_summary.split(), normalized_raw.split()
    if len(words) < 6:
        return False
    runs = {tuple(raw_words[index:index + 6]) for index in range(len(raw_words) - 5)}
    return any(tuple(words[index:index + 6]) in runs for index in range(len(words) - 5))


def _capability_ids(graph) -> set[str]:
    if graph is None:
        return set()
    return {group.id for group in graph.groups if group.kind == "capability"}


def add_draft(cfg, root: Path, item: str, *, capability: str, verdict: str, clause: str,
              spec: str, reason: str, summary: str, by: str, today: str | None = None,
              write: bool = True, graph=None) -> dict:
    """Append a locally authored, vision-cited feedback proposal to the ledger."""
    if not _WATCHER_NAME.fullmatch(by):
        raise ValueError("drafter name must match [A-Za-z0-9._-]{1,64}")
    if write:
        with _ledger_lock(cfg, root):
            return _add_draft(cfg, root, item, capability, verdict, clause, spec,
                              reason, summary, by, today, True, graph)
    return _add_draft(cfg, root, item, capability, verdict, clause, spec,
                      reason, summary, by, today, False, graph)


def _add_draft(cfg, root, item, capability, verdict, clause, spec, reason, summary,
               by, today, write, graph) -> dict:
    ledger = read_ledger(cfg, root)
    if item not in {entry["id"] for entry in ledger["entries"]}:
        raise ValueError(f"unknown feedback item {item!r}")
    vision, _ = load_vision(cfg, root)
    if vision is None:
        raise ValueError("a verdict must cite a vision clause; no vision file is configured")
    if vision.clause(clause) is None:
        raise ValueError(f"unknown vision clause {clause!r}")
    if capability != "none" and graph is None:
        raise ValueError("no current graph to check the capability against; run "
                         "refresh, or draft with --capability none")
    if capability != "none" and capability not in _capability_ids(graph):
        raise ValueError(f"unknown capability {capability!r}")
    draft = {
        "item": item, "capability": capability, "verdict": verdict, "clause": clause,
        "spec": spec, "reason": reason, "summary": summary, "by": by,
        "drafted": _stamp(today),
    }
    draft = _validate_draft(draft, {entry["id"] for entry in ledger["entries"]})
    if _summary_copied_from_raw(summary, _raw_text(cfg, root, next(
            entry for entry in ledger["entries"] if entry["id"] == item))):
        raise ValueError("draft summary appears copied from raw feedback")
    if write:
        ledger.setdefault("drafts", []).append(draft)
        _write_ledger(cfg, root, ledger)
    return draft


def triage_queue(cfg, root: Path, graph=None) -> dict:
    """Return only local cache data a watcher needs to draft feedback proposals."""
    ledger = read_ledger(cfg, root)
    drafted = {draft["item"] for draft in ledger.get("drafts", [])}
    vision, _ = load_vision(cfg, root)
    clauses = [] if vision is None else [
        clause.id for section in ("pillars", "anti-patterns", "non-goals")
        for clause in vision.clauses(section)
    ]
    return {
        "untriaged": [
            {"id": entry["id"], "source": entry["source"], "sourceId": entry["sourceId"],
             "captured": entry["captured"], "text": _raw_text(cfg, root, entry)}
            for entry in ledger["entries"] if entry["id"] not in drafted
        ],
        "vision": {"path": None if vision is None else vision.path, "clauses": clauses},
        "capabilities": sorted(_capability_ids(graph)),
    }


def record_watcher_sighting(cfg, root: Path, by: str) -> dict:
    if not _WATCHER_NAME.fullmatch(by):
        raise ValueError("watcher name must match [A-Za-z0-9._-]{1,64}")
    sighting = {"by": by, "seen": datetime.now(timezone.utc).isoformat()}
    directory = _cache_dir(cfg, root)
    directory.mkdir(parents=True, exist_ok=True)
    _ensure_cache_ignored(directory)
    _atomic_write(directory / "watcher.json", (
        json.dumps(sighting, sort_keys=True, ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8"))
    return sighting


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
    drafts, seen_drafts = [], set()
    for ledger in ledgers:
        for draft in ledger.get("drafts", []):
            key = json.dumps(draft, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
            if key not in seen_drafts:
                seen_drafts.add(key)
                drafts.append(draft)
    merged = {"schema": 1, "entries": entries}
    if drafts:
        merged["drafts"] = drafts
    patterns, seen_patterns = [], set()
    for ledger in ledgers:
        for pattern in ledger.get("patterns", []):
            key = json.dumps(pattern, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
            if key not in seen_patterns:
                seen_patterns.add(key)
                patterns.append(pattern)
    if patterns:
        merged["patterns"] = patterns
        merged["schema"] = 2
    rulings, seen_rulings = [], set()
    for ledger in ledgers:
        for ruling in ledger.get("rulings", []):
            key = json.dumps(ruling, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
            if key not in seen_rulings:
                seen_rulings.add(key)
                rulings.append(ruling)
    if rulings:
        merged["rulings"] = rulings
    return json.dumps(merged, sort_keys=True,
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

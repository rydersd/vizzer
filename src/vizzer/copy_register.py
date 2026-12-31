"""Append-only decisions for multi-catalog interface copy.

The register deliberately records decisions rather than a catalog snapshot, so
two branches can retain independent changes with Git's union merge driver.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from functools import lru_cache
import json
import os
from pathlib import Path
import re
import secrets

from .config import COPY_AUTHOR, Config, is_automated_reviewer
from .copy_inventory import (CopyInventoryError, _catalog_snapshot, _confirmation_lock,
                             _read_regular_file, _story_flags, _story_sources)
from .copy_wording import digest, fold_review, wording


_EVENT_FIELDS = {"id", "at", "by", "action", "catalog", "key", "basis", "fields"}
_COPY_FIELDS = {"kind", "category", "story", "rule"}
_WORD_FIELDS = (_EVENT_FIELDS - {"fields"}) | {"language", "form", "was", "text"}
_DISCUSSION = {"flag": {"language", "topic", "note"},
               "answer": {"language", "note", "flag"}, "close": {"language", "note", "flag"}}
_CONTROL = re.compile(r"[\x00-\x09\x0b-\x1f\x7f-\x9f\ud800-\udfff]")
_EVENT_ID = re.compile(r"[0-9a-f]{16}\Z")
_SHA256 = re.compile(r"[0-9a-f]{64}\Z")
_CATALOG_ID = re.compile(r"[a-z0-9-]+\Z")
_STAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[.]\d{6}Z\Z")


class StaleCopyError(CopyInventoryError):
    def __init__(self, entries: list[dict]):
        self.entries = entries
        labels = ", ".join(f"{row['catalog']}/{row['key']}" for row in entries)
        super().__init__(f"{labels} changed. Check the new text before saving again.")


def _check_text(text: object, context: str) -> None:
    if (not isinstance(text, str) or not text.strip() or len(text) > 5000 or _CONTROL.search(text)):
        raise CopyInventoryError(f"{context} needs 1–5000 characters of text, with no controls except newlines")


def _check_reason(reason: object, context: str) -> None:
    if (not isinstance(reason, str) or not reason or reason != reason.strip() or len(reason) > 500
            or _CONTROL.search(reason) or len(reason.splitlines()) != 1):
        raise CopyInventoryError(f"{context} needs a trimmed single-line reason of 1–500 characters")


def _check_value(field: str, value: object, *, allow_null: bool, context: str) -> str | None:
    if value is None and allow_null:
        return None
    if not isinstance(value, str):
        raise CopyInventoryError(f"{context} {field} must be a string or null")
    if value != value.strip() or not value or "\n" in value or "\r" in value:
        raise CopyInventoryError(f"{context} {field} must be a trimmed single-line value")
    limit = 500 if field == "rule" else 120
    if len(value) > limit:
        raise CopyInventoryError(f"{context} {field} is too long")
    if field in {"kind", "category"} and ";" in value:
        raise CopyInventoryError(f"{context} {field} must not contain ';'")
    if field == "story" and not value.startswith("story:"):
        raise CopyInventoryError(f"{context} story must start with 'story:'")
    return value


def _register_location(root: Path, cfg: Config, *, create_parent: bool) -> tuple[int | None, str, Path]:
    from .copy_inventory import _open_directory, _relative_path

    relative = _relative_path(cfg.get("interface_copy.register_path"), "copy register path")
    if relative.suffix != ".jsonl":
        raise CopyInventoryError("copy register path must end in .jsonl")
    folder = _open_directory(root, relative.parts[:-1], "copy register path", create=create_parent,
                             missing_ok=not create_parent)
    return folder, relative.name, relative


def _parse_stamp(value: object, context: str) -> datetime:
    if not isinstance(value, str) or not _STAMP.fullmatch(value):
        raise CopyInventoryError(f"{context} at must be UTC with microseconds")
    try:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise CopyInventoryError(f"{context} at must be UTC with microseconds") from exc


def _unique_object(pairs: list[tuple[object, object]]) -> dict:
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate key {key!r}")
        result[key] = value
    return result


def _validate_event(value: object, line: int) -> dict:
    context = f"copy register line {line}"
    action = value.get("action") if isinstance(value, dict) else None
    if action not in ("set", "propose", "approve", "return", *_DISCUSSION):
        raise CopyInventoryError(f"{context} has an invalid action")
    expected = _EVENT_FIELDS if action == "set" else _WORD_FIELDS
    if action in _DISCUSSION:
        expected = (_EVENT_FIELDS - {"fields", "basis"}) | _DISCUSSION[action]
    elif action == "return":
        expected = expected | {"reason"}
    if set(value) != expected:
        raise CopyInventoryError(f"{context} has missing or unknown fields")
    if not isinstance(value["id"], str) or not _EVENT_ID.fullmatch(value["id"]):
        raise CopyInventoryError(f"{context} id must be 16 lowercase hex characters")
    _parse_stamp(value["at"], context)
    if not isinstance(value["by"], str) or not COPY_AUTHOR.fullmatch(value["by"]):
        raise CopyInventoryError(f"{context} by is invalid")
    if not isinstance(value["catalog"], str) or not _CATALOG_ID.fullmatch(value["catalog"]):
        raise CopyInventoryError(f"{context} catalog is invalid")
    if not isinstance(value["key"], str) or not value["key"]:
        raise CopyInventoryError(f"{context} key is invalid")
    if action in _DISCUSSION:
        if action != "flag" and (not isinstance(value["flag"], str) or not _EVENT_ID.fullmatch(value["flag"])):
            raise CopyInventoryError(f"{context} flag must be 16 lowercase hex characters")
        language, note = value["language"], value["note"]
        if not isinstance(language, str) or not re.fullmatch(r"[A-Za-z0-9-]*", language):
            raise CopyInventoryError(f"{context} language is invalid")
        if action == "flag" and value["topic"] not in ("meaning", "culture", "length", "other"):
            raise CopyInventoryError(f"{context} topic must be meaning, culture, length or other")
        if (not isinstance(note, str) or (not note and action != "close") or note != note.strip()
                or len(note) > 1000 or _CONTROL.search(note)):
            raise CopyInventoryError(f"{context} needs a trimmed note of 1–1000 characters, "
                                     "with no controls except newlines (optional when closing)")
        return value
    if not isinstance(value["basis"], str) or not _SHA256.fullmatch(value["basis"]):
        raise CopyInventoryError(f"{context} basis must be a sha256 hex string")
    if action != "set":
        code, form, was = value["language"], value["form"], value["was"]
        if not isinstance(code, str) or not re.fullmatch(r"[A-Za-z0-9-]+", code):
            raise CopyInventoryError(f"{context} language is invalid")
        if not isinstance(form, str) or not re.fullmatch(r"(?:[\w-]+(?:[.][\w-]+)*)?", form):
            raise CopyInventoryError(f"{context} form is invalid")
        if was is not None and (not isinstance(was, str) or not _SHA256.fullmatch(was)):
            raise CopyInventoryError(f"{context} was must be a sha256 hex string or null")
        _check_text(value["text"], context)
        if action == "return":
            _check_reason(value["reason"], context)
        return value
    fields = value["fields"]
    if not isinstance(fields, dict) or not fields or set(fields) - _COPY_FIELDS:
        raise CopyInventoryError(f"{context} fields are invalid")
    checked = {}
    for field, field_value in fields.items():
        checked[field] = _check_value(field, field_value, allow_null=True, context=context)
    return {**value, "fields": checked}


def _register_bytes(folder_fd: int | None, name: str) -> bytes:
    if folder_fd is None:
        return b""
    try:
        return _read_regular_file(folder_fd, name, "copy register")
    except CopyInventoryError as exc:
        if isinstance(exc.__cause__, FileNotFoundError):
            return b""
        raise


def _read_events(payload: bytes) -> list[dict]:
    events: dict[str, dict] = {}
    # Not splitlines(): a key may hold U+2028 and similar, which JSON leaves as is.
    for number, line in enumerate(payload.split(b"\n"), 1):
        if not line.strip():
            continue
        try:
            value = json.loads(line.decode("utf-8"), object_pairs_hook=_unique_object)
        except (ValueError, RecursionError) as exc:
            raise CopyInventoryError(f"copy register line {number} is not valid JSON") from exc
        event = _validate_event(value, number)
        existing = events.get(event["id"])
        if existing is not None and existing != event:
            raise CopyInventoryError(f"copy register line {number} repeats id {event['id']} with different data")
        events[event["id"]] = event
    return sorted(events.values(), key=lambda event: (event["at"], event["id"]))


def _rule_table(cfg: Config) -> tuple:
    names = ("note", "text", "key", "kind", "category")
    return tuple(tuple(rule.get(name) for name in names) for rule in cfg.data.get("copy_rule", []))


# Matching every rule against every string is the slow part of a read, and
# neither changes between saves. Config.load has already checked each pattern.
@lru_cache(maxsize=1 << 15)
def _rule_values(rules: tuple, note: str, text: str, key: str) -> tuple[str | None, str | None]:
    found: list[str | None] = [None, None]
    for *patterns, kind, category in rules:
        if all(pattern is None or re.search(pattern, value)
               for pattern, value in zip(patterns, (note, text, key))):
            found = [found[0] or kind, found[1] or category]
            if all(found):
                break
    return found[0], found[1]


def fold_copy_fields(root: Path, cfg: Config, entries: list[dict], source: str, languages: list[str]) -> None:
    """Apply configured rules and registered decisions to multi-catalog entries."""
    folder_fd, name, _ = _register_location(Path(root), cfg, create_parent=False)
    try:
        events = _read_events(_register_bytes(folder_fd, name))
    finally:
        if folder_fd is not None:
            os.close(folder_fd)
    _fold(cfg, entries, source, languages, events)


def _discuss(threads: dict, event: dict) -> None:
    # Merged branches may close a discussion twice, or answer one before its
    # flag. Only a new change has to find it open.
    thread = threads.setdefault(event["language"], {"id": None, "open": False, "topic": "other", "notes": []})
    if event["action"] == "flag":
        if not thread["open"]:
            thread["id"] = event["id"]
        thread.update(open=True, topic=event["topic"])
    elif event["action"] == "close" and event["flag"] == thread["id"]:
        thread["open"] = False
    thread["notes"].append({field: event[field] for field in ("by", "at", "action", "note")})


class _ReviewHistory:
    def __init__(self):
        self.proposers = {}
        self.decided = set()

    def record(self, event: dict) -> None:
        # Everyone who proposed this wording stays its author, whoever proposes it next.
        wording = (event["catalog"], event["key"], event["language"], event["form"], event["text"])
        if event["action"] == "propose":
            self.proposers.setdefault(wording, set()).add(event["by"])
        elif not is_automated_reviewer(event["by"]):
            self.decided.add(wording)


def _fold(cfg: Config, entries: list[dict], source: str, languages: list[str], events: list[dict],
          *, batch_sources: dict | None = None, history: _ReviewHistory | None = None) -> dict:
    """For writes, fill batch_sources only for its requested rows, keeping snapshots off the page."""
    fields, words, discussions = {}, {}, {}
    for event in events:
        key = event["catalog"], event["key"]
        if event["action"] == "set":
            for field in event["fields"]:
                fields.setdefault(key, {})[field] = event
        elif event["action"] in _DISCUSSION:
            # Like wording, a discussion waits unseen while its language is not configured.
            if not event["language"] or event["language"] in cfg.get("interface_copy.languages"):
                _discuss(discussions.setdefault(key, {}), event)
        elif batch_sources is None or key in batch_sources:
            words.setdefault(key, {})[event["language"], event["form"]] = event
            if history is not None:
                history.record(event)
    rules = _rule_table(cfg)
    for entry in entries:
        key = entry["catalog"], entry["key"]
        if key in discussions:
            entry["discussion"] = discussions[key]
        comment = entry.pop("_copy_comment", {})
        kind, category = _rule_values(rules, entry.get("note", ""), entry["text"], entry["key"])
        matched = {"kind": kind, "category": category}
        latest = fields.get(key, {})
        set_values = {name: event["fields"][name] for name, event in latest.items()}
        sources: dict[str, str] = {}
        for field, default in (("kind", "label"), ("category", "uncategorized"), ("rule", "")):
            if field in set_values and set_values[field] is not None:
                entry[field] = set_values[field]
                sources[field] = "set"
            elif field in comment:
                entry[field] = comment[field]
                sources[field] = "comment"
            elif matched.get(field):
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
        # Story flags depend on every row's metadata. Wording and versions
        # belong only to the rows being read or checked by this request.
        if batch_sources is None or key in batch_sources:
            snapshot = fold_review(entry, source, languages, words.get(key, {}),
                                   {name: event["id"] for name, event in latest.items()},
                                   for_write=batch_sources is not None)
            if batch_sources is not None:
                batch_sources[key] = snapshot
    return words


def _waiting_events(entries, words):
    for row in entries:
        winners = words.get((row["catalog"], row["key"]), {})
        for code, forms in row["review"].items():
            for form, review in forms.items():
                if review["state"] == "approved" and review["waiting"]:
                    yield dict(winners[code, form], deviceForms=row.get("deviceForms", ()))


def waiting_approvals(root: Path, cfg: Config) -> tuple[str, dict]:
    """Pair the page's waiting decisions with their winning events, privately."""
    if not cfg.get("copy_catalog"):
        raise CopyInventoryError("copy apply requires copy_catalog")
    folder, name, _ = _register_location(root, cfg, create_parent=False)
    if folder is None:
        return "", {}
    try:
        # Don't create a lock file just to preview a project with no register.
        try:
            os.stat(name, dir_fd=folder, follow_symlinks=False)
        except FileNotFoundError:
            return "", {}
        with _confirmation_lock(folder, name):
            events = _read_events(_register_bytes(folder, name))
            entries, _, languages, source, _ = _catalog_snapshot(root, cfg)
            words = _fold(cfg, entries, source, languages, events)
            pending = {}
            for event in _waiting_events(entries, words):
                pending.setdefault(event["catalog"], []).append(event)
            return source, pending
    finally:
        os.close(folder)


def _fields(change: dict, stories: dict, seen: set) -> dict:
    catalog, key = change["catalog"], change["key"]
    updates = {field: change[field] for field in _COPY_FIELDS if field in change}
    if not updates:
        raise CopyInventoryError(f"copy change {catalog}/{key} has no fields")
    checked = {}
    for field, value in updates.items():
        if field == "story" and isinstance(value, str) and value and not value.startswith("story:"):
            value = f"story:{value}"
        checked[field] = _check_value(field, value, allow_null=True, context=f"copy change {catalog}/{key}")
        if field == "story" and checked[field] is not None:
            story = checked[field]
            if story not in stories:
                raise CopyInventoryError(f"copy change {catalog}/{key} names unknown Story {story}")
            checked[field] = story
        target = catalog, key, field
        if target in seen:
            raise CopyInventoryError(f"copy change repeats {catalog}/{key} field {field}")
        seen.add(target)
    return checked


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
    try:
        current = _read_regular_file(folder_fd, name, name).decode("utf-8")
    except CopyInventoryError as exc:
        if isinstance(exc.__cause__, FileNotFoundError):
            current = ""
        else:
            raise
    if line not in current.splitlines():
        separator = "" if not current or current.endswith("\n") else "\n"
        _write_bytes(folder_fd, name, f"{current}{separator}{line}\n".encode("utf-8"))


def _check_verdict(change: dict, entry: dict, english: dict, by: str, label: str,
                   history: _ReviewHistory) -> None:
    language, form = change["language"], change.get("form", "")
    current = entry["review"][language][form]
    wording = (entry["catalog"], entry["key"], language, form, current["text"])
    if wording in history.decided:
        raise CopyInventoryError(f"A person has already decided {label}.")
    if by in history.proposers.get(wording, ()):
        raise CopyInventoryError(f"{by} cannot review its own proposal for {label}.")
    threads = entry.get("discussion", {})
    if any(threads.get(code, {}).get("open") for code in ("", language)):
        raise CopyInventoryError(f"There is an open discussion for {label}.")
    if change.get("text") != current["text"]:
        raise CopyInventoryError(f"The translation for {label} does not match the text reviewed.")
    expected = next(iter(english.values())) if len(english) == 1 else english.get(form, english)
    if change.get("english") != expected:
        raise CopyInventoryError(f"The English for {label} does not match the text reviewed.")


def _word_change(change: dict, entry: dict, cfg: Config, source: str, by: str, seen: set,
                 *, snapshot: tuple[dict, str], history: _ReviewHistory | None, review_languages: set[str]) -> dict:
    action, language, form = change["action"], change.get("language"), change.get("form", "")
    row = entry["catalog"], entry["key"]
    if not isinstance(language, str) or language not in [source, *cfg.get("interface_copy.languages")]:
        raise CopyInventoryError(f"Language {language!r} is not configured for review of {'/'.join(row)}.")
    forms = entry["review"][language]
    if not isinstance(form, str) or form not in forms:
        choices = ", ".join(repr(name) for name in forms)
        raise CopyInventoryError(f"Unknown {language} form {form!r} for {'/'.join(row)}. Choose from {choices}.")
    target = (*row, language, form)
    label = "/".join(part for part in target if part)
    if target in seen:
        raise CopyInventoryError(f"Repeated wording change for {label}")
    seen.add(target)
    english, english_basis = snapshot
    if action == "propose":
        text = change.get("text")
    else:
        if language not in review_languages:
            raise CopyInventoryError(f"{by} cannot review {language} for {label}.")
        current = forms[form]
        if history is not None:
            _check_verdict(change, entry, english, by, label, history)
        # A person can override either automated verdict on the reviewed
        # wording, even when it has not reached the app.
        use_review = (current["state"] == "proposed" or is_automated_reviewer(current["by"])
                      or (action == "return" and current["waiting"]))
        text = current["text"] if use_review else current["inApp"]
        # A page from before automated reviews shows the app's text here.
        if (history is None and current["state"] == "sent back" and is_automated_reviewer(current["by"])
                and text != current["inApp"] and change.get("reviewed") is not True):
            raise CopyInventoryError(f"This page shows an older text for {label}. Reload it first.")
        if not text:
            raise CopyInventoryError(f"{label} has no text to review")
    _check_text(text, label)
    try:
        result = wording(entry, source, language, form, action, text, english, english_basis)
    except CopyInventoryError as exc:
        raise CopyInventoryError(f"{label}: {exc}") from exc
    if action == "return":
        reason = change.get("reason")
        _check_reason(reason, label)
        result["reason"] = reason
    return result


def _batch(changes: list, mode: str, known: dict) -> tuple[list, dict]:
    """Resolve the target rows before computing their versions."""
    allowed = {"set": _COPY_FIELDS, "propose": {"language", "form", "text"},
               "approve": {"language", "form"}, "return": {"language", "form", "reason"}, **_DISCUSSION}
    actions = {"set": ("set",), "propose": ("propose",), "discuss": _DISCUSSION,
               "decide": ("approve", "return"), "review": ("approve", "return"), "page": allowed}
    inputs = {"text", "english"} if mode == "review" else {"version"}
    if mode in ("page", "decide"):
        allowed["approve"].add("reviewed")
        allowed["return"].add("reviewed")
    rows, batch = {}, []
    for change in changes:
        if not isinstance(change, dict):
            raise CopyInventoryError("copy change must be an object")
        catalog, key = change.get("catalog"), change.get("key")
        action = change.get("action", mode)
        if not isinstance(action, str) or action not in actions.get(mode, ()):
            raise CopyInventoryError(f"Invalid copy action {action!r} for {catalog}/{key}.")
        extra = set(change) - {"catalog", "key", "action"} - inputs - allowed[action]
        if extra:
            raise CopyInventoryError(f"Copy change for {catalog}/{key} has unknown field {next(iter(extra))!r}.")
        if (not isinstance(catalog, str) or not isinstance(key, str) or not key
                or (catalog, key) not in known):
            raise CopyInventoryError(f"copy change names unknown catalog or key {catalog!r}/{key!r}")
        row = rows[catalog, key] = known[catalog, key]
        if action in _DISCUSSION:
            change = {field: value for field, value in change.items() if field != "version"}
        elif mode in ("page", "decide") or "version" in change:
            if not isinstance(change.get("version"), str) or not change["version"]:
                raise CopyInventoryError(f"{catalog}/{key} needs a version")
        batch.append(({**change, "action": action}, row))
    return batch, rows


def _write_locked(root, cfg, folder_fd, name, relative, changes, by, mode):
    if not isinstance(changes, list) or not changes:
        raise CopyInventoryError("copy changes need a non-empty batch")
    if not isinstance(by, str) or not COPY_AUTHOR.fullmatch(by):
        raise CopyInventoryError("by must match [A-Za-z0-9._-]{1,64}")
    existing = _register_bytes(folder_fd, name)
    events = _read_events(existing)
    entries, _, languages, source, _ = _catalog_snapshot(root, cfg)
    known = {(e["catalog"], e["key"]): e for e in entries}
    batch, rows = _batch(changes, mode, known)
    reviewers = cfg.get("copy_reviewer", [])
    review_languages = {code for r in reviewers if r["name"] == by for code in r["languages"]}
    first = "/".join(next(iter(rows)))
    if mode == "review" and not (is_automated_reviewer(by) and review_languages):
        raise CopyInventoryError(f"{by} is not a configured automated reviewer for {first}.")
    if mode in ("page", "decide") and is_automated_reviewer(by):
        raise CopyInventoryError(f"{by} is an automated reviewer. Use copy review for {first}.")
    # Keep raw comment authority for refolding just the affected rows.
    comments = {key: row["_copy_comment"] for key, row in rows.items()} if mode == "page" else {}
    history = _ReviewHistory() if mode == "review" else None
    batch_sources = dict.fromkeys(rows)
    _fold(cfg, entries, source, languages, events, batch_sources=batch_sources, history=history)
    stale = {(row["catalog"], row["key"]): row for change, row in batch
             if "version" in change and change["version"] != row["version"]}
    # Reading every Story is slow, and only the fields can change its flags.
    # The page keeps the flags it has when the rows come back without them.
    stories = _story_sources(root, cfg) if any(change["action"] == "set" for change, _ in batch) else None
    if stale:
        if stories is not None:
            _story_flags(root, cfg, entries, source, stories)
        raise StaleCopyError(list(stale.values()))

    start = datetime.now(timezone.utc)
    if events:
        last = _parse_stamp(events[-1]["at"], "copy register")
        start = max(start, last + timedelta(microseconds=1))
    additions, seen, discussed = [], set(), set()
    for offset, (change, entry) in enumerate(batch):
        action = change["action"]
        event = {"id": secrets.token_hex(8), "by": by, "action": action,
                 "at": (start + timedelta(microseconds=offset)).strftime("%Y-%m-%dT%H:%M:%S.%fZ"),
                 "catalog": entry["catalog"], "key": entry["key"]}
        if action == "set":
            event.update(fields=_fields(change, stories, seen), basis=digest(entry["text"]))
        elif action in _DISCUSSION:
            event.update({field: change.get(field) for field in _DISCUSSION[action]})
            if event["language"] == source:
                event["language"] = ""  # the text itself
            language = event["language"]
            if not isinstance(language, str):
                raise CopyInventoryError("Discussion language is invalid")
            if language and language not in cfg.get("interface_copy.languages"):
                raise CopyInventoryError(f"Language {language!r} is not configured for review")
            label = "/".join(part for part in (event["catalog"], event["key"], language) if part)
            threads = entry.setdefault("discussion", {})
            if action == "close":
                event["note"] = change.get("note", "")
            if action != "flag":
                thread = threads.get(language, {})
                if not thread.get("open"):
                    raise CopyInventoryError(f"There is no open discussion for {label}.")
                event["flag"] = change.get("flag", thread["id"])
        else:
            snapshot = batch_sources[entry["catalog"], entry["key"]]
            event.update(_word_change(change, entry, cfg, source, by, seen, snapshot=snapshot,
                                      history=history, review_languages=review_languages))
        additions.append(_validate_event(event, len(events) + offset + 1))
        if action in _DISCUSSION:
            if action != "flag" and event["flag"] != threads[language]["id"]:
                raise CopyInventoryError("This discussion was closed and a new one was opened. Check it first.")
            if (label, language) in discussed:
                raise CopyInventoryError(f"Repeated discussion change for {label}.")
            discussed.add((label, language))
            _discuss(threads, event)

    if mode == "page":
        for key, row in rows.items():
            row["_copy_comment"] = comments[key]
        updated = list(rows.values())
        _fold(cfg, updated, source, languages, events + additions)
        result = {"entries": updated}
        if stories is not None:
            result["stories"] = _story_flags(root, cfg, entries, source, stories)
    else:
        result = {"changed": len(additions)}

    payload = "".join(json.dumps(event, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n"
                      for event in additions).encode("utf-8")
    if not events:
        _ensure_line(folder_fd, ".gitattributes", f"{relative.name} merge=union")
    _ensure_line(folder_fd, ".gitignore", f".{name}.lock")
    prefix = existing if not existing or existing.endswith(b"\n") else existing + b"\n"
    _write_bytes(folder_fd, name, prefix + payload)
    return result


def write_copy_changes(root: Path, changes: list[object], *, by: str, mode: str = "page") -> dict:
    """Serialize every decision, from the first snapshot to atomic replacement."""
    root = Path(root)
    cfg = Config.load(root)
    if not cfg.get("copy_catalog"):
        raise CopyInventoryError("copy changes require copy_catalog")
    folder_fd, name, relative = _register_location(root, cfg, create_parent=True)
    assert folder_fd is not None
    try:
        with _confirmation_lock(folder_fd, name):
            cfg = Config.load(root)
            if not cfg.get("copy_catalog") or Path(cfg.get("interface_copy.register_path")) != relative:
                raise CopyInventoryError("Copy settings changed. Reload the page.")
            return _write_locked(root, cfg, folder_fd, name, relative, changes, by, mode)
    finally:
        os.close(folder_fd)


def set_copy_fields(root: Path, changes: list[object], *, by: str) -> dict[str, int]:
    return write_copy_changes(root, changes, by=by, mode="set")


def propose_copy(root: Path, changes: list[object], *, by: str) -> dict[str, int]:
    return write_copy_changes(root, changes, by=by, mode="propose")


def decide_copy(root: Path, changes: list[object], *, by: str) -> dict[str, int]:
    return write_copy_changes(root, changes, by=by, mode="decide")

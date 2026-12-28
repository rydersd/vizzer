"""Preview or carry waiting wording approvals into a clean app checkout."""
from __future__ import annotations

from bisect import bisect_left
import codecs
from contextlib import contextmanager
from copy import deepcopy
from dataclasses import dataclass, field
import json
import os
from pathlib import Path
import re
import stat
import subprocess

from .config import Config
from .copy_inventory import (CopyInventoryError, _catalog_specs, _create_temporary,
                             _forms, _open_directory, _regular_file, _relative_path)
from .copy_register import _unique_object, waiting_approvals
from .copy_wording import _basis, digest


@dataclass(frozen=True)
class _Span:
    key: int
    start: int
    end: int


def _invalid_number(token):
    raise CopyInventoryError(f"Invalid JSON number {token}")


_JSON = json.JSONDecoder(object_pairs_hook=_unique_object, parse_constant=_invalid_number)
_SPACE = re.compile(r"[ \t\r\n]*")


def _locations(text: str) -> dict:
    """Index members of an already validated document. Arrays are opaque to edits."""
    spans = {}

    def scan(path, key, start):
        if text[start] == "{":
            pos = _SPACE.match(text, start + 1).end()
            while text[pos] != "}":
                name, end = _JSON.raw_decode(text, pos)
                colon = _SPACE.match(text, end).end()
                end = scan(path + (name,), pos, _SPACE.match(text, colon + 1).end())
                pos = _SPACE.match(text, end).end()
                if text[pos] == ",":
                    pos = _SPACE.match(text, pos + 1).end()
            end = pos + 1
        else:
            _, end = _JSON.raw_decode(text, start)
        spans[path] = _Span(key, start, end)
        return end

    scan((), 0, _SPACE.match(text).end())
    return spans


def _quote(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def _indent(text, pos):
    start = max(text.rfind("\n", 0, pos), text.rfind("\r", 0, pos)) + 1
    return _SPACE.match(text, start).group()


def _inline(value, colon, comma, pad):
    if not isinstance(value, dict):
        return _quote(value)
    items = [_quote(k) + colon + _inline(v, colon, comma, pad) for k, v in sorted(value.items())]
    return "{" + pad + comma.join(items) + pad + "}"


def _block(value, step):
    return json.dumps(value, ensure_ascii=False, indent=2, separators=(",", " : "), sort_keys=True).replace("\n", step)


def _expanded(key, value, step):
    return _quote(key) + " : " + _block(value, step)


def _replacement(text, span, value):
    """Render an object in the layout of the one it replaces."""
    old = text[span.start:span.end]
    newline = re.search(r"\r\n?|\n", old)
    if newline:
        return _block(value, newline[0] + _indent(text, span.key))
    pad = _SPACE.match(old, 1).group()
    _, end = _JSON.raw_decode(text, span.key)
    colon = text[end:span.start]
    return _inline(value, colon, ", " if pad or " " in colon else ",", pad)


def _insertion(text, parent, members, index, items):
    """Insert a run of new siblings without consuming any existing whitespace."""
    neighbor = members[min(index, len(members) - 1)] if members else parent
    indent = _indent(text, neighbor.key) + ("" if members else "  ")
    sample = text[neighbor.key if members else parent.start:neighbor.end]
    newline = re.search(r"\r\n?|\n", sample)
    if newline:
        prefix = newline[0] + indent
        rendered = [_expanded(k, v, prefix) for k, v in items]
        separator = "," + prefix
    else:
        # Match compact JSON as well as the spaced, single-line catalog style.
        prefix = _SPACE.match(text, neighbor.start + 1).group() if text[neighbor.start] == "{" else ""
        colon = " : "
        if members:
            _, end = _JSON.raw_decode(text, neighbor.key)
            colon = text[end:neighbor.start]
        separator = ", " if prefix or " " in colon else ","
        rendered = [_quote(k) + colon + _inline(v, colon, separator, prefix) for k, v in items]

    if not members:
        pos = parent.start + 1
        return pos, pos, prefix + separator.join(rendered)

    # A multi-line object may still have one compact member per line.
    if len(members) > 1:
        right = min(max(1, index), len(members) - 1)
        gap = text[members[right - 1].end:members[right].key].partition(",")[2]
        separator = "," + gap
    else:
        gap = text[parent.start + 1:neighbor.key]
    line = re.search(r"\r\n?|\n", gap)
    if line:
        separator = "," + line[0] + indent
    block = separator.join(rendered)
    if index == len(members):
        return neighbor.end, neighbor.end, separator + block
    return neighbor.key, neighbor.key, block + separator


def _edited(text: str, original: dict, expected: dict) -> str:
    """Splice only new members and changed literals. Verify the entire result."""
    spans = _locations(text)
    edits = []

    def visit(path, old, new):
        if old == new:
            return
        if not isinstance(old, dict):
            span = spans[path]
            edits.append((span.start, span.end, _quote(new)))
            return
        if old.keys() - new.keys():  # a plain text became forms
            span = spans[path]
            edits.append((span.start, span.end, _replacement(text, span, new)))
            return
        for key in old:
            visit(path + (key,), old[key], new[key])
        if len(new) == len(old):
            return
        keys = list(old)
        ordered = keys == sorted(keys)
        groups = {}
        for key in sorted(new.keys() - old.keys()):
            index = bisect_left(keys, key) if ordered else len(keys)
            groups.setdefault(index, []).append((key, new[key]))
        members = [spans[path + (key,)] for key in keys]
        for index, items in groups.items():
            edits.append(_insertion(text, spans[path], members, index, items))

    visit((), original, expected)
    parts, pos = [], 0
    for start, end, patch in sorted(edits):
        parts.extend((text[pos:start], patch))
        pos = end
    result = "".join([*parts, text[pos:]])
    if _JSON.decode(result) != expected:
        raise CopyInventoryError("Edited catalog differs from the approved changes")
    return result


def _object(parent, key):
    value = parent.get(key, {})
    if not isinstance(value, dict):
        raise CopyInventoryError(f"{key} must be an object")
    return value


def _form_path(event):
    form = event["form"]
    if not form:
        return ()
    device, dot, plural = form.partition(".")
    if dot:
        return ("variations", "device", device, "variations", "plural", plural)
    kind = "device" if form in event["deviceForms"] else "plural"
    return ("variations", kind, form)


def _current(localized, path):
    """The checkout's text for one form. A plain text is the "other" plural form."""
    while path:
        _, kind, name, *path = path
        if "stringUnit" in localized:
            if kind != "plural" or path:
                raise CopyInventoryError("The checkout has plain text where forms were approved")
            if name != "other":
                return None
            break
        variations = _object(localized, "variations")
        if variations and kind not in variations:
            raise CopyInventoryError(f"The checkout has different forms (expected {kind})")
        localized = _object(_object(variations, kind), name)
    if "variations" in localized:
        raise CopyInventoryError("The checkout has forms where plain text was approved")
    if "stringUnit" not in localized:
        return None
    unit = _object(localized, "stringUnit")
    value = unit.get("value")
    if not isinstance(value, str) or not isinstance(unit.get("state", ""), str):
        raise CopyInventoryError("Invalid string unit in the checkout")
    return value


def _label(title, event):
    key = event["key"].replace("\r", "\\r").replace("\n", "\\n")
    return f"{title}: {key} ({event['language']}, {event['form'] or 'plain'})"


@dataclass
class _Plan:
    title: str
    changes: list = field(default_factory=list)
    skipped: list = field(default_factory=list)
    problems: list = field(default_factory=list)

    def refuse(self, events, reason):
        self.problems.extend(f"{_label(self.title, event)}: {reason}" for event in events)


def _language(localizations, events, basis, plan):
    code = events[0]["language"]
    approved = {event["form"] for event in events}
    if "" in approved and len(approved) > 1:
        plan.refuse(events, "Cannot combine plain text and forms")
        return
    pending, missing = [], set()
    for event in events:
        if basis is not None and event["basis"] != basis:
            plan.refuse([event], "The English changed since approval")
        path = _form_path(event)
        try:
            localized = _object(localizations, code)
            before = _current(localized, path)
            if before == event["text"]:
                continue
            if (digest(before) if before is not None else None) != event["was"]:
                raise CopyInventoryError("The text changed since approval")
            if path:
                prefix = event["form"].rpartition(".")[0]
                other = f"{prefix}.other" if prefix else "other"
                if other not in approved and not (_current(localized, path[:-1] + ("other",)) or "").strip():
                    missing.add(other)
        except CopyInventoryError as exc:
            plan.refuse([event], exc)
            continue
        change = {"catalog": event["catalog"], "title": plan.title, "key": event["key"],
                  "language": code, "form": event["form"], "before": before, "after": event["text"]}
        pending.append((path, change))

    split = {path[:-1] for path, _ in pending if path and path[-1] != "other"}
    for path, change in sorted(pending, key=lambda item: item[0]):
        if missing:
            reason = "Waiting for the " + ", ".join(sorted(missing)) + " form"
            plan.skipped.append(dict(change, reason=reason))
            continue
        node = localizations.setdefault(code, {})
        for name in path:
            if name == "variations" and "stringUnit" in node:
                if path[:-1] not in split:
                    break  # only "other" is approved, so the text stays plain
                # An object holds one text or its forms. Keep the text as "other".
                node["variations"] = {"plural": {"other": {"stringUnit": node.pop("stringUnit")}}}
            node = node.setdefault(name, {})
        unit = node.setdefault("stringUnit", {})
        unit.update(state="translated", value=change["after"])
        plan.changes.append(change)


def _plan(catalog, source, events, plan):
    if not isinstance(catalog, dict) or not isinstance(catalog.get("strings"), dict):
        raise CopyInventoryError("Catalog must contain a strings object")
    if catalog.get("sourceLanguage") != source:
        raise CopyInventoryError(f"Catalog source language must be {source}")
    grouped = {}
    for event in events:
        grouped.setdefault(event["key"], {}).setdefault(event["language"], []).append(event)
    for key, languages in grouped.items():
        try:
            if key not in catalog["strings"]:
                raise CopyInventoryError("Key missing from the checkout")
            record = _object(catalog["strings"], key)
            localizations = _object(record, "localizations")
            _object(localizations, source)
        except CopyInventoryError as exc:
            for batch in languages.values():
                plan.refuse(batch, exc)
            continue

        # The translation covers the complete source, including changes in this run.
        if source in languages:
            _language(localizations, languages.pop(source), None, plan)
        english = _forms(localizations.get(source))
        basis = _basis({form: value["text"] for form, value in english.items()})
        for batch in languages.values():
            _language(localizations, batch, basis, plan)


def _git(checkout, *args):
    # An inherited index or work tree must not redirect the cleanliness check.
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    try:
        result = subprocess.run(["git", "--no-optional-locks", "--literal-pathspecs",
                                 "-C", str(checkout), *args],
                                env=env, capture_output=True, timeout=10, check=True)
    except (OSError, subprocess.SubprocessError) as exc:
        raise CopyInventoryError(f"Cannot check git checkout {checkout}") from exc
    return result.stdout


def _check_clean(checkout, relative):
    path = relative.as_posix()
    tracked = _git(checkout, "ls-files", "-v", "-z", "--", path)
    if not tracked:
        raise CopyInventoryError(f"{path} is not tracked in the checkout")
    if _git(checkout, "status", "--porcelain", "--", path):
        raise CopyInventoryError(f"{path} has uncommitted changes")
    if not tracked.startswith(b"H "):
        raise CopyInventoryError(f"Git cannot confirm {path} is clean")


@contextmanager
def _directory(path):
    # Start at the filesystem root: even the supplied checkout may contain a link.
    folder = _open_directory(Path(path.anchor), path.parts[1:], "checkout", create=False)
    try:
        yield folder
    finally:
        os.close(folder)


def _read(folder, name):
    # Avoid blocking on a pipe before the descriptor's regular-file check.
    if not stat.S_ISREG(os.stat(name, dir_fd=folder, follow_symlinks=False).st_mode):
        raise CopyInventoryError(f"{name} must be a regular file, not a symlink")
    with _regular_file(folder, name, "catalog") as descriptor:
        info = os.fstat(descriptor)
        with os.fdopen(descriptor, "rb", closefd=False) as handle:
            return info, handle.read()


@dataclass
class _Edit:
    path: Path
    info: os.stat_result
    original: bytes
    updated: bytes


def _prepare(checkout, spec, events, source, plan):
    relative = _relative_path(spec["path"], "catalog path")
    path = checkout / relative
    with _directory(path.parent) as folder:
        info, data = _read(folder, path.name)
    text = data.decode("utf-8-sig")
    catalog = _JSON.decode(text)
    expected = deepcopy(catalog)
    _plan(expected, source, events, plan)
    if not plan.changes:
        return None

    _check_clean(checkout, relative)
    updated = _edited(text, catalog, expected).encode("utf-8")
    if data.startswith(codecs.BOM_UTF8):
        updated = codecs.BOM_UTF8 + updated
    return _Edit(path, info, data, updated)


def _check_original(folder, edit):
    name = edit.path.name
    current, data = _read(folder, name)
    latest = os.stat(name, dir_fd=folder, follow_symlinks=False)
    if (not os.path.samestat(current, edit.info) or not os.path.samestat(latest, current)
            or latest.st_mode != edit.info.st_mode or data != edit.original):
        raise CopyInventoryError(f"{edit.path} changed since it was read")


def _replace(edit, completed):
    """Publish through the checked directory and remember exactly what we wrote."""
    name = edit.path.name
    with _directory(edit.path.parent) as folder:
        descriptor, temporary = _create_temporary(folder, name)
        try:
            with os.fdopen(descriptor, "wb") as handle:
                os.fchmod(descriptor, 0o600)
                handle.write(edit.updated)
                handle.flush()
                os.fchmod(descriptor, stat.S_IMODE(edit.info.st_mode))
                os.fsync(descriptor)
                replacement = os.fstat(descriptor)
            _check_original(folder, edit)
            os.replace(temporary, name, src_dir_fd=folder, dst_dir_fd=folder)
        except BaseException:
            try:
                os.unlink(temporary, dir_fd=folder)
            except FileNotFoundError:
                pass
            raise
        completed.append(_Edit(edit.path, replacement, edit.updated, edit.original))
        os.fsync(folder)


def _write_all(edits):
    undo = []
    try:
        for edit in edits:
            _replace(edit, undo)
    except (OSError, CopyInventoryError) as exc:
        messages = [f"Could not write {edit.path}: {exc}"]
        for previous in reversed(undo):
            try:
                _replace(previous, [])
                messages.append(f"Restored {previous.path}")
            except (OSError, CopyInventoryError) as failure:
                messages.append(f"Could not restore {previous.path}: {failure}")
        raise CopyInventoryError("\n".join(messages)) from exc


def apply_copy(root: Path, checkout: Path, write: bool = False) -> dict:
    """Plan every catalog before writing any of them. Never update the register."""
    root, checkout = Path(root), Path.cwd() / checkout
    with _directory(checkout):
        if _git(checkout, "rev-parse", "--is-inside-work-tree").strip() != b"true":
            raise CopyInventoryError(f"{checkout} must be inside a git checkout")

    cfg = Config.load(root)
    source, pending = waiting_approvals(root, cfg)
    edits, changes, skipped, problems = [], [], [], []
    for spec in _catalog_specs(cfg):
        events = pending.get(spec["id"])
        if not events:
            continue
        plan = _Plan(spec["title"])
        try:
            edit = _prepare(checkout, spec, events, source, plan)
            if edit:
                if any(os.path.samestat(edit.info, other.info) for other in edits):
                    raise CopyInventoryError("Two catalogs point to the same file")
                edits.append(edit)
        except (ValueError, RecursionError, OSError) as exc:
            plan.refuse(events, exc)
        changes.extend(plan.changes)
        skipped.extend(plan.skipped)
        problems.extend(plan.problems)
    if problems:
        raise CopyInventoryError("\n".join(problems))
    if write:
        _write_all(edits)
    return {"changes": changes, "skipped": skipped,
            "written": [str(edit.path) for edit in edits] if write else []}

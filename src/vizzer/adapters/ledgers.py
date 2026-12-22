"""Adapter for continuity ledgers."""
from __future__ import annotations

import re
from bisect import bisect_left
from pathlib import Path

from ..model import Group, Item
from . import ScanResult, slugify


# `[~]` is "built, not yet confirmed"; `- Now: [→] ...` is the one-line form of the
# current phase. Both are part of the owner's ledger format.
_CHECKBOX_RE = re.compile(
    r"^\s*- (?:((?:Done|Now|Next|Remaining))\s*:\s*)?\[(x|→|->|~| )\]\s+(.+?)\s*$",
    re.MULTILINE,
)
_TABLE_CHECKBOX_RE = re.compile(r"^`?\[(x|→|->|~| )\]`?$")
# Phase lines can be whole paragraphs; items keep a bounded title (full text stays in the ledger).
_MAX_TITLE = 200
_TABLE_SEPARATOR_RE = re.compile(r"^:?-{3,}:?$")
_PHASE_HEADING_RE = re.compile(
    r"^##[ \t]+(Done|Now|Next|Remaining)(?:[ \t]+.*?)?[ \t]*$",
    re.IGNORECASE | re.MULTILINE,
)
_H2_RE = re.compile(r"^##[ \t]+", re.MULTILINE)
_LIST_ENTRY_RE = re.compile(r"^\s*(?:-\s+|\d+[.)]\s+)(.+?)\s*$", re.MULTILINE)


def _bounded(title: str) -> str:
    title = " ".join(title.split())
    return title if len(title) <= _MAX_TITLE else title[:_MAX_TITLE - 1].rstrip() + "…"


def _ledger_slug(path: Path) -> str:
    stem = path.stem
    for prefix in ("CONTINUITY_CLAUDE-", "CONTINUITY_"):
        if stem.startswith(prefix):
            return stem[len(prefix):]
    return stem


def _section(text: str, name: str) -> str:
    match = re.search(rf"^##\s+{re.escape(name)}\s*$", text,
                      re.IGNORECASE | re.MULTILINE)
    if not match:
        return ""
    following = text[match.end():]
    next_heading = re.search(r"^##\s+", following, re.MULTILINE)
    return following[:next_heading.start()] if next_heading else following


def _goal(text: str) -> str:
    for line in _section(text, "Goal").splitlines():
        stripped = line.strip()
        if stripped:
            return " ".join(stripped.split())
    return ""


# A phase is (status, title, kind). `plain` is anything the adapter always read.
# `tilde` is a `[~]` line and `label` a one-line `- Now: [→] ...`; both were skipped
# before, so they must not renumber the ids of the phases that were read.
Phase = tuple[str, str, str]

_CHECKBOX_STATUS = {"x": "shipped", "→": "building", "->": "building",
                    "~": "in-flight", " ": "backlog"}


def _heading_phases(text: str) -> list[Phase]:
    status_map = {"done": "shipped", "now": "building",
                  "next": "backlog", "remaining": "backlog"}
    phases = []
    for heading in _PHASE_HEADING_RE.finditer(text):
        next_heading = _H2_RE.search(text, heading.end())
        end = next_heading.start() if next_heading else len(text)
        section = text[heading.end():end]
        checkbox = _checkbox_lines(section)
        if any(kind != "label" for _, _, _, kind in checkbox):
            # A checkbox (`[x]`, `[→]`, ` `, `[~]`) takes the whole section over, as
            # it always has, whatever its marker: a phase keeps its id as it is
            # confirmed.
            phases.extend(row[1:] for row in checkbox)
            continue

        # Without one, every list line is an entry, as before. A one-line labelled
        # checkbox (`- Next: [ ] Ship`) stays one entry, now with its marker read.
        status = status_map[heading.group(1).lower()]
        labelled = {row[0]: row for row in checkbox}
        newlines = [index for index, char in enumerate(section) if char == "\n"]
        entries = [(bisect_left(newlines, match.start(1)), match.group(1))
                   for match in _LIST_ENTRY_RE.finditer(section)]
        for line, title in entries:
            if line in labelled:
                phases.append(labelled[line][1:3] + ("plain",))
            else:
                phases.append((status, title, "plain"))

        if status == "building" and not entries:
            prose = " ".join(section.split())
            if prose:
                phases.append((status, prose[:120], "plain"))
    return phases


def _outside_phase_sections(text: str) -> str:
    """Return content not owned by a recognized phase heading."""
    pieces = []
    cursor = 0
    for heading in _PHASE_HEADING_RE.finditer(text):
        pieces.append(text[cursor:heading.start()])
        next_heading = _H2_RE.search(text, heading.end())
        cursor = next_heading.start() if next_heading else len(text)
    pieces.append(text[cursor:])
    return "".join(pieces)


def _table_row(line: str):
    """(status, title, kind) for a checkbox phase table row, else None."""
    stripped = line.strip()
    if "|" not in stripped:
        return None
    cells = [cell.strip() for cell in stripped.strip("|").split("|")]
    state_index = next(
        (index for index, cell in enumerate(cells)
         if _TABLE_CHECKBOX_RE.fullmatch(cell)),
        None,
    )
    if state_index is None:
        return None
    title = next(
        (cell.strip("`").strip() for index, cell in enumerate(cells)
         if index != state_index
         and cell.strip("`").strip()
         and not cell.strip("`").strip().isdigit()
         and not _TABLE_SEPARATOR_RE.fullmatch(cell.strip("`").strip())),
        "",
    )
    if not title:
        return None
    mark = _TABLE_CHECKBOX_RE.fullmatch(cells[state_index]).group(1)
    return (_CHECKBOX_STATUS[mark], title, "tilde" if mark == "~" else "plain")


def _checkbox_lines(text: str) -> list[tuple[int, str, str, str]]:
    """Checkbox list lines and table rows as (line number, status, title, kind)."""
    rows = []
    for number, line in enumerate(text.splitlines()):
        checkbox = _CHECKBOX_RE.fullmatch(line)
        if checkbox:
            label, mark, title = checkbox.groups()
            if not title.strip():
                continue
            kind = "label" if label else "tilde" if mark == "~" else "plain"
            rows.append((number, _CHECKBOX_STATUS[mark], title, kind))
            continue
        row = _table_row(line)
        if row:
            rows.append((number, *row))
    return rows


def _checkbox_phases(text: str) -> list[Phase]:
    return [row[1:] for row in _checkbox_lines(text)]


def _labelled_phases(text: str) -> list[Phase]:
    """One-line `- Now: [→] ...` phases; plain checkboxes outside headings stay out."""
    return [row[1:] for row in _checkbox_lines(text) if row[3] == "label"]


def _table_phases(text: str) -> list[Phase]:
    """Parse checkbox phase tables without admitting ordinary checkboxes."""
    return [row for row in map(_table_row, text.splitlines()) if row]


def scan(cfg, root: Path) -> ScanResult:
    """Scan configured continuity ledgers into groups and phase items."""
    root = Path(root)
    pattern = cfg.get("sources.ledgers.glob", "")
    groups = []
    items = []
    warnings = []

    try:
        paths = sorted(root.glob(pattern)) if pattern else []
    except (OSError, ValueError) as exc:
        return ScanResult(warnings=[f"ledger glob unavailable: {exc}"])

    for path in paths:
        if not path.is_file():
            continue
        relpath = path.relative_to(root).as_posix()
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeError):
            warnings.append(f"{relpath}: unreadable")
            continue

        ledger_slug = _ledger_slug(path)
        group_id = f"ledger:{ledger_slug}"
        open_questions = sum(
            line.startswith("- ")
            for line in _section(text, "Open Questions").splitlines()
        )
        groups.append(Group(
            id=group_id,
            kind="ledger",
            title=ledger_slug.replace("-", " ").title(),
            meta={
                "goal": _goal(text),
                "open_questions": open_questions,
                "path": relpath,
            },
        ))

        if _PHASE_HEADING_RE.search(text):
            phases = _heading_phases(text)
            outside = _outside_phase_sections(text)
            phases.extend(_table_phases(outside))
            phases.extend(_labelled_phases(outside))
        else:
            phases = _checkbox_phases(text)

        # Ids already stored for a project must not move, and an id must not depend
        # on a phase's marker ([→] becoming [~] becoming [x] keeps its number). Only
        # one-line labelled phases, which were skipped before, are numbered apart
        # (`02x01-`: after phase 02), so they never renumber the rest.
        ordinary = labelled = 0
        for status, title, kind in phases:
            if kind == "label":
                labelled += 1
                prefix = f"{ordinary:02d}x{labelled:02d}"
            else:
                ordinary += 1
                prefix = f"{ordinary:02d}"
            slug = slugify(title)
            title = _bounded(title)
            items.append(Item(
                id=f"phase:{ledger_slug}/{prefix}-{slug}",
                title=title,
                status=status,
                group=group_id,
                role="evidence",
                source={"adapter": "ledgers", "path": relpath},
            ))

    return ScanResult(groups=groups, items=items, warnings=warnings)

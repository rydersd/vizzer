"""Adapter for continuity ledgers."""
from __future__ import annotations

import re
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
_CHECKBOX_ENTRY_RE = re.compile(r"^\[(?:x|→|->|~| )\]\s")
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


def _heading_phases(text: str) -> list[tuple[str, str, bool]]:
    status_map = {"done": "shipped", "now": "building",
                  "next": "backlog", "remaining": "backlog"}
    phases = []
    for heading in _PHASE_HEADING_RE.finditer(text):
        next_heading = _H2_RE.search(text, heading.end())
        end = next_heading.start() if next_heading else len(text)
        section = text[heading.end():end]
        checkbox_phases = _checkbox_phases(section)
        status = status_map[heading.group(1).lower()]
        entries = [match.group(1) for match in _LIST_ENTRY_RE.finditer(section)]
        if checkbox_phases:
            phases.extend(checkbox_phases)
            if all(new for _, _, new in checkbox_phases):
                # Only `[~]` / labelled lines are checkboxes here: keep the plain
                # entries that used to be this section's phases.
                phases.extend((status, title, False) for title in entries
                              if not _CHECKBOX_ENTRY_RE.match(title))
            continue

        phases.extend((status, title, False) for title in entries)

        if status == "building" and not entries:
            prose = " ".join(section.split())
            if prose:
                phases.append((status, prose[:120], False))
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


_CHECKBOX_STATUS = {"x": "shipped", "→": "building", "->": "building",
                    "~": "in-flight", " ": "backlog"}


def _checkbox_phases(text: str) -> list[tuple[str, str, bool]]:
    status_map = {"x": "shipped", "→": "building", "->": "building",
                  "~": "in-flight", " ": "backlog"}
    phases = []
    for line in text.splitlines():
        checkbox = _CHECKBOX_RE.fullmatch(line)
        if checkbox:
            phases.append((status_map[checkbox.group(2)], checkbox.group(3),
                           checkbox.group(1) is not None
                           or checkbox.group(2) == "~"))
            continue

        stripped = line.strip()
        if "|" not in stripped:
            continue
        cells = [cell.strip() for cell in stripped.strip("|").split("|")]
        state_index = next(
            (index for index, cell in enumerate(cells)
             if _TABLE_CHECKBOX_RE.fullmatch(cell)),
            None,
        )
        if state_index is None:
            continue

        title = next(
            (cell.strip("`").strip() for index, cell in enumerate(cells)
             if index != state_index
             and cell.strip("`").strip()
             and not cell.strip("`").strip().isdigit()
             and not _TABLE_SEPARATOR_RE.fullmatch(cell.strip("`").strip())),
            "",
        )
        if title:
            state = _TABLE_CHECKBOX_RE.fullmatch(cells[state_index])
            phases.append((status_map[state.group(1)], title,
                           state.group(1) == "~"))
    return phases


def _labelled_phases(text: str) -> list[tuple[str, str, bool]]:
    """One-line `- Now: [→] ...` phases; plain checkboxes outside headings stay out."""
    return [phase for phase in (
        (_CHECKBOX_STATUS[match.group(2)], match.group(3), True)
        for match in _CHECKBOX_RE.finditer(text) if match.group(1))]


def _table_phases(text: str) -> list[tuple[str, str, bool]]:
    """Parse checkbox phase tables without admitting ordinary checkboxes."""
    status_map = {"x": "shipped", "→": "building", "->": "building",
                  "~": "in-flight", " ": "backlog"}
    phases = []
    for line in text.splitlines():
        stripped = line.strip()
        if "|" not in stripped:
            continue
        cells = [cell.strip() for cell in stripped.strip("|").split("|")]
        state_index = next(
            (index for index, cell in enumerate(cells)
             if _TABLE_CHECKBOX_RE.fullmatch(cell)),
            None,
        )
        if state_index is None:
            continue
        title = next(
            (cell.strip("`").strip() for index, cell in enumerate(cells)
             if index != state_index
             and cell.strip("`").strip()
             and not cell.strip("`").strip().isdigit()
             and not _TABLE_SEPARATOR_RE.fullmatch(cell.strip("`").strip())),
            "",
        )
        if title:
            state = _TABLE_CHECKBOX_RE.fullmatch(cells[state_index])
            phases.append((status_map[state.group(1)], title,
                           state.group(1) == "~"))
    return phases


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

        # Ids already stored for a project must not move. Phases the adapter used
        # to skip are numbered on their own (`x01-`), so they never renumber the rest.
        counts = {False: 0, True: 0}
        for status, title, new_form in phases:
            counts[new_form] += 1
            prefix = (f"x{counts[True]:02d}" if new_form
                      else f"{counts[False]:02d}")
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

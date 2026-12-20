"""Structured, read-only project vision files."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import re

from .config import Config


SECTION_HEADINGS = {
    "intent": "Intent",
    "users-and-workflows": "Users and workflows",
    "pillars": "Pillars",
    "anti-patterns": "Anti-patterns",
    "non-goals": "Non-goals",
}
_CLAUSE_SECTIONS = ("pillars", "anti-patterns", "non-goals")
_CLAUSE_RE = re.compile(r"^-\s*`([^`]+)`\s*(.*?)\s*$")


@dataclass
class Clause:
    id: str
    text: str
    section: str
    line: int


@dataclass
class Vision:
    intent: str
    users: list[str]
    sections: dict[str, list[Clause]]
    path: str

    def clauses(self, section_key: str) -> list[Clause]:
        return self.sections.get(section_key, [])

    def clause(self, id: str) -> Clause | None:
        for section in _CLAUSE_SECTIONS:
            for clause in self.sections.get(section, []):
                if clause.id == id:
                    return clause
        return None


def _section_ranges(lines: list[str]) -> tuple[dict[str, tuple[int, int]], list[str]]:
    """Each known section runs to the next level-2 heading of any name.

    Headings inside fenced code blocks are text, not structure. A known
    section that appears twice keeps its first occurrence and is reported.
    """
    headings: list[int] = []
    fenced = False
    for index, line in enumerate(lines):
        if line.lstrip().startswith("```"):
            fenced = not fenced
        elif not fenced and line.startswith("## "):
            headings.append(index)
    ranges: dict[str, tuple[int, int]] = {}
    repeated: list[str] = []
    for pos, index in enumerate(headings):
        heading = lines[index][3:].strip()
        end = headings[pos + 1] if pos + 1 < len(headings) else len(lines)
        for key, name in SECTION_HEADINGS.items():
            if heading == name:
                if key in ranges:
                    repeated.append(name)
                else:
                    ranges[key] = (index + 1, end)
    return ranges, repeated


def parse_vision(text: str, rel_path: str) -> tuple[Vision, list[str]]:
    lines = text.splitlines()
    ranges, repeated = _section_ranges(lines)
    warnings: list[str] = [
        f"vision: {rel_path} has section {name} more than once; the first is used"
        for name in repeated
    ]
    for key, heading in SECTION_HEADINGS.items():
        if key not in ranges:
            warnings.append(f"vision: {rel_path} is missing section {heading}")

    intent = ""
    users: list[str] = []
    sections = {key: [] for key in SECTION_HEADINGS}

    if "intent" in ranges:
        start, end = ranges["intent"]
        for line in lines[start:end]:
            if line.strip():
                intent = line.strip()
                break
    if "users-and-workflows" in ranges:
        start, end = ranges["users-and-workflows"]
        users = [
            line[2:].strip()
            for line in lines[start:end]
            if line.startswith("- ") and line[2:].strip()
        ]
    for section in _CLAUSE_SECTIONS:
        if section not in ranges:
            continue
        start, end = ranges[section]
        for index in range(start, end):
            match = _CLAUSE_RE.match(lines[index])
            if match:
                sections[section].append(
                    Clause(match.group(1), match.group(2), section, index + 1)
                )

    locations: dict[str, list[int]] = {}
    for section in _CLAUSE_SECTIONS:
        for clause in sections[section]:
            locations.setdefault(clause.id, []).append(clause.line)
    for clause_id, lines_for_id in locations.items():
        if len(lines_for_id) > 1:
            places = " and ".join(f"line {line}" for line in lines_for_id)
            warnings.append(f"vision: duplicate clause id {clause_id!r} at {places}")

    return Vision(intent, users, sections, rel_path), warnings


def load_vision(cfg: Config, root: Path) -> tuple[Vision | None, list[str]]:
    configured = cfg.get("vision.path", "")
    if not configured:
        return None, []
    root = Path(root).resolve()
    rel_path = str(configured)
    candidate = (root / configured).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None, [f"vision: {rel_path} is outside the project"]
    if not candidate.is_file():
        return None, [f"vision: {rel_path} is missing"]
    try:
        text = candidate.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        return None, [f"vision: {rel_path} could not be read: {exc}"]
    return parse_vision(text, rel_path)

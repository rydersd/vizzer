"""Extract authored Markdown into the renderer-neutral object-detail contract."""
from __future__ import annotations

import re
from collections.abc import Callable
from pathlib import Path
from typing import Any

from .model import Item
from .object_detail import object_detail_for, object_detail_identity


_HEADING_RE = re.compile(r"^(#{2,6})\s+(.+?)\s*#*\s*$", re.MULTILINE)
_GHERKIN_RE = re.compile(r"```gherkin\s*\n(.*?)```", re.IGNORECASE | re.DOTALL)
_CANONICAL_NAMES = {
    "review_steps": "reviewSteps",
    "acceptance": "acceptance",
    "definition_of_done": "definitionOfDone",
    "blockers": "blockers",
    "next_action": "nextAction",
}


def _normalized_heading(value: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", value.lower()).split())


def _section_after(markdown: str, match: re.Match[str]) -> str:
    level = len(match.group(1))
    tail = markdown[match.end():]
    boundary = re.search(rf"^#{{1,{level}}}\s+", tail, re.MULTILINE)
    return tail[:boundary.start() if boundary else len(tail)].strip()


# Declared blockers and the next action are opt-in headings. They match only a
# heading that leads with the phrase: a broad word match turned every
# "Dependencies / frozen contracts" list (already modelled as dependency edges)
# and every "Scenarios (user-action granularity)" acceptance list into a
# blocker or next action.
_BLOCKERS_RE = re.compile(
    r"(?:(?:declared|current|known|open|active) )?blockers?(?: .*)?|blocked by(?: .*)?"
)
_NEXT_ACTION_RE = re.compile(r"(?:the )?next (?:actions?|steps?)(?: .*)?")


def _kind(heading: str) -> str | None:
    normalized = _normalized_heading(heading)
    if _BLOCKERS_RE.fullmatch(normalized):
        return "blockers"
    if _NEXT_ACTION_RE.fullmatch(normalized):
        return "next_action"
    words = set(normalized.split())
    if (("review" in words
         and words & {"step", "steps", "instruction", "instructions", "checklist"})
            or {"owner", "test", "list"} <= words):
        return "review_steps"
    if "dod" in words or {"definition", "done"} <= words:
        return "definition_of_done"
    if {"acceptance", "criteria"} <= words and words & {"test", "tests"}:
        # "Acceptance criteria -> named tests": one section that is both the
        # criteria and the test list. It stays the Definition of Done, and also
        # serves as Acceptance when the story has no other.
        return "acceptance_and_tests"
    if {"acceptance", "tests"} <= words or {"named", "tests"} <= words:
        return "definition_of_done"
    if "acceptance" in words and ("criteria" in words or len(words) == 1
                                  or words & {"scenario", "scenarios"}):
        return "acceptance"
    # Stories often carry Given/When/Then as a prose list under a "Scenarios
    # (user-action granularity)" heading with no Gherkin fence. That is the
    # acceptance contract. Only a heading that STARTS with the word counts, so
    # "Added scenarios" and similar amendments do not displace the original.
    if normalized.split()[:1] in (["scenario"], ["scenarios"]):
        return "acceptance"
    return None


def extract_story_sidebar_sections(markdown: str) -> dict[str, str | None]:
    """Return the first authored content block for each legacy sidebar key."""
    sections: dict[str, str | None] = {
        "review_steps": None,
        "acceptance": None,
        "definition_of_done": None,
        "blockers": None,
        "next_action": None,
    }
    combined = None
    for match in _HEADING_RE.finditer(markdown):
        kind = _kind(match.group(2))
        if kind == "acceptance_and_tests":
            content = _section_after(markdown, match)
            if content and combined is None:
                combined = content
            kind = "definition_of_done"
        if kind and sections[kind] is None:
            content = _section_after(markdown, match)
            if content:
                sections[kind] = content
    if sections["acceptance"] is None and combined is not None:
        sections["acceptance"] = combined
    if sections["acceptance"] is None:
        gherkin = _GHERKIN_RE.search(markdown)
        if gherkin and gherkin.group(1).strip():
            sections["acceptance"] = gherkin.group(1).strip()
    return sections


def canonical_story_sections(markdown: str) -> dict[str, str]:
    """Map authored sections to ``vizzer-object-detail/v1`` names."""
    extracted = extract_story_sidebar_sections(markdown)
    return {
        _CANONICAL_NAMES[name]: value
        for name, value in extracted.items()
        if value is not None
    }


def object_detail_providers(
    root: Path,
) -> tuple[Callable[[Item], dict[str, Any]], Callable[[Item], str]]:
    """Build a safe, cached provider shared by every renderer in one pass.

    Non-Markdown and non-project-relative sources still receive the normalized
    core detail; this adapter merely enriches sources it understands.
    """
    project_root = root.resolve()
    cache: dict[str, dict[str, str]] = {}

    def sections_for(item: Item) -> dict[str, str]:
        raw_path = item.source.get("path", "")
        sections: dict[str, str] = {}
        if isinstance(raw_path, str) and raw_path:
            try:
                relative = Path(raw_path)
                if relative.is_absolute() or relative.suffix.lower() != ".md":
                    raise ValueError("not a project-relative Markdown source")
                source = (project_root / relative).resolve()
                source.relative_to(project_root)
                cache_key = source.as_posix()
                if cache_key not in cache:
                    cache[cache_key] = canonical_story_sections(
                        source.read_text(encoding="utf-8")
                    )
                sections = cache[cache_key]
            except (OSError, UnicodeError, ValueError):
                sections = {}
        return sections

    def provide(item: Item) -> dict[str, Any]:
        return object_detail_for(item, sections=sections_for(item))

    def identify(item: Item) -> str:
        return object_detail_identity(item, sections=sections_for(item))

    return provide, identify


def object_detail_provider(root: Path) -> Callable[[Item], dict[str, Any]]:
    """Return the eager provider for renderers that materialize every dossier."""
    provide, _identify = object_detail_providers(root)
    return provide

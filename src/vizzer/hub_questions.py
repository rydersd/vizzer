"""Read every owner question for the hub without mutating project data.

This deliberately reads the authored activity and answer ledgers.  The built
graph is useful for checking Story IDs, but is not an inventory: malformed,
historical, and worktree-only questions may never reach it.
"""
from __future__ import annotations

from dataclasses import dataclass
import json
import os
from pathlib import Path
import stat
import subprocess
import threading
import time
from typing import Callable

from .activity import _repair_question_fields, _unlisted_question
from .config import Config, ConfigError, DEFAULTS, deep_merge, parse_toml_subset
from .model import owner_question_fingerprint, owner_question_from_dict
from .question_answers import _operative_answers, _validate_ledger
from .story_aliases import load_story_aliases


MAX_SOURCE_BYTES = 64 * 1024 * 1024
_ANSWER_FIELDS = {
    "revision", "questionId", "question", "fingerprint", "answeredAt",
    "answeredBy", "kind", "optionId", "text", "supersedes",
    "includedCaseIds", "comment", "optionComments",
}


@dataclass(frozen=True)
class QuestionScan:
    questions: list[dict]
    error: str = ""
    readable: bool = True  # False when the main folder's own files could not be read


@dataclass
class _Checkout:
    root: Path
    cfg: Config
    activity_path: Path
    raw_questions: list
    reasons: list[tuple[str | None, str]]  # each question's fingerprint, or why it has none
    answer_ids: set[str] | None  # None when the answers could not be read
    answered: set[tuple[str, str]]
    item_ids: set[str] | None
    aliases: dict[str, str]
    historical: set[str]
    warnings: list[str]


def unique_keys(pairs: list[tuple[str, object]]) -> dict:
    """JSON object hook: a repeated key would silently drop the first value."""
    value = {}
    for key, item in pairs:
        if key in value:
            raise ValueError(f"duplicate JSON key: {key}")
        value[key] = item
    return value


def _inside(root: Path, raw: object, default: str) -> Path:
    value = raw if isinstance(raw, str) and raw.strip() else default
    relative = Path(value)
    if relative.is_absolute() or ".." in relative.parts:
        raise ValueError(f"path must stay inside {root}")
    candidate = root / relative
    resolved_parent = candidate.parent.resolve()
    resolved_parent.relative_to(root.resolve())
    if candidate.is_symlink():
        raise ValueError(f"source must be a regular file, not a symlink: {candidate}")
    return resolved_parent / candidate.name


class QuestionReader:
    """Cached, bounded, read-only question inventory for registered projects."""

    def __init__(self, *, worktrees: Callable[[Path], list[Path]] | None = None,
                 worktree_cache_seconds: float = 30.0):
        self._worktrees_override = worktrees
        self._worktree_cache_seconds = worktree_cache_seconds
        self._worktree_cache: dict[Path, tuple[float, list[Path]]] = {}
        # (file, what was made of it) -> (file identity, other inputs, value)
        self._made: dict[tuple[Path, str], tuple[tuple[int, int, int], tuple, object]] = {}
        self._lock = threading.Lock()

    def _from_file(self, path: Path, kind: str, make: Callable[[bytes], object],
                   *inputs: object) -> object:
        """What *make* returns for this file's content, kept until the file changes.

        The hub reads every checkout every few seconds, so an unchanged file must cost
        no parsing. *inputs* are the other values *make* uses. Callers share the kept
        value and must not change it. A failure is not kept.
        """
        descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_NONBLOCK", 0))
        try:
            info = os.fstat(descriptor)
            if not stat.S_ISREG(info.st_mode):
                raise ValueError(f"not a regular file: {path}")
            if info.st_size > MAX_SOURCE_BYTES:
                raise ValueError(f"file is larger than {MAX_SOURCE_BYTES} bytes: {path}")
            identity = (info.st_ino, info.st_mtime_ns, info.st_size)
            with self._lock:
                kept = self._made.get((path, kind))
            if kept and kept[:2] == (identity, inputs):
                return kept[2]
            chunks = []
            remaining = MAX_SOURCE_BYTES + 1
            while remaining:
                chunk = os.read(descriptor, min(1024 * 1024, remaining))
                if not chunk:
                    break
                chunks.append(chunk)
                remaining -= len(chunk)
            data = b"".join(chunks)
            if len(data) > MAX_SOURCE_BYTES:
                raise ValueError(f"file is larger than {MAX_SOURCE_BYTES} bytes: {path}")
        finally:
            os.close(descriptor)
        value = make(data)
        with self._lock:
            self._made[(path, kind)] = (identity, inputs, value)
        return value

    @staticmethod
    def _ledger(data: bytes) -> object:
        return json.loads(data.decode("utf-8"), object_pairs_hook=unique_keys)

    def _config(self, root: Path) -> Config:
        path = root / "vizzer" / "vizzer.toml"

        def make(data: bytes) -> Config:
            # Hub reading is intentionally tolerant of fields from newer/forked engines.
            try:
                return Config(deep_merge(DEFAULTS, parse_toml_subset(data.decode("utf-8"))), path)
            except ConfigError as exc:
                raise ValueError(f"vizzer/vizzer.toml could not be read: {exc}") from exc

        return self._from_file(path, "config", make)

    def takes_questions(self, root: Path) -> bool:
        """False for a project that says owner questions belong elsewhere."""
        return self._config(root).get("questions.enabled", True) is not False

    def activity_path(self, root: Path) -> Path:
        cfg = self._config(root)
        return _inside(root, cfg.get("activity.path", ""),
                       "vizzer/active-work.json")

    def _roots(self, root: Path) -> list[Path]:
        root = root.resolve()
        if self._worktrees_override is not None:
            values = self._worktrees_override(root)
            return list(dict.fromkeys(Path(value).resolve() for value in values))
        now = time.monotonic()
        with self._lock:
            cached = self._worktree_cache.get(root)
        if cached and now - cached[0] < self._worktree_cache_seconds:
            return list(cached[1])
        try:
            result = subprocess.run(
                ["git", "-C", str(root), "worktree", "list", "--porcelain"],
                check=True, capture_output=True, text=True, timeout=5,
            )
            roots = [Path(line[9:]).resolve() for line in result.stdout.splitlines()
                     if line.startswith("worktree ")]
        except (OSError, subprocess.SubprocessError):
            roots = [root]
        if root not in roots:
            roots.insert(0, root)
        roots = list(dict.fromkeys(roots))
        with self._lock:
            self._worktree_cache[root] = (now, roots)
        return roots

    def worktrees(self, root: Path) -> list[Path]:
        return self._roots(root)

    @staticmethod
    def _answers_path(root: Path, cfg: Config) -> Path:
        return _inside(root, cfg.get("questions.answers_path"), "vizzer/question-answers.json")

    def _only_answers(self, root: Path) -> set[tuple[str, str]]:
        """The answers of a checkout whose list of questions is missing or broken."""
        try:
            return self._answers(self._answers_path(root, self._config(root)))[0]
        except (OSError, UnicodeError, ValueError):
            return set()

    def _answers(self, path: Path) -> tuple[set[tuple[str, str]], set[str], str]:
        if not path.exists():
            return set(), set(), ""

        def make(data: bytes) -> tuple[set[tuple[str, str]], set[str]]:
            raw = self._ledger(data)
            if not isinstance(raw, dict) or not isinstance(raw.get("answers"), list):
                raise ValueError("question answers ledger must contain an answers array")
            # Unknown fields from a newer fork are ignored; known fields retain the
            # current engine's exact answer/fingerprint validation.
            cleaned = {
                "schema": raw.get("schema"),
                "revision": raw.get("revision"),
                "answers": [
                    {key: value for key, value in entry.items() if key in _ANSWER_FIELDS}
                    if isinstance(entry, dict) else entry
                    for entry in raw["answers"]
                ],
            }
            ledger = _validate_ledger(cleaned)
            operative, _ = _operative_answers(ledger["answers"])
            ids = {entry.get("questionId") for entry in ledger["answers"]
                   if isinstance(entry.get("questionId"), str)}
            return set(operative), ids

        try:
            return (*self._from_file(path, "answers", make), "")
        except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as exc:
            return set(), set(), f"question answers could not be read: {exc}"

    def _checkout(self, root: Path) -> _Checkout:
        root = root.resolve()
        cfg = self._config(root)
        activity_path = _inside(root, cfg.get("activity.path", ""),
                                "vizzer/active-work.json")

        def read_questions(data: bytes) -> tuple[list, list[tuple[str | None, str]]]:
            payload = self._ledger(data)
            if not isinstance(payload, dict) or not isinstance(payload.get("questions", []), list):
                raise ValueError(f"{activity_path} must contain a questions array")
            questions = payload.get("questions", [])
            return questions, [self._reason(raw)[1:] for raw in questions]

        raw_questions, reasons = self._from_file(activity_path, "questions", read_questions)
        answered, answer_ids, answer_warning = self._answers(self._answers_path(root, cfg))
        warnings = [answer_warning] if answer_warning else []

        graph_path = root / "vizzer" / "vizzer-graph.json"
        item_ids: set[str] | None = None
        aliases: dict[str, str] = {}
        historical: set[str] = set()

        def read_item_ids(data: bytes) -> set[str]:
            graph = json.loads(data.decode("utf-8"))
            items = graph.get("items") if isinstance(graph, dict) else None
            if not isinstance(items, list):
                raise ValueError("items must be an array")
            return {item["id"] for item in items
                    if isinstance(item, dict) and isinstance(item.get("id"), str)}

        if graph_path.exists():
            try:
                item_ids = self._from_file(graph_path, "item ids", read_item_ids)
                crosswalk = cfg.get("render.story_aliases", "")
                if (isinstance(crosswalk, str) and crosswalk
                        and not Path(crosswalk).is_absolute() and (root / crosswalk).exists()):
                    # Reading it here also refuses a pipe or a huge file.
                    loaded = self._from_file(
                        root / crosswalk, "aliases",
                        lambda _data: load_story_aliases(root, cfg, item_ids), item_ids)
                else:
                    loaded = load_story_aliases(root, cfg, item_ids)
                aliases, historical, _, alias_warnings = loaded
                warnings.extend(alias_warnings)
            except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as exc:
                warnings.append(f"story not checked: built graph could not be read: {exc}")
        return _Checkout(root, cfg, activity_path, raw_questions, reasons,
                         None if answer_warning else answer_ids,
                         answered, item_ids, aliases, historical, warnings)

    @staticmethod
    def _reason(raw: object) -> tuple[dict | None, str | None, str]:
        if not isinstance(raw, dict):
            return None, None, "question entry must be an object"
        options = raw.get("options")
        if not isinstance(options, list) or len(options) not in (2, 3):
            return None, None, "question requires 2 or 3 options"
        if "evidence" in raw and not isinstance(raw.get("evidence"), list):
            return None, None, "question evidence must be a list"
        repaired, _ = _repair_question_fields(raw)
        try:
            parsed = owner_question_from_dict(repaired)
            return repaired, owner_question_fingerprint(parsed), ""
        except ValueError as exc:
            return repaired, None, str(exc)

    @staticmethod
    def _display(project: str, raw: object, *, reason: str = "",
                 fingerprint: str | None = None, location: str = "main checkout",
                 folder: Path | None = None, story_status: str = "known",
                 canonical_story: str | None = None) -> dict:
        data = raw if isinstance(raw, dict) else {}
        bounded = _unlisted_question(0, data, reason or "", fingerprint=fingerprint)
        recommendation = data.get("recommendation")
        default = data.get("default")
        if not isinstance(default, str) or not default.strip():
            default = data.get("defaultNote")
        evidence = data.get("evidence") if isinstance(data.get("evidence"), list) else []
        entry = {
            "project": project,
            "id": bounded["id"],
            "storyId": bounded["storyId"],
            "owner": bounded["owner"],
            "prompt": bounded["prompt"],
            "options": bounded["options"],
            "recommendation": {
                "optionId": (recommendation.get("optionId", "")[:300]
                             if isinstance(recommendation, dict)
                             and isinstance(recommendation.get("optionId"), str) else ""),
                "rationale": (recommendation.get("rationale", "")[:2000]
                              if isinstance(recommendation, dict)
                              and isinstance(recommendation.get("rationale"), str) else ""),
            },
            "default": (default[:2000] if isinstance(default, str) and default.strip()
                        else "(not provided)"),
            "evidence": [value[:2000] for value in evidence[:20]
                         if isinstance(value, str)],
            "openedAt": (data.get("raisedAt", "")[:100]
                         if isinstance(data.get("raisedAt"), str) else ""),
            "location": location,
            "storyStatus": story_status,
        }
        if folder is not None:
            entry["folder"] = str(folder)
        if reason:
            entry["reason"] = reason
        if fingerprint:
            entry["fingerprint"] = fingerprint
        if canonical_story:
            entry["canonicalStoryId"] = canonical_story
        return entry

    def _entries(self, project_name: str, checkout: _Checkout, *, side: bool,
                 suppress_ids: set[str], seen_ids: set[str],
                 answered: set[tuple[str, str]]) -> list[dict]:
        entries = []
        local_seen: set[str] = set()
        earlier = set(seen_ids)  # other checkouts' copies; two in this one are both listed
        for raw, (fingerprint, invalid) in zip(checkout.raw_questions, checkout.reasons):
            question_id = raw.get("id") if isinstance(raw, dict) else ""
            if not isinstance(question_id, str):
                question_id = ""
            if fingerprint and (question_id, fingerprint) in answered:
                continue
            if side and question_id and (question_id in suppress_ids or question_id in earlier):
                continue
            reasons = []
            if invalid:
                reasons.append(invalid)
            if question_id and question_id in local_seen:
                reasons.append(f"duplicate id: {question_id}")
            local_seen.add(question_id)
            canonical = None
            story_status = "known"
            story_id = raw.get("storyId") if isinstance(raw, dict) else None
            if question_id in checkout.historical:
                reasons.append("set aside as historical")
            if checkout.item_ids is None:
                story_status = "not checked"
            elif isinstance(story_id, str):
                canonical = checkout.aliases.get(story_id, story_id)
                if canonical not in checkout.item_ids:
                    story_status = "unknown"
                    reasons.append(f"unknown story: {story_id}")
            else:
                story_status = "unknown"
                reasons.append("unknown story: missing storyId")
            if side:
                reasons.append(f"in a side checkout: {checkout.root}")
            entries.append(self._display(
                project_name, raw, reason="; ".join(reasons), fingerprint=fingerprint,
                location="side checkout" if side else "main checkout",
                folder=checkout.root if side else None, story_status=story_status,
                canonical_story=canonical if canonical != story_id else None,
            ))
            if question_id:
                seen_ids.add(question_id)
        return entries

    def read(self, project) -> QuestionScan:
        errors = []
        try:
            if not self.takes_questions(project.root):
                return QuestionScan([])
            main = self._checkout(project.root)
        except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as exc:
            return QuestionScan([], f"questions could not be read: {exc}", readable=False)
        sides = []
        answered: set[tuple[str, str]] = set()
        for root in self._roots(project.root):
            if root == project.root.resolve():
                continue
            try:
                sides.append(self._checkout(root))
                answered |= sides[-1].answered
            except FileNotFoundError:
                answered |= self._only_answers(root)
                continue  # A branch from before the project kept questions has none.
            except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as exc:
                answered |= self._only_answers(root)
                errors.append(f"side checkout {root} could not be read: {exc}")
        # An answer often reaches one checkout long before the others. The same question
        # answered in any of them is answered. The main folder's own record comes first, so
        # nothing is closed on the word of another while that record cannot be read.
        elsewhere = set() if main.answer_ids is None else {
            entry for entry in answered if entry[0] not in main.answer_ids}
        questions: list[dict] = []
        seen_side: set[str] = set()
        questions.extend(self._entries(
            project.name, main, side=False, suppress_ids=set(), seen_ids=set(),
            answered=main.answered | elsewhere))
        suppress = {raw.get("id") for raw in main.raw_questions
                    if isinstance(raw, dict) and isinstance(raw.get("id"), str)}
        suppress.update(main.answer_ids or ())
        errors.extend(main.warnings)
        for side in sides:
            questions.extend(self._entries(project.name, side, side=True,
                                           suppress_ids=suppress, seen_ids=seen_side,
                                           answered=answered))
            errors.extend(side.warnings)
        return QuestionScan(questions, "; ".join(dict.fromkeys(errors)))

    def validate_new(self, project, raw: object) -> str:
        if not isinstance(raw, dict):
            return "question must be a JSON object"
        _, _, reason = self._reason(raw)
        if reason:
            if "options" in reason:
                return f"options: {reason}"
            if "evidence" in reason:
                return "evidence: must be a list of non-empty strings"
            return reason
        default = raw.get("default")
        if not isinstance(default, str) or not default.strip():
            return "default must be a non-empty string"
        try:
            main = self._checkout(project.root)
        except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as exc:
            return f"project questions could not be read: {exc}"
        question_id = raw.get("id")
        used = {entry["id"] for entry in main.raw_questions
                if isinstance(entry, dict) and isinstance(entry.get("id"), str)}
        used.update(main.answer_ids or ())
        for root in self._roots(project.root):
            if root == project.root.resolve():
                continue
            try:
                checkout = self._checkout(root)
                used.update(entry["id"] for entry in checkout.raw_questions
                            if isinstance(entry, dict) and isinstance(entry.get("id"), str))
                used.update(checkout.answer_ids or ())
            except (OSError, UnicodeError, json.JSONDecodeError, ValueError):
                continue
        if question_id in used:
            return f"id is already used in this repository: {question_id}"
        if question_id in main.historical:
            return f"id was set aside as historical: {question_id}"
        story_id = raw.get("storyId")
        if main.item_ids is not None:
            target = main.aliases.get(story_id, story_id)
            if target not in main.item_ids:
                return f"storyId is not known to the built graph: {story_id}"
        return ""

"""Validate and file owner questions in a registered project's main checkout."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys

from .file_lock import exclusive_file_lock
from . import hub_questions, hub_registry


MAX_QUESTION_BYTES = 1024 * 1024
EXAMPLE = {
    "id": "question:short-choice-name",
    "storyId": "story:known-story",
    "owner": "Owner",
    "prompt": "Which complete path should the agent take?",
    "options": [
        {"id": "small", "label": "Small", "tradeoff": "Less change, less reach."},
        {"id": "whole", "label": "Whole", "tradeoff": "More reach, more work."},
    ],
    "recommendation": {"optionId": "small", "rationale": "It is reversible."},
    "default": "Take the small path while waiting.",
    "falsifier": "The small path cannot reach the acceptance criteria.",
    "evidence": ["product-spec/stories/known-story.md"],
}


def _project_root(path: Path) -> Path:
    try:
        result = subprocess.run(
            ["git", "-C", str(path), "rev-parse", "--show-toplevel"],
            check=True, capture_output=True, text=True, timeout=5,
        )
        return Path(result.stdout.strip()).resolve()
    except (OSError, subprocess.SubprocessError):
        return path.resolve()


def _takes_questions(project, reader: hub_questions.QuestionReader) -> bool:
    try:
        return reader.takes_questions(project.root)
    except (OSError, UnicodeError, ValueError):
        return True  # An unreadable project explains itself when it is read.


def _select_project(name: str | None, reader: hub_questions.QuestionReader):
    projects = hub_registry.load()
    if name:
        candidate = Path(name).expanduser()
        if candidate.exists():
            for project in projects:
                if candidate.resolve() == Path(project.root).resolve():
                    return project  # named exactly, so it can explain itself
            target = _project_root(candidate)
            for project in projects:
                if target in reader.worktrees(project.root) and _takes_questions(project, reader):
                    return project
        for project in projects:
            if project.id == name or project.name == name:
                return project
        raise hub_registry.HubError(f"unknown project: {name}")
    target = _project_root(Path.cwd())
    for project in projects:
        if target in reader.worktrees(project.root) and _takes_questions(project, reader):
            return project
    raise hub_registry.HubError(
        f"current checkout is not registered with the hub: {target}"
    )


def _read_candidate(filename: str | None) -> object:
    if filename is None:
        raise ValueError("provide a question JSON file, or - for standard input")
    if filename == "-":
        data = sys.stdin.buffer.read(MAX_QUESTION_BYTES + 1)
    else:
        path = Path(filename)
        if not path.is_file():
            raise ValueError(f"not a file: {path}")
        if path.stat().st_size > MAX_QUESTION_BYTES:
            raise ValueError("question file is too large")
        data = path.read_bytes()
    if len(data) > MAX_QUESTION_BYTES:
        raise ValueError("question file is too large")
    return json.loads(data.decode("utf-8"))


def _array_bounds(text: str) -> tuple[int, int]:
    """Return the brackets of the root object's questions array."""
    decoder = json.JSONDecoder()
    index = 0
    depth = 0
    while index < len(text):
        if text[index] in "{[":
            depth += 1
            index += 1
        elif text[index] in "}]":
            depth -= 1
            index += 1
        elif text[index] == '"':
            key, end = decoder.raw_decode(text, index)
            cursor = end
            while cursor < len(text) and text[cursor].isspace():
                cursor += 1
            if (depth == 1 and key == "questions" and cursor < len(text)
                    and text[cursor] == ":"):
                cursor += 1
                while cursor < len(text) and text[cursor].isspace():
                    cursor += 1
                if cursor >= len(text) or text[cursor] != "[":
                    raise ValueError("questions must be an array")
                depth = 0
                quoted = False
                escaped = False
                for close in range(cursor, len(text)):
                    character = text[close]
                    if quoted:
                        if escaped:
                            escaped = False
                        elif character == "\\":
                            escaped = True
                        elif character == '"':
                            quoted = False
                    elif character == '"':
                        quoted = True
                    elif character == "[":
                        depth += 1
                    elif character == "]":
                        depth -= 1
                        if depth == 0:
                            return cursor, close
                break
            index = end
        else:
            index += 1
    raise ValueError("activity file has no questions array")


def _append_preserving_format(source: bytes, question: dict) -> bytes:
    text = source.decode("utf-8")
    # Validate the complete source before doing syntax-aware preservation.
    document = json.loads(text, object_pairs_hook=hub_questions.unique_keys)
    if not isinstance(document, dict) or not isinstance(document.get("questions"), list):
        raise ValueError("activity file must contain a questions array")
    opening, closing = _array_bounds(text)
    newline = "\r\n" if "\r\n" in text else "\n"
    body = text[opening + 1:closing]
    line_start = text.rfind(newline, 0, closing)
    line_start = 0 if line_start < 0 else line_start + len(newline)
    closing_line = text[line_start:closing]
    closing_indent = (closing_line if not closing_line.strip() else
                      closing_line[:len(closing_line) - len(closing_line.lstrip())])
    multiline = newline in (body if body.strip() else text.strip())
    if multiline:
        populated_lines = [line for line in body.splitlines() if line.strip()]
        if populated_lines:
            first = populated_lines[0]
            entry_indent = first[:len(first) - len(first.lstrip())]
        else:
            entry_indent = closing_indent + "  "
        rendered = json.dumps(question, indent=2, ensure_ascii=False)
        rendered = rendered.replace("\n", newline + entry_indent)
        stripped = body.rstrip()
        if stripped:
            trailing = body[len(stripped):]
            replacement = stripped + "," + newline + entry_indent + rendered + trailing
        else:
            replacement = newline + entry_indent + rendered + newline + closing_indent
    else:
        rendered = json.dumps(question, ensure_ascii=False, separators=(",", ":"))
        replacement = body.rstrip() + (", " if body.strip() else "") + rendered
    return (text[:opening + 1] + replacement + text[closing:]).encode("utf-8")


def _check(projects, reader: hub_questions.QuestionReader) -> int:
    hidden = []
    for project in projects:
        scan = reader.read(project)
        if scan.error:
            hidden.append(f"{project.name}: {scan.error}")
        for question in scan.questions:
            if question.get("reason"):
                hidden.append(
                    f"{project.name}: {question['id']}: {question['reason']}"
                )
    for line in hidden:
        print(line)
    return 1 if hidden else 0


def run(args) -> int:
    reader = hub_questions.QuestionReader()
    try:
        if args.example:
            print(json.dumps(EXAMPLE, indent=2, ensure_ascii=False))
            return 0
        if args.check:
            if args.file:
                raise ValueError("--check does not accept a question file")
            projects = hub_registry.load()
            if args.project:
                projects = [_select_project(args.project, reader)]
            return _check(projects, reader)
        project = _select_project(args.project, reader)
        if not _takes_questions(project, reader):
            raise ValueError(f"{project.name} takes no questions (questions.enabled is false); "
                             "file this in its main project")
        candidate = _read_candidate(args.file)
        error = reader.validate_new(project, candidate)
        if error:
            print(f"ask: {error}")
            return 2
        activity_path = reader.activity_path(project.root)
        lock_path = activity_path.with_name(f".{activity_path.name}.lock")
        with exclusive_file_lock(lock_path):
            # Revalidate under the write lock so two agents cannot file the same id.
            reader = hub_questions.QuestionReader()
            error = reader.validate_new(project, candidate)
            if error:
                print(f"ask: {error}")
                return 2
            source = activity_path.read_bytes()
            updated = _append_preserving_format(source, candidate)
            hub_registry.atomic_write(activity_path, updated)
        print(f"filed {candidate['id']} for {project.name}")
        print("http://127.0.0.1:8470/")
        return 0
    except (OSError, UnicodeError, json.JSONDecodeError, ValueError,
            hub_registry.HubError) as exc:
        print(f"ask: {exc}")
        return 2

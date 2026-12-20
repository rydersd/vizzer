"""Merge two branches' owner-answer ledgers by revision.

The ledger is append-only and ordered by revision. Two branches that each
recorded answers conflict as text while agreeing in substance, and a line merge
can glue two answers into one. Git runs this instead, once a project opts in
with ``vizzer answers install-merge``.
"""
from __future__ import annotations

import json
import shlex
import subprocess
from pathlib import Path

from .question_answers import (
    QuestionAnswerError, SCHEMA, _atomic_write, _validate_ledger, answers_path,
)

DRIVER = "vizzer-answers"


def _unique_keys(pairs: list[tuple[str, object]]) -> dict:
    value = dict(pairs)
    if len(value) != len(pairs):
        raise QuestionAnswerError("a JSON object repeats a key")
    return value


def union_answer_ledgers(ours: str, theirs: str) -> str:
    """Every answer from both sides, or an error where they disagree.

    One revision answered two ways is the owner's decision to make, so it is
    refused rather than resolved. The result is validated again, which also
    refuses a missing revision.
    """
    by_revision: dict[int, dict] = {}
    for label, text in (("our", ours), ("their", theirs)):
        try:
            ledger = _validate_ledger(json.loads(text, object_pairs_hook=_unique_keys))
        except (ValueError, RecursionError) as exc:
            raise QuestionAnswerError(f"{label} answer ledger: {exc}") from None
        for answer in ledger["answers"]:
            held = by_revision.setdefault(answer["revision"], answer)
            if json.dumps(held, sort_keys=True) != json.dumps(answer, sort_keys=True):
                raise QuestionAnswerError(
                    f"revision {answer['revision']} holds a different answer on each side")
    answers = [by_revision[revision] for revision in sorted(by_revision)]
    merged = _validate_ledger({
        "schema": SCHEMA,
        "revision": answers[-1]["revision"] if answers else 0,
        "answers": answers,
    })
    return json.dumps(merged, indent=2, ensure_ascii=False) + "\n"


def merge_files(ours: Path, theirs: Path) -> str | None:
    """Git merge driver: write the union over *ours*, or say why it cannot.

    On refusal *ours* becomes both whole files between conflict markers. A line
    merge could look clean here; this can be neither read as a ledger nor
    mistaken for a finished merge.
    """
    mine, other = ours.read_bytes(), theirs.read_bytes()
    try:
        merged = union_answer_ledgers(mine.decode("utf-8"), other.decode("utf-8"))
    except (QuestionAnswerError, UnicodeError) as exc:
        ours.write_bytes(b"<<<<<<< ours\n" + mine.rstrip(b"\n") + b"\n=======\n"
                         + other.rstrip(b"\n") + b"\n>>>>>>> theirs\n")
        return str(exc)
    ours.write_bytes(merged.encode("utf-8"))
    return None


def _git(root: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(root), *args], check=True,
                          capture_output=True, text=True, timeout=30).stdout.strip()


def install_merge(cfg, root: Path) -> str:
    """Register the driver for this clone and the ledger; return the attribute line.

    The attribute is committed with the project. The driver command is Git
    configuration, so each clone registers it once.
    """
    root = root.resolve()
    ledger = answers_path(cfg, root).resolve().relative_to(root).as_posix()
    if Path(ledger).name.casefold() == ".gitattributes":
        raise QuestionAnswerError("questions.answers_path names Git's attributes file")
    if not (root / "vizzer/engine").exists():
        raise QuestionAnswerError("vizzer/engine is missing; run vizzer install first")
    if any(character in ledger for character in ' "\\*?[]!#\t\n'):
        raise QuestionAnswerError(
            f"questions.answers_path {ledger!r} cannot be written as a Git attribute")
    # Git runs a merge driver from the top of the work tree.
    top = Path(_git(root, "rev-parse", "--show-toplevel")).resolve()
    engine = (root / "vizzer/engine").relative_to(top).as_posix()
    # % introduces a placeholder in a driver command.
    command = f"python3 {shlex.quote(engine).replace('%', '%%')} answers merge %A %B"
    attributes, line = root / ".gitattributes", f"/{ledger} merge={DRIVER}"
    current = attributes.read_text(encoding="utf-8") if attributes.exists() else ""
    if line not in current.splitlines():
        separator = "" if not current or current.endswith("\n") else "\n"
        _atomic_write(attributes, f"{current}{separator}{line}\n".encode("utf-8"))
    _git(root, "config", "--local", f"merge.{DRIVER}.name", "Vizzer owner answers by revision")
    _git(root, "config", "--local", f"merge.{DRIVER}.driver", command)
    from .feedback import install_merge as install_feedback_merge
    install_feedback_merge(cfg, root)
    return line

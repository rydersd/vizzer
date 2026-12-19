"""Autosync and the answer-ledger merge driver, run against real Git checkouts."""
from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import sys

import pytest

from vizzer import cli
from vizzer.autosync import _overlap
from vizzer.config import Config, DEFAULTS
from vizzer.model import (
    Graph, Item, OwnerQuestion, OwnerQuestionOption, OwnerQuestionRecommendation,
)
from vizzer.question_answers import append_answer, owner_question_fingerprint

SRC = Path(__file__).resolve().parents[1] / "src"
LEDGER = "vizzer/question-answers.json"


def git(cwd: Path, *args: str, ok: bool = True) -> str:
    result = subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True)
    assert not ok or result.returncode == 0, result.stderr
    return result.stdout.strip()


def question(name: str) -> OwnerQuestion:
    return OwnerQuestion(
        id=f"question:{name}", story_id="story:a", owner="Owner", prompt=f"Which {name}?",
        options=[OwnerQuestionOption("one", "One", "Simple."),
                 OwnerQuestionOption("two", "Two", "Flexible.")],
        recommendation=OwnerQuestionRecommendation("one", "Simple."),
        falsifier="It breaks.", evidence=["docs/a.md:1"])


def answer(root: Path, name: str, option: str = "one") -> None:
    asked = question(name)
    cfg = Config(data=DEFAULTS)
    ledger = root / LEDGER
    revision = json.loads(ledger.read_text())["revision"] if ledger.exists() else 0
    append_answer(Graph(items=[Item(id="story:a", title="A")], owner_questions=[asked]),
                  cfg, root, asked.id, expected_revision=revision,
                  expected_fingerprint=owner_question_fingerprint(asked),
                  kind="option", option_id=option)


@pytest.fixture
def checkouts(tmp_path, monkeypatch):
    """A bare upstream, a served checkout on ``live``, and another author's clone."""
    for role in ("AUTHOR", "COMMITTER"):
        monkeypatch.setenv(f"GIT_{role}_NAME", "Test")
        monkeypatch.setenv(f"GIT_{role}_EMAIL", "test@example.invalid")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", os.devnull)
    monkeypatch.setenv("PYTHONPATH", str(SRC))
    upstream, served, other = (tmp_path / name for name in ("up.git", "served", "other"))
    git(tmp_path, "init", "-q", "--bare", "-b", "main", str(upstream))
    git(tmp_path, "clone", "-q", str(upstream), str(other))
    git(other, "checkout", "-q", "-b", "main")
    (other / "vizzer").mkdir()
    (other / "vizzer/engine").write_text(
        "import sys; from vizzer.cli import main; sys.exit(main())\n")
    (other / "vizzer/vizzer.toml").write_text(
        '[autosync]\nenabled = true\ncheckout_branch = "live"\n')
    (other / ".gitignore").write_text("vizzer/views/\nvizzer/vizzer-graph.json\nsecret.txt\n"
                                      "vizzer/velocity-merges.json\n")
    (other / "notes.md").write_text("one\n")
    answer(other, "base")
    git(other, "add", "-A")
    git(other, "commit", "-qm", "base")
    git(other, "push", "-q", "origin", "main")
    git(tmp_path, "clone", "-q", str(upstream), str(served))
    git(served, "checkout", "-q", "-b", "live")
    return served, other


def publish(other: Path, path: str, text: str, *, force: bool = False) -> None:
    (other / path).parent.mkdir(parents=True, exist_ok=True)
    (other / path).write_text(text)
    git(other, "add", *(["-f"] if force else []), path)
    git(other, "commit", "-qm", f"change {path}")
    git(other, "push", "-q", "origin", "main")


def sync(served: Path, *extra: str) -> int:
    return cli.main(["autosync", "--root", str(served), *extra])


def test_safe_change_merges_rebuilds_and_keeps_local_edits(checkouts, capsys):
    served, other = checkouts
    publish(other, "new.md", "new\n")
    (served / "notes.md").write_text("my unsaved edit\n")
    before = git(served, "rev-parse", "HEAD")

    assert sync(served, "--dry-run") == 0
    assert git(served, "rev-parse", "HEAD") == before

    assert sync(served) == 0, capsys.readouterr().out
    assert (served / "new.md").read_text() == "new\n"
    assert (served / "notes.md").read_text() == "my unsaved edit\n"
    assert (served / "vizzer/views/constellation.html").is_file()
    assert not (served / ".git/vizzer-autosync.refresh").exists()


@pytest.mark.parametrize("case", ["dirty", "ignored", "conflict", "branch", "staged"])
def test_local_work_at_risk_stops_the_merge_and_says_why(checkouts, capsys, case):
    served, other = checkouts
    kept, reason = served / "notes.md", "notes.md"
    if case == "ignored":
        kept, reason = served / "secret.txt", "secret.txt"
        publish(other, "secret.txt", "theirs\n", force=True)
    else:
        publish(other, "notes.md", "theirs\n")
    if case == "branch":
        git(served, "checkout", "-q", "-b", "elsewhere")
        reason = "not live"
    else:
        kept.write_text("mine\n")
    if case == "conflict":
        git(served, "commit", "-qam", "mine")
        reason = "undone"
    if case == "staged":
        git(served, "add", "notes.md")
        reason = "staged"
    before, text = git(served, "rev-parse", "HEAD"), kept.read_text()

    assert sync(served) == 1
    assert reason in capsys.readouterr().out
    assert reason in (served / ".git/vizzer-autosync.blocked").read_text()
    assert git(served, "rev-parse", "HEAD") == before and kept.read_text() == text
    assert not (served / ".git/MERGE_HEAD").exists()
    assert not git(served, "stash", "list")

    git(served, "checkout", "-q", "-B", "live", "origin/main", "-f")
    assert sync(served) == 0
    assert not (served / ".git/vizzer-autosync.blocked").exists()


def test_overlap_sees_a_file_where_the_merge_needs_a_folder():
    assert _overlap({b"a"}, {b"a/b"}, False) == ["a"]
    assert _overlap({b"a/b"}, {b"a"}, False) == ["a/b"]
    assert _overlap({b"Read.md"}, {b"README.md", b"read.md"}, True) == ["Read.md"]
    assert _overlap({b"ab", b"Read.md"}, {b"a/b", b"read.md"}, False) == []


def test_answers_from_two_branches_merge_and_a_disagreement_stops(checkouts, capsys):
    served, other = checkouts
    assert cli.main(["answers", "install-merge", "--root", str(served)]) == 0
    git(served, "add", "-A")
    git(served, "commit", "-qm", "install merge")
    # Upstream records answer 2; the served branch holds 2 and its own 3.
    answer(other, "shared")
    text = (other / LEDGER).read_text()
    publish(other, LEDGER, text)
    (served / LEDGER).write_text(text)
    answer(served, "local")
    git(served, "commit", "-qam", "answers")
    assert sync(served) == 0, capsys.readouterr().out
    merged = json.loads((served / LEDGER).read_text())
    assert [row["questionId"] for row in merged["answers"]] == [
        "question:base", "question:shared", "question:local"]

    # Upstream then uses revision 3 for something else: only the owner can settle it.
    answer(other, "rival")
    publish(other, LEDGER, (other / LEDGER).read_text())
    before = (served / LEDGER).read_text()
    assert sync(served) == 1
    assert (served / LEDGER).read_text() == before

    # By hand, the refusal leaves both sides marked, never a quietly glued file.
    git(served, "merge", "origin/main", ok=False)
    conflicted = (served / LEDGER).read_text()
    assert conflicted.startswith("<<<<<<< ours\n") and "question:rival" in conflicted
    assert LEDGER in git(served, "diff", "--name-only", "--diff-filter=U")

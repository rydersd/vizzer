"""Autosync and the answer-ledger merge driver, run against real Git checkouts."""
from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time

import pytest

from vizzer import autosync as autosync_module, cli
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
    # A hook that refreshes would wait for the lock the merge holds.
    hook = served / ".git/hooks/post-merge"
    hook.parent.mkdir(exist_ok=True)
    hook.write_text("#!/bin/sh\ntouch hook-ran\n")
    hook.chmod(0o755)
    before = git(served, "rev-parse", "HEAD")

    assert sync(served, "--dry-run") == 0
    assert git(served, "rev-parse", "HEAD") == before

    assert sync(served) == 0, capsys.readouterr().out
    assert (served / "new.md").read_text() == "new\n"
    assert (served / "notes.md").read_text() == "my unsaved edit\n"
    assert (served / "vizzer/views/constellation.html").is_file()
    assert not (served / ".git/vizzer-autosync.refresh").exists()
    assert not (served / "hook-ran").exists()


def test_project_in_a_subdirectory_keeps_its_ignored_file(checkouts, capsys):
    served, other = checkouts
    for name in ("engine", "vizzer.toml"):
        publish(other, f"app/vizzer/{name}", (other / "vizzer" / name).read_text())
    assert sync(served) == 0
    publish(other, "app/new.md", "new\n")
    assert sync(served / "app") == 0, capsys.readouterr().out
    assert (served / "app/vizzer/views/constellation.html").is_file()

    publish(other, "app/secret.txt", "theirs\n", force=True)
    (served / "app/secret.txt").write_text("mine\n")
    assert sync(served / "app") == 1
    assert "app/secret.txt" in capsys.readouterr().out
    assert (served / "app/secret.txt").read_text() == "mine\n"


def test_an_answer_saved_by_the_server_during_a_run_is_kept(checkouts):
    served, other = checkouts
    answer(other, "theirs")
    publish(other, LEDGER, (other / LEDGER).read_text())
    target, status = git(other, "rev-parse", "HEAD"), []
    with cli._mutation_guard(served):
        run = threading.Thread(target=lambda: status.append(sync(served)))
        run.start()
        deadline = time.monotonic() + 30
        while git(served, "rev-parse", "-q", "--verify", "refs/vizzer/autosync", ok=False) != target:
            assert time.monotonic() < deadline
            time.sleep(0.02)
        run.join(1)  # Long enough to merge, were it not waiting for this lock.
        answer(served, "mine")
    run.join(60)
    assert status == [1]
    assert "question:mine" in (served / LEDGER).read_text()


def test_a_branch_switched_during_the_fetch_is_not_merged(checkouts, capsys):
    served, other = checkouts
    publish(other, "new.md", "new\n")
    wrapper = served.parent / "upload-pack"
    wrapper.write_text(f"#!/bin/sh\ngit -C '{served}' symbolic-ref HEAD refs/heads/main\n"
                       "exec git-upload-pack \"$@\"\n")
    wrapper.chmod(0o755)
    git(served, "config", "remote.origin.uploadpack", str(wrapper))
    assert sync(served) == 1
    assert "not live" in capsys.readouterr().out
    assert not (served / "new.md").exists()


def test_a_branch_switched_after_the_checks_is_reported(checkouts, monkeypatch, capsys):
    served, other = checkouts
    publish(other, "new.md", "new\n")
    git(served, "branch", "elsewhere")
    check = autosync_module._check_local_work

    def check_then_switch(*args):
        check(*args)
        git(served, "symbolic-ref", "HEAD", "refs/heads/elsewhere")

    monkeypatch.setattr(autosync_module, "_check_local_work", check_then_switch)
    before = git(served, "rev-parse", "live")
    assert sync(served) == 1
    said = capsys.readouterr().out
    assert "elsewhere" in said and f"git reset --keep {before[:12]}" in said
    assert "elsewhere" in (served / ".git/vizzer-autosync.blocked").read_text()


def test_a_command_line_refresh_writes_story_notes_under_the_lock(checkouts, monkeypatch):
    served, _ = checkouts
    entered = []

    def note(*_args):
        def other_writer():
            with cli._mutation_guard(served):
                entered.append("writer")
        writer = threading.Thread(target=other_writer, daemon=True)
        writer.start()
        writer.join(0.5)
        entered.append("note")
        return []

    monkeypatch.setattr(cli, "_journal_superseded_answers", note)
    assert cli.main(["refresh", "--root", str(served)]) == 0
    assert entered[0] == "note", "an answer could be saved while a story was rewritten"


@pytest.mark.parametrize("setting", ['remote = "--upload-pack=x"', 'branch = ""', 'checkout_branch = ""'])
def test_a_wrong_setting_is_a_configuration_error_not_a_blocked_merge(checkouts, capsys, setting):
    served, _ = checkouts
    (served / "vizzer/vizzer.toml").write_text(
        "[autosync]\nenabled = true\n" + ("" if "checkout" in setting else 'checkout_branch = "live"\n')
        + setting + "\n")
    assert sync(served) == 2
    assert f"autosync.{setting.split()[0]}" in capsys.readouterr().out
    assert not (served / ".git/vizzer-autosync.blocked").exists()


@pytest.mark.parametrize("value", ['"false"', "1"])
def test_only_a_real_true_enables_it(checkouts, capsys, value):
    served, other = checkouts
    publish(other, "new.md", "new\n")
    config = served / "vizzer/vizzer.toml"
    config.write_text(config.read_text().replace("enabled = true", f"enabled = {value}"))
    assert sync(served) == 2
    assert "must be true or false" in capsys.readouterr().out
    assert not (served / "new.md").exists()


def test_a_platform_without_file_locks_is_refused(checkouts, monkeypatch, capsys):
    served, other = checkouts
    publish(other, "new.md", "new\n")
    monkeypatch.setattr(autosync_module, "fcntl", None)
    assert sync(served) == 2
    assert "file lock" in capsys.readouterr().out
    assert not (served / "new.md").exists()


def test_install_merge_refuses_the_attributes_file_as_ledger(checkouts):
    served, _ = checkouts
    text = (served / LEDGER).read_text()
    (served / ".gitattributes").write_text(text)
    with open(served / "vizzer/vizzer.toml", "a") as config:
        config.write('[questions]\nanswers_path = ".gitattributes"\n')
    assert cli.main(["answers", "install-merge", "--root", str(served)]) != 0
    assert (served / ".gitattributes").read_text() == text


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
    before, target = (served / LEDGER).read_text(), git(other, "rev-parse", "HEAD")
    capsys.readouterr()
    # A clone that does not track this branch has only the commit to go by.
    git(served, "config", "--unset-all", "remote.origin.fetch")
    assert sync(served) == 1
    assert (served / LEDGER).read_text() == before
    assert f"git merge {target[:12]}" in capsys.readouterr().out

    # By hand, the refusal leaves both sides marked, never a quietly glued file.
    git(served, "merge", target[:12], ok=False)
    conflicted = (served / LEDGER).read_text()
    assert conflicted.startswith("<<<<<<< ours\n") and "question:rival" in conflicted
    assert LEDGER in git(served, "diff", "--name-only", "--diff-filter=U")

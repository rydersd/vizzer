"""Kinds, categories and owning stories for every app string.

Story: product-spec/stories/interface-copy-register.md
"""
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import threading

import pytest

from test_copy_catalogs import _catalog, _configure, _entry, _git, _read
from test_stage_map import _story

RULES = '''
[[copy_rule]]
note = "(?i)alert"
kind = "error"
category = "Alerts"
[[copy_rule]]
text = "(?i)undone"
kind = "warning"
[[copy_rule]]
key = "^brush[.]"
note = "tooltip"
kind = "tool description"
category = "Brushes"
'''
REGISTER = "vizzer/interface-copy-register.jsonl"


def _project(tmp_path: Path, make_repo, strings: dict, pad: dict | None = None) -> Path:
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + RULES)
    _story(repo, "wet-media-undo", "> Status: specced · Release: R2")
    _catalog(repo, "Mac", strings)
    _catalog(repo, "Pad", pad or {})
    return repo


def _set(repo: Path, *changes: dict, by: str = "ryder") -> dict:
    from vizzer.copy_register import set_copy_fields
    return set_copy_fields(repo, list(changes), by=by)


def _events(repo: Path) -> list[dict]:
    return [json.loads(line) for line in (repo / REGISTER).read_text(encoding="utf-8").splitlines()]


def _only(repo: Path) -> dict:
    entries = _read(repo)["entries"]
    assert len(entries) == 1
    return entries[0]


def test_rules_register_a_new_string_and_say_so(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {
        "Gone": _entry("Alert: message.", "This cannot be undone."),
        "brush.tip": _entry("Brush tooltip.", "Pick a tip"),
        "Plain": _entry("Toolbar: button.", "Plain"),
    })
    entries = {e["key"]: e for e in _read(repo)["entries"]}

    # The first rule that matches and sets a field decides that field.
    assert (entries["Gone"]["kind"], entries["Gone"]["category"]) == ("error", "Alerts")
    assert (entries["brush.tip"]["kind"], entries["brush.tip"]["category"]) == ("tool description", "Brushes")
    assert entries["brush.tip"]["sources"]["kind"] == "rule"
    assert (entries["Plain"]["kind"], entries["Plain"]["sources"]["kind"]) == ("label", "default")
    assert entries["Plain"]["owner"] is None
    assert not (repo / REGISTER).exists()  # reading never writes


def test_a_set_value_beats_the_comment_which_beats_a_rule(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {
        "Gone": _entry("kind:info; category:wet; rule:clears undo", "This cannot be undone.")})
    entry = _only(repo)
    assert (entry["kind"], entry["sources"]["kind"]) == ("info", "comment")

    _set(repo, {"catalog": "mac", "key": "Gone", "kind": "warning", "story": "story:wet-media-undo"})
    entry = _only(repo)
    assert (entry["kind"], entry["sources"]["kind"]) == ("warning", "set")
    assert (entry["owner"], entry["sources"]["owner"]) == ("story:wet-media-undo", "set")
    assert (entry["category"], entry["sources"]["category"]) == ("wet", "comment")

    _set(repo, {"catalog": "mac", "key": "Gone", "kind": None})  # None goes back to the comment
    assert _only(repo)["kind"] == "info"
    assert _only(repo)["owner"] == "story:wet-media-undo"


def test_the_same_key_in_another_catalog_is_left_alone(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {"Back": _entry("A.", "Back")}, {"Back": _entry("B.", "Back")})
    _set(repo, {"catalog": "mac", "key": "Back", "category": "Library"})
    assert [e["category"] for e in _read(repo)["entries"]] == ["Library", "uncategorized"]


def test_each_event_says_who_when_and_which_text(tmp_path, make_repo):
    import hashlib

    repo = _project(tmp_path, make_repo, {"Back": _entry("A.", "Go back")})
    _set(repo, {"catalog": "mac", "key": "Back", "kind": "label"}, by="ryder")
    _set(repo, {"catalog": "mac", "key": "Back", "kind": "info"}, by="agent-1")
    first, second = _events(repo)
    assert (first["by"], first["action"], first["catalog"], first["key"]) == ("ryder", "set", "mac", "Back")
    assert first["basis"] == hashlib.sha256("Go back".encode()).hexdigest()
    assert first["at"] < second["at"] and first["id"] != second["id"]


@pytest.mark.parametrize("change, message", [
    ({"catalog": "mac", "key": "Missing", "kind": "info"}, "Missing"),
    ({"catalog": "nope", "key": "Back", "kind": "info"}, "nope"),
    ({"catalog": "mac", "key": "Back", "story": "story:invented"}, "story:invented"),
    ({"catalog": "mac", "key": "Back", "kind": "two\nlines"}, "kind"),
    ({"catalog": "mac", "key": "Back", "colour": "red"}, "colour"),
    ({"catalog": "mac", "key": "Back"}, "Back"),
])
def test_a_bad_change_refuses_the_whole_batch(tmp_path, make_repo, change, message):
    repo = _project(tmp_path, make_repo, {"Back": _entry("A.", "Back")})
    with pytest.raises(ValueError, match=message):
        _set(repo, {"catalog": "mac", "key": "Back", "kind": "info"}, change)
    assert not (repo / REGISTER).exists()


def test_two_branches_merge_without_losing_an_event(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {"Back": _entry("A.", "Back"), "Dry": _entry("B.", "Dry")})
    _set(repo, {"catalog": "mac", "key": "Back", "kind": "info"})
    _git(repo, "init", "-q")
    _git(repo, "add", "-A")
    _git(repo, "commit", "-qm", "base")
    base = _git(repo, "branch", "--show-current")
    _git(repo, "checkout", "-qb", "other")
    _set(repo, {"catalog": "mac", "key": "Dry", "kind": "warning"})
    _git(repo, "commit", "-qam", "theirs")
    _git(repo, "checkout", "-q", base)
    _set(repo, {"catalog": "mac", "key": "Back", "kind": "error"})
    _git(repo, "commit", "-qam", "ours")
    _git(repo, "merge", "-q", "--no-edit", "other")

    assert {e["key"]: e["kind"] for e in _read(repo)["entries"]} == {"Back": "error", "Dry": "warning"}
    assert len(_events(repo)) == 3


def test_a_repeated_line_counts_once_and_order_in_the_file_does_not_matter(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {"Back": _entry("A.", "Back")})
    _set(repo, {"catalog": "mac", "key": "Back", "kind": "info"})
    _set(repo, {"catalog": "mac", "key": "Back", "kind": "error"})
    path = repo / REGISTER
    first, second = path.read_text().splitlines()
    path.write_text("\n".join([second, first, second]) + "\n")
    assert _only(repo)["kind"] == "error"


WRONG_TIME = json.dumps({"id": "0" * 16, "at": 1, "by": "ryder", "action": "set", "catalog": "mac", "key": "Back",
                         "basis": "0" * 64, "fields": {"kind": "info"}})


@pytest.mark.parametrize("line", ['{"id": "x"}', "not json", "<<<<<<< ours", WRONG_TIME])
def test_a_damaged_register_names_the_line_and_is_not_overwritten(tmp_path, make_repo, line):
    repo = _project(tmp_path, make_repo, {"Back": _entry("A.", "Back")})
    _set(repo, {"catalog": "mac", "key": "Back", "kind": "info"})
    path = repo / REGISTER
    path.write_text(path.read_text() + line + "\n")
    damaged = path.read_bytes()
    with pytest.raises(ValueError, match="line 2"):
        _read(repo)
    with pytest.raises(ValueError, match="line 2"):
        _set(repo, {"catalog": "mac", "key": "Back", "kind": "error"})
    assert path.read_bytes() == damaged


def test_a_key_with_an_unusual_line_break_stays_readable(tmp_path, make_repo):
    key = "First\u2028second\u0085third"
    repo = _project(tmp_path, make_repo, {key: _entry("Where it appears: menu", "Undo")})

    _set(repo, {"catalog": "mac", "key": key, "kind": "warning"})
    _set(repo, {"catalog": "mac", "key": key, "category": "Undo"})

    assert (_only(repo)["kind"], _only(repo)["category"]) == ("warning", "Undo")


def test_writers_at_the_same_time_all_land(tmp_path, make_repo):
    strings = {f"Key {n}": _entry("A.", f"Text {n}") for n in range(8)}
    repo = _project(tmp_path, make_repo, strings)
    failures = []

    def write(key):
        try:
            _set(repo, {"catalog": "mac", "key": key, "kind": "info"})
        except BaseException as exc:
            failures.append(exc)

    threads = [threading.Thread(target=write, args=(key,)) for key in strings]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert failures == []
    assert {e["kind"] for e in _read(repo)["entries"]} == {"info"}


def test_a_set_story_feeds_the_change_flags(tmp_path, make_repo):
    from vizzer.copy_inventory import confirm_interface_copy

    repo = _project(tmp_path, make_repo, {"Dry": _entry("Toolbar.", "Dry")})
    _set(repo, {"catalog": "mac", "key": "Dry", "story": "story:wet-media-undo"})
    confirm_interface_copy(repo, "story:wet-media-undo")
    assert _read(repo)["stories"]["story:wet-media-undo"]["copyChanged"] is False
    _catalog(repo, "Mac", {"Dry": _entry("Toolbar.", "Dry it")})
    assert _read(repo)["stories"]["story:wet-media-undo"]["copyChanged"] is True


def test_a_bad_rule_is_a_config_error(tmp_path, make_repo):
    from vizzer.config import Config, ConfigError

    for rule, message in [('note = "("\nkind = "info"', "copy_rule"), ('note = "a"', "copy_rule"),
                          ('kind = "info"', "copy_rule")]:
        folder = tmp_path / str(abs(hash(rule)))
        folder.mkdir()
        repo = make_repo(folder, "mixed_proj")
        _configure(repo)
        config = repo / "vizzer" / "vizzer.toml"
        config.write_text(config.read_text() + f"\n[[copy_rule]]\n{rule}\n")
        with pytest.raises(ConfigError, match=message):
            Config.load(repo)


def test_the_command_line_sets_fields_from_a_file(tmp_path, make_repo, capsys):
    from vizzer.cli import main

    repo = _project(tmp_path, make_repo, {"Back": _entry("A.", "Back")})
    changes = tmp_path / "changes.json"
    changes.write_text(json.dumps([{"catalog": "mac", "key": "Back", "kind": "info"}]))
    assert main(["copy", "set", str(changes), "--by", "agent-1", "--root", str(repo)]) == 0
    assert _only(repo)["kind"] == "info"
    changes.write_text(json.dumps([{"catalog": "mac", "key": "Nope", "kind": "info"}]))
    assert main(["copy", "set", str(changes), "--by", "agent-1", "--root", str(repo)]) == 2
    assert "Nope" in capsys.readouterr().err


def test_the_hub_notices_a_changed_register(tmp_path, make_repo):
    from vizzer.hub_watch import source_signature

    repo = _project(tmp_path, make_repo, {"Back": _entry("A.", "Back")})
    before = source_signature(repo)
    _set(repo, {"catalog": "mac", "key": "Back", "kind": "info"})
    assert source_signature(repo) != before

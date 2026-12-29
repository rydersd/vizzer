"""User interface text discussions. Story: user-interface-text-discussion.md."""
from __future__ import annotations

import json
from unittest.mock import patch

import pytest

from vizzer.cli import main
from vizzer.copy_inventory import CopyInventoryError
from vizzer.copy_register import write_copy_changes
from vizzer.copy_wording import _check_arguments

from test_copy_apply import _apply, _approve, _project as apply_project
from test_copy_catalogs import _entry, _read, _unit
from test_copy_register import REGISTER, _events
from test_copy_review import _call, _entry_of, _project, _served


@pytest.fixture
def repo(tmp_path, make_repo):
    return _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry", fr=_unit("Sécher"))},
                    {"Dry": _entry("Menu.", "Dry")})


def _change(action="flag", language="", note="Verb or adjective?", **extra):
    change = {"catalog": "mac", "key": "Dry", "action": action, "language": language, "note": note}
    if action == "flag":
        change["topic"] = "meaning"
    return {**change, **extra}


def test_discussions_keep_history_and_leave_an_open_edit_current(repo):
    before = _entry_of(repo)
    assert "discussion" not in before
    result = write_copy_changes(repo, [_change(), _change(language="de", topic="culture", version="old")],
                                by="agent-1")
    assert set(result["entries"][0]["discussion"]) == {"", "de"}
    assert "discussion" not in _entry_of(repo, catalog="pad")
    write_copy_changes(repo, [_change("answer", note="Verb.\nIt is a button.")], by="editor")
    write_copy_changes(repo, [_change(topic="length", note="Will it fit?")], by="agent-2")
    write_copy_changes(repo, [_change("close", note="")], by="writer")
    closed = _entry_of(repo)["discussion"][""]
    assert not closed["open"] and closed["topic"] == "length"
    events = _events(repo)
    assert set(events[0]) == {"id", "at", "by", "action", "catalog", "key", "language", "topic", "note"}
    assert set(events[-1]) == (set(events[0]) - {"topic"}) | {"flag"}
    assert events[2]["flag"] == events[-1]["flag"] == closed["id"] == events[0]["id"]
    assert closed["notes"] == [
        {k: event[k] for k in ("by", "at", "action", "note")} for event in events if not event["language"]]
    assert [item["by"] for item in closed["notes"]] == ["agent-1", "editor", "agent-2", "writer"]

    write_copy_changes(repo, [_change(topic="other")], by="agent-3")
    path = repo / REGISTER
    lines = path.read_text().splitlines()
    path.write_text("\n".join([*reversed(lines), lines[0]]) + "\n")
    after = _entry_of(repo)
    threads = after.pop("discussion")
    assert after == before
    assert threads[""]["open"] and threads[""]["topic"] == "other"
    assert threads[""]["notes"][:-1] == closed["notes"]
    assert threads["de"]["topic"] == "culture"
    write_copy_changes(repo, [{"catalog": "mac", "key": "Dry", "action": "propose", "language": "de",
                               "text": "Trocknen", "version": before["version"]}], by="editor")
    assert _entry_of(repo)["discussion"] == threads


@pytest.mark.parametrize("bad, why", [
    (_change(language="fr"), "not configured"),  # Present in the app, but not configured.
    (_change(topic="grammar"), "topic"),
    (_change(note=""), "note"),
    (_change(note=" space"), "note"),
    (_change(note="a\tb"), "note"),
    (_change(note="a" * 1001), "note"),
    (_change("answer", "de", ""), "note"),
    (_change("answer", "de", flag="g" * 16), "16 lowercase hex"),
    (_change("close", "de", "", topic="meaning"), "topic"),
    (_change("answer", "ja"), "no open discussion"),
    (_change("close", "ja", ""), "no open discussion"),
    (_change(topic="other"), "Repeated discussion"),
    (_change(form=""), "form"),
    ({"catalog": "mac", "key": "Dry", "action": "set", "kind": "button"}, "action"),
])
def test_a_bad_change_refuses_the_whole_discussion_batch(repo, bad, why):
    write_copy_changes(repo, [_change(language="de")], by="agent-1")
    before = (repo / REGISTER).read_bytes()
    with pytest.raises(CopyInventoryError, match=why):
        write_copy_changes(repo, [_change(), bad], by="agent-2", mode="discuss")
    assert (repo / REGISTER).read_bytes() == before


def test_the_source_language_is_the_text_itself(repo):
    write_copy_changes(repo, [_change(language="en")], by="agent-1")
    assert set(_entry_of(repo)["discussion"]) == {""}
    with pytest.raises(CopyInventoryError, match="Repeated discussion"):
        write_copy_changes(repo, [_change(language="en"), _change()], by="agent-1")


def test_merged_branches_and_a_dropped_language_never_stop_the_page(repo):
    write_copy_changes(repo, [_change(), _change(language="ja", topic="culture")], by="agent-1")
    write_copy_changes(repo, [_change("close", note="Settled here.")], by="writer")
    path = repo / REGISTER
    closed = _events(repo)[-1]
    # Another branch closed the same discussion, and answered one whose flag was not merged.
    second = {**closed, "id": "b" * 16, "at": "2099-01-01T00:00:00.000000Z", "note": "And here."}
    orphan = {**second, "id": "c" * 16, "action": "answer", "language": "de", "flag": "d" * 16}
    path.write_text(path.read_text() + json.dumps(second) + "\n" + json.dumps(orphan) + "\n")
    threads = _entry_of(repo)["discussion"]
    assert not threads[""]["open"] and [n["note"] for n in threads[""]["notes"]][-2:] == ["Settled here.", "And here."]
    assert not threads["de"]["open"] and threads["de"]["topic"] == "other"
    assert threads["de"]["notes"][0]["note"] == orphan["note"]
    with pytest.raises(CopyInventoryError, match="no open discussion"):
        write_copy_changes(repo, [_change("close", note="")], by="writer")

    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text().replace('"ja"', '"it"'))
    assert set(_entry_of(repo)["discussion"]) == {"", "de"}
    write_copy_changes(repo, [_change(note="Still open for changes.")], by="writer")


def test_a_late_close_cannot_close_a_new_discussion(repo):
    write_copy_changes(repo, [_change()], by="agent-1")
    first = _entry_of(repo)["discussion"][""]["id"]
    write_copy_changes(repo, [_change("close", flag=first)], by="writer")
    close = _events(repo)[-1]
    write_copy_changes(repo, [_change()], by="agent-2")
    current = _events(repo)[-1]["id"]
    assert current != first
    message = "This discussion was closed and a new one was opened. Check it first."
    for action in ("answer", "close"):
        with pytest.raises(CopyInventoryError, match=message):
            write_copy_changes(repo, [_change(action, flag=first)], by="writer")

    with (repo / REGISTER).open("a") as stream:
        for action, digit in (("answer", "a"), ("close", "b")):
            late = {**close, "action": action, "id": digit * 16, "at": "2099-01-01T00:00:00.000000Z",
                    "note": f"Late {action}"}
            stream.write(json.dumps(late) + "\n")
    thread = _entry_of(repo)["discussion"][""]
    assert thread["open"] and thread["id"] == current
    assert [item["note"] for item in thread["notes"][3:]] == ["Late answer", "Late close"]


@pytest.mark.parametrize("mode", ["discuss", "page"])
def test_close_without_a_note_records_an_empty_note(repo, mode):
    write_copy_changes(repo, [_change()], by="agent-1")
    close = _change("close")
    del close["note"]
    write_copy_changes(repo, [close], by="writer", mode=mode)
    assert _events(repo)[-1]["note"] == ""
    assert not _entry_of(repo)["discussion"][""]["open"]


def test_a_close_is_seen_by_the_next_change_and_a_closed_thread_cannot_be_answered(repo):
    write_copy_changes(repo, [_change()], by="agent-1")
    close = _change("close", note="Resolved.")
    with pytest.raises(CopyInventoryError, match="no open discussion"):
        write_copy_changes(repo, [close, _change("answer")], by="agent-2", mode="discuss")
    assert _entry_of(repo)["discussion"][""]["open"]
    write_copy_changes(repo, [close], by="agent-2")
    with pytest.raises(CopyInventoryError, match="no open discussion"):
        write_copy_changes(repo, [_change("answer")], by="agent-1")
    assert _entry_of(repo)["discussion"][""]["notes"][-1]["note"] == "Resolved."


def test_discussion_neither_reopens_approval_nor_changes_what_is_applied(tmp_path, make_repo):
    repo, checkout = apply_project(tmp_path, make_repo)
    _approve(repo, "de", "Trocknen")
    before = _entry_of(repo)
    write_copy_changes(repo, [_change(language="de"), _change(language="ja")], by="agent-1")
    row = _entry_of(repo)
    assert row["version"] == before["version"]
    assert row["review"] == before["review"]
    assert row["review"]["de"][""]["state"] == "approved"
    assert [(c["language"], c["after"]) for c in _apply(repo, checkout)["changes"]] == [("de", "Trocknen")]


@pytest.mark.parametrize("invalid", [
    {"basis": "0" * 64}, {"form": ""}, {"was": None}, {"topic": []}, {"language": "f r"},
    {"note": ""}, {"note": "bad\rnote"}, {"note": None}, {"action": "answer"}, {"action": "close"},
])
def test_malformed_discussion_lines_are_refused_on_read_and_write(repo, invalid):
    write_copy_changes(repo, [_change()], by="agent-1")
    path = repo / REGISTER
    event = {**_events(repo)[0], **invalid}
    path.write_text(json.dumps(event) + "\n")
    damaged = path.read_bytes()
    with pytest.raises(CopyInventoryError, match="line 1"):
        _read(repo)
    with pytest.raises(CopyInventoryError, match="line 1"):
        write_copy_changes(repo, [_change()], by="agent-2")
    assert path.read_bytes() == damaged


def test_discuss_and_list_report_only_open_threads(repo, tmp_path, capsys):
    path = tmp_path / "changes.json"
    command = ["copy", "discuss", "--by", "agent-1", "--root", str(repo), str(path)]
    path.write_text(json.dumps([_change(), _change(language="de", topic="culture", note="Idiom?")]))
    assert main(command) == 0
    assert capsys.readouterr().out == "copy discuss: 2 changes\n"
    path.write_text(json.dumps([_change("answer", "de", "Yes.\nCommon here."), _change("close", note="")]))
    assert main(command) == 0
    capsys.readouterr()
    assert main(["copy", "list", "--discussion", "--root", str(repo)]) == 0
    output = capsys.readouterr().out
    assert output.startswith("mac/Dry de culture\n  ")
    assert "agent-1 (flag): Idiom?" in output and "Yes.\n    Common here." in output
    assert "Verb or adjective?" not in output


def test_only_local_hub_addresses_are_exposed_and_any_author_can_discuss(repo, monkeypatch):
    with _served(repo) as port:
        for url in ("http://127.0.0.1:8123/", "http://localhost:8470"):
            monkeypatch.setenv("VIZZER_HUB_URL", url)
            status, page = _call(port, "GET")
            assert status == 200 and page["hubUrl"] == url
        for url in ("", "https://localhost:8470/", "http://localhost.example:8470/", "http://localhost:8470/map",
                    "http://localhost:8470@elsewhere.example/", "http://127.0.0.1:80\n", "http://localhost/"):
            monkeypatch.setenv("VIZZER_HUB_URL", url)
            status, page = _call(port, "GET")
            assert status == 200 and "hubUrl" not in page
        status, result = _call(port, "POST", {"by": "guest", "changes": [_change()]}, token=page["csrfToken"])
        assert status == 200 and result["entries"][0]["discussion"][""]["notes"][0]["by"] == "guest"


def test_the_hub_passes_its_bound_port_to_project_servers(tmp_path, monkeypatch):
    from vizzer import hub, hub_servers

    monkeypatch.setattr(hub.Hub, "scan_themes", lambda self: None)
    supervisor = hub_servers.Supervisor(lambda: [])
    with hub.make_server(0, hub.Hub(supervisor, None)) as server:
        with patch.object(hub_servers.subprocess, "Popen") as popen:
            supervisor._start_child(tmp_path, 8123, tmp_path / "server.log", tmp_path / "engine")
        env = popen.call_args.kwargs["env"]
        assert env["VIZZER_HUB_URL"] == f"http://127.0.0.1:{server.server_port}/"
        assert "PYTHONPATH" not in env


def test_percentages_in_prose_and_space_flags_in_format_strings():
    _check_arguments("4% to 1600%", "4 % bis 1600 %", False)
    _check_arguments("Half", "50 % de la taille", False)
    _check_arguments("Half", "50 % d", False)
    _check_arguments("Count: % d", "Anzahl: %d", False)
    with pytest.raises(CopyInventoryError, match="missing % d"):
        _check_arguments("Count: % d", "Anzahl", False)
    with pytest.raises(CopyInventoryError, match="Use %%"):
        _check_arguments("Zoom %@", "%@ 4% to 1600%%", False)
    _check_arguments("Zoom %@", "%@ 4%% to 1600%%", False)


def test_a_digit_before_a_formatted_value_does_not_turn_it_into_prose():
    _check_arguments("Half", "50 % der Breite", False)
    _check_arguments("Sensor 1 % .2f V", "Sensor 1 %.2f V", False)
    with pytest.raises(CopyInventoryError, match="missing % .2f"):
        _check_arguments("Sensor 1 % .2f V", "Sensor 1 V", False)

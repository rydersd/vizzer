"""Automated translation verdicts. Story: automated-translation-review.md."""
from __future__ import annotations

import json
import threading
from unittest.mock import Mock

import pytest

from vizzer import cli, copy_register, copy_wording
from vizzer.config import Config, ConfigError
from vizzer.copy_inventory import CopyInventoryError
from vizzer.copy_register import write_copy_changes
from vizzer.model import Graph

from test_copy_catalogs import CONFIG, _catalog, _entry, _read, _unit
from test_copy_register import REGISTER, _events
from test_copy_review import _call, _decide, _propose, _review


REVIEWERS = '''
[[copy_reviewer]]
name = "Sam"
languages = ["en", "de"]
[[copy_reviewer]]
name = "reader.auto"
languages = ["de"]
[[copy_reviewer]]
name = "checker.auto"
languages = ["de"]
'''
DRY = {"catalog": "mac", "key": "Dry", "language": "de"}
APPROVE = {**DRY, "action": "approve", "english": "Dry", "text": "Trocknen"}
RETURN = {**APPROVE, "action": "return", "reason": "Use the adjective."}


@pytest.fixture
def repo(tmp_path):
    (tmp_path / "vizzer").mkdir()
    (tmp_path / "vizzer/vizzer.toml").write_text(CONFIG.format(extra="") + REVIEWERS)
    _catalog(tmp_path, "Mac", {"Dry": _entry("Button.", "Dry", de=_unit("Trocken"), ja=_unit("乾かす"))})
    _catalog(tmp_path, "Pad", {})
    return tmp_path


def _file(repo, changes, by="reader.auto", command="review"):
    path = repo / "changes.json"
    path.write_text(json.dumps(changes))
    return cli.main(["copy", command, str(path), "--by", by, "--root", str(repo)])


def test_only_configured_automation_can_file_verdicts_from_the_cli(repo, capsys, monkeypatch):
    config = repo / "vizzer/vizzer.toml"
    original = config.read_text()
    for invalid in ('languages = ["de"]\nautomated = true', 'languages = []', ''):
        config.write_text(original.replace('languages = ["de"]', invalid))
        with pytest.raises(ConfigError, match="copy_reviewer"):
            Config.load(repo)
    config.write_text(original.replace('languages = ["de"]', 'languages = ["en"]'))
    with pytest.raises(ConfigError, match="source language"):
        _read(repo)
    config.write_text(original)

    verdict = dict(APPROVE, text="Trocken")
    assert _file(repo, verdict) == 2
    assert "JSON array" in capsys.readouterr().err
    for by in ("Sam", "stranger", "unknown.auto"):
        assert _file(repo, [verdict], by=by) == 2
        assert "automated" in capsys.readouterr().err
    assert _file(repo, [dict(verdict, language="ja", text="乾かす")]) == 2
    assert "Dry" in capsys.readouterr().err
    approval = {**DRY, "action": "approve", "version": _read(repo)["entries"][0]["version"]}
    for command in ("propose", "set", "discuss"):
        for by in ("Sam", "reader.auto"):
            assert _file(repo, [approval], by=by, command=command) == 2
            assert "Invalid copy action" in capsys.readouterr().err
    for by in ("reader.auto", "unknown.auto"):
        with pytest.raises(CopyInventoryError, match="automated reviewer"):
            write_copy_changes(repo, [approval], by=by, mode="decide")
    assert not (repo / REGISTER).exists()
    assert _file(repo, [verdict]) == 0

    monkeypatch.setattr(cli, "_schedule_background_refresh", lambda root: None)
    server = cli._make_serve_server(repo, Graph(), repo, 0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        port = server.server_address[1]
        status, page = _call(port, "GET")
        assert status == 200 and page["available"]
        assert page["reviewers"] == [{"name": "Sam", "languages": ["en", "de"]}]
        assert "automatedReviewers" not in page
        row = page["entries"][0]
        assert row["review"]["de"][""]["by"] == "reader.auto"
        body = {"by": "reader.auto", "changes": [dict(approval, version=row["version"])]}
        status, error = _call(port, "POST", body, token=page["csrfToken"])
        assert status == 400 and "automated reviewer" in error["error"]
        proposal = {**DRY, "action": "propose", "text": "Trocknen", "version": row["version"]}
        status, error = _call(port, "POST", {"by": "unknown.auto", "changes": [proposal]}, token=page["csrfToken"])
        assert status == 400 and "automated reviewer" in error["error"]
        assert len(_events(repo)) == 1
        status, saved = _call(port, "POST", dict(body, by="Sam"), token=page["csrfToken"])
        assert status == 200 and saved["entries"][0]["review"]["de"][""]["by"] == "Sam"
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def test_another_verdict_does_not_change_who_proposed_the_wording(repo):
    _propose(repo, "de", "Trocknen", by="reader.auto")
    for verdict in (RETURN, APPROVE):
        assert _file(repo, [verdict], by="checker.auto") == 0
        for change in (APPROVE, RETURN):
            with pytest.raises(CopyInventoryError, match="own proposal"):
                write_copy_changes(repo, [change], by="reader.auto", mode="review")
    # Removing the other reviewer cannot turn its verdicts into a person's.
    config = repo / "vizzer/vizzer.toml"
    config.write_text(config.read_text().replace("checker.auto", "new.auto"))
    # Nor can another author's identical proposal hide who wrote it first.
    _propose(repo, "de", "Trocknen", by="translator")
    with pytest.raises(CopyInventoryError, match="own proposal"):
        write_copy_changes(repo, [APPROVE], by="reader.auto", mode="review")
    assert _file(repo, [APPROVE], by="new.auto") == 0


def test_a_page_that_showed_the_app_text_cannot_decide_the_reviewed_wording(repo):
    _propose(repo, "de", "Trocknen", by="translator")
    assert _file(repo, [RETURN]) == 0
    before = (repo / REGISTER).read_bytes()
    for action, extra in (("approve", {}), ("return", {"reason": "No."}), ("approve", {"reviewed": 1})):
        with pytest.raises(CopyInventoryError, match="Reload"):
            _decide(repo, action, "de", by="Sam", **extra)
    assert (repo / REGISTER).read_bytes() == before
    _decide(repo, "approve", "de", by="Sam", reviewed=True)
    assert _review(repo, "de")["text"] == "Trocknen" and _review(repo, "de")["state"] == "approved"


def test_a_person_or_an_open_discussion_takes_precedence(repo):
    def refuse(verdict, why):
        before = (repo / REGISTER).read_bytes()
        with pytest.raises(CopyInventoryError, match=why) as error:
            write_copy_changes(repo, [verdict], by="reader.auto", mode="review")
        assert "Dry" in str(error.value)
        assert (repo / REGISTER).read_bytes() == before

    _propose(repo, "de", "Trockne", by="reader.auto")
    refuse(dict(APPROVE, text="Trockne"), "own proposal")
    refuse(dict(RETURN, text="Trockne"), "own proposal")
    _propose(repo, "de", "Trocknen", by="translator")
    for language in ("de", ""):
        flag = {**DRY, "language": language, "action": "flag", "topic": "meaning", "note": "Verb?"}
        write_copy_changes(repo, [flag], by="Sam", mode="discuss")
        refuse(APPROVE, "open discussion")
        refuse(RETURN, "open discussion")
        write_copy_changes(repo, [{**DRY, "language": language, "action": "close"}], by="Sam", mode="discuss")
    write_copy_changes(repo, [dict(flag, language="ja")], by="Sam", mode="discuss")

    assert _file(repo, [APPROVE]) == 0
    assert _review(repo, "de")["waiting"]
    _decide(repo, "approve", "de", by="Sam")
    assert _review(repo, "de")["text"] == "Trocknen"
    refuse(RETURN, "person")
    # Reopening after an English change is not a new proposal.
    _catalog(repo, "Mac", {"Dry": _entry("Button.", "Dry now", de=_unit("Trocken"))})
    assert _review(repo, "de")["reopened"]
    refuse(dict(APPROVE, english="Dry now"), "person")

    _propose(repo, "de", "Jetzt trocknen")
    updated = dict(RETURN, english="Dry now", text="Jetzt trocknen")
    assert _file(repo, [updated]) == 0
    _decide(repo, "return", "de", by="Sam", reason="Too long.", reviewed=True)
    assert _review(repo, "de")["text"] == "Jetzt trocknen"
    refuse(updated, "person")
    refuse(dict(APPROVE, english="Dry now", text="Jetzt trocknen"), "person")
    _propose(repo, "de", "Trocknen")
    refuse(dict(APPROVE, english="Dry now"), "person")
    _propose(repo, "de", "Jetzt trocknen", by="Sam")
    assert _review(repo, "de")["state"] == "proposed"
    refuse(updated, "person")


def test_many_verdicts_share_one_english_snapshot_per_row(repo, monkeypatch):
    forms = [f"device{i}" for i in range(20)]
    _catalog(repo, "Mac", {"Dry": {"localizations": {
        "en": {"variations": {"device": {form: _unit(form) for form in forms}}},
        "de": {"variations": {"device": {form: _unit("Trocken") for form in forms}}},
    }}})
    _decide(repo, "approve", "de", form=forms[0], by="Sam")
    batch = [dict(APPROVE, form=form, english=form, text="Trocken") for form in forms[1:]]
    source = Mock(wraps=copy_wording.effective_source)
    basis = Mock(wraps=copy_wording._basis)
    monkeypatch.setattr(copy_wording, "effective_source", source)
    monkeypatch.setattr(copy_wording, "_basis", basis)
    assert _file(repo, batch) == 0
    assert source.call_count == basis.call_count == 1


def test_a_batch_checks_the_exact_translation_and_effective_english_before_appending(repo, capsys, monkeypatch):
    devices = {"iphone": "Phone", "other": "Device"}
    strings = {
        "Dry": _entry("Button.", "Dry", de=_unit("Trocken")),
        "Device": {"localizations": {
            "en": {"variations": {"device": {key: _unit(text) for key, text in devices.items()}}},
            "de": {"variations": {"device": {"iphone": _unit("Telefon"), "ipad": _unit("Tablet")}}},
        }},
        "Images": _entry("Count.", "Images", de={"variations": {"plural": {
            "one": _unit("Bild"), "other": _unit("Bilder")}}}),
    }
    _catalog(repo, "Mac", strings)
    _propose(repo, "en", "Dry now ")
    _decide(repo, "approve", "en", by="Sam")
    dry = dict(APPROVE, english="Dry now ", text="Trocken")
    phone = dict(APPROVE, key="Device", form="iphone", english="Phone", text="Telefon")
    tablet = dict(APPROVE, key="Device", form="ipad", english=devices, text="Tablet")
    image = dict(RETURN, key="Images", form="one", english="Images", text="Bild", reason="Check the count.")
    before = (repo / REGISTER).read_bytes()
    for bad in (dict(dry, text="Trocken "), dict(dry, english="Dry now"), dict(dry, english="Dry"),
                dict(phone, english="Device"), dict(tablet, english="Device"),
                dict(tablet, english=dict(devices, iphone="Old")), dict(tablet, english={"other": "Device"}),
                dict(dry, action="propose"), dict(dry, reason="OK"), dict(dry, action="return"),
                {k: v for k, v in dry.items() if k != "english"}, {k: v for k, v in dry.items() if k != "text"}):
        assert _file(repo, [image, bad]) == 2
        assert bad["key"] in capsys.readouterr().err
        assert (repo / REGISTER).read_bytes() == before

    # Two source events plus 9,998 distinct proposals. Count visits instead of
    # making a busy machine fail a timing threshold.
    strings.update({str(i): _entry("Button.", "Dry") for i in range(9998)})
    _catalog(repo, "Mac", strings)
    proposals = [{**DRY, "key": str(i), "text": "Trocknen"} for i in range(9998)]
    write_copy_changes(repo, proposals, by="translator", mode="propose")
    assert len((repo / REGISTER).read_bytes().splitlines()) == 10000
    read_events = copy_register._read_events
    visits = 0

    class History(list):
        def __iter__(self):
            nonlocal visits
            for event in super().__iter__():
                visits += 1
                if visits > 10000:
                    pytest.fail("The batch keeps scanning the register")
                yield event

    monkeypatch.setattr(copy_register, "_read_events", lambda data: History(read_events(data)))
    batch = [dry, phone, tablet, image] + [dict(APPROVE, key=str(i)) for i in range(8996)]
    assert _file(repo, batch) == 0
    assert visits == 10000
    events = _events(repo)
    assert len(events) == 19000
    fields = {"id", "at", "by", "action", "catalog", "key", "language", "form", "text", "was", "basis"}
    for event, verdict in zip(events[10000:], batch):
        assert set(event) == (fields | {"reason"} if verdict["action"] == "return" else fields)
        assert event["by"] == "reader.auto"
        for field, value in verdict.items():
            if field != "english":
                assert event[field] == value

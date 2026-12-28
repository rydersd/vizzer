"""Propose, approve and send back app strings.

Story: product-spec/stories/interface-copy-review-table.md
"""
from __future__ import annotations

from contextlib import contextmanager
import http.client
import json
from pathlib import Path
import threading

import pytest

from test_copy_catalogs import _catalog, _configure, _entry, _read, _unit

REVIEWERS = '''
[[copy_reviewer]]
name = "Ryder"
languages = ["en", "de"]
[[copy_reviewer]]
name = "Mika"
languages = ["ja"]
'''


def _project(tmp_path: Path, make_repo, strings: dict, pad: dict | None = None) -> Path:
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + REVIEWERS)
    _catalog(repo, "Mac", strings)
    _catalog(repo, "Pad", pad or {})
    return repo


def _entry_of(repo: Path, key: str = "Dry", catalog: str = "mac") -> dict:
    return next(e for e in _read(repo)["entries"] if (e["catalog"], e["key"]) == (catalog, key))


def _review(repo: Path, language: str, form: str = "", **where) -> dict:
    return _entry_of(repo, **where)["review"][language][form]


def _propose(repo: Path, language: str, text, *, key="Dry", catalog="mac", form="", by="agent-1"):
    from vizzer.copy_register import propose_copy
    return propose_copy(repo, [{"catalog": catalog, "key": key, "language": language,
                                "form": form, "text": text}], by=by)


def _decide(repo: Path, action: str, language: str, *, key="Dry", catalog="mac", form="", by="Ryder", **extra):
    from vizzer.copy_register import decide_copy
    entry = _entry_of(repo, key, catalog)
    return decide_copy(repo, [{"action": action, "catalog": catalog, "key": key, "language": language,
                               "form": form, "version": entry["version"], **extra}], by=by)


def test_a_text_goes_from_unreviewed_to_proposed_to_approved(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry", de=_unit("Trocken"))})
    assert _review(repo, "de")["state"] == "unreviewed"
    assert _review(repo, "ja")["state"] == "missing"

    _propose(repo, "de", "Trocknen")
    review = _review(repo, "de")
    assert (review["state"], review["text"], review["inApp"], review["by"]) == (
        "proposed", "Trocknen", "Trocken", "agent-1")

    _decide(repo, "approve", "de")
    review = _review(repo, "de")
    assert (review["state"], review["by"], review["waiting"]) == ("approved", "Ryder", True)
    assert _entry_of(repo)["languages"]["de"]["text"] == "Trocken"  # the app's text is untouched

    _catalog(repo, "Mac", {"Dry": _entry("Button.", "Dry", de=_unit("Trocknen"))})
    review = _review(repo, "de")
    assert (review["state"], review["waiting"]) == ("approved", False)


def test_the_app_text_can_be_approved_without_a_proposal(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry")})
    _decide(repo, "approve", "en")
    assert (_review(repo, "en")["state"], _review(repo, "en")["waiting"]) == ("approved", False)


def test_sending_back_needs_a_reason_that_stays_with_the_text(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry")})
    _propose(repo, "de", "Trocken")
    with pytest.raises(ValueError, match="reason"):
        _decide(repo, "return", "de")
    _decide(repo, "return", "de", reason="It is a verb here.")
    assert (_review(repo, "de")["state"], _review(repo, "de")["reason"]) == ("sent back", "It is a verb here.")
    _propose(repo, "de", "Trocknen")
    assert _review(repo, "de")["state"] == "proposed"


@pytest.mark.parametrize("english, german, why", [
    ("Dry now", "Trocknen", "English"), ("Dry", "Trocken", "translation")])
def test_a_change_to_either_text_reopens_an_approval(tmp_path, make_repo, english, german, why):
    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry", de=_unit("Trocknen"))})
    _decide(repo, "approve", "de")
    _catalog(repo, "Mac", {"Dry": _entry("Button.", english, de=_unit(german))})
    review = _review(repo, "de")
    assert review["state"] == "unreviewed"
    assert why in review["reopened"]


def test_a_text_that_reached_the_app_is_not_a_proposal_when_the_english_changes(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry", de=_unit("Trocken"))})
    _propose(repo, "de", "Trocknen")
    _decide(repo, "approve", "de")
    _catalog(repo, "Mac", {"Dry": _entry("Button.", "Dry now", de=_unit("Trocknen"))})
    review = _review(repo, "de")
    assert (review["state"], review["text"]) == ("unreviewed", "Trocknen")
    assert "English" in review["reopened"]


@pytest.mark.parametrize("english, text, fine", [
    ("Save %@ to %@", "%2$@: %1$@ sichern", True),
    ("Save %@", "Sichern", False),
    ("Save %@", "%lld sichern", False),
    ("%1$@ has %2$lld", "%2$lld in %1$@", True),
    ("%1$@ has %2$lld", "%1$lld in %2$@", False),
    ("%@ has %lld", "%lld in %@", False),
    ("Zoom %lld%%", "Zoom %lld %%", True),
    ("Zoom %lld%%", "Zoom %lld % der Breite", False),
    ("Half", "50 % der Breite", True),
    ("Half", "%@ halb", False),
    ("%.1f px", "%.2f px", True),
])
def test_a_proposal_keeps_the_placeholders(tmp_path, make_repo, english, text, fine):
    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", english)})
    if fine:
        _propose(repo, "de", text)
        assert _review(repo, "de")["text"] == text
    else:
        with pytest.raises(ValueError, match="%"):
            _propose(repo, "de", text)
        assert _review(repo, "de")["state"] == "missing"


def test_plural_forms_are_proposed_and_approved_one_by_one(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {"Dry": {"comment": "Count.", "localizations": {
        "en": {"variations": {"plural": {"one": _unit("%lld image"), "other": _unit("%lld images")}}}}}})
    _propose(repo, "de", "Ein Bild", form="one")  # a plural form may leave its number out
    _propose(repo, "de", "%lld Bilder", form="other")
    _decide(repo, "approve", "de", form="other")
    assert (_review(repo, "de", "one")["state"], _review(repo, "de", "other")["state"]) == ("proposed", "approved")
    assert set(_entry_of(repo)["review"]["ja"]) == {"other"}  # Japanese has one form
    with pytest.raises(ValueError, match="form"):
        _propose(repo, "de", "%lld Bilder", form="")


def test_a_plain_translation_of_a_plural_text_is_its_other_form(tmp_path, make_repo):
    plural = {"variations": {"plural": {"one": _unit("%lld image"), "other": _unit("%lld images")}}}
    repo = _project(tmp_path, make_repo, {
        "Dry": {"comment": "Count.", "localizations": {"en": plural, "de": _unit("%lld Bilder"), "ja": _unit("%lld枚")}},
        "Wet": {"comment": "Count.", "localizations": {"en": _unit("%lld images"), "de": plural}}})
    review = _entry_of(repo)["review"]
    assert {form: item["inApp"] for form, item in review["de"].items()} == {"one": "", "other": "%lld Bilder"}
    assert {form: item["inApp"] for form, item in review["ja"].items()} == {"other": "%lld枚"}
    # English says it one way for every number: the translation's own forms are the ones to review.
    assert set(_entry_of(repo, "Wet")["review"]["de"]) == {"one", "other"}
    _decide(repo, "approve", "de", form="other")
    assert _review(repo, "de", "other")["state"] == "approved"


def test_a_plain_translation_for_one_device_is_that_devices_other_form(tmp_path, make_repo):
    phone = {"variations": {"device": {
        "iphone": {"variations": {"plural": {"one": _unit("Image"), "other": _unit("Images")}}}, "other": _unit("All")}}}
    plain = {"variations": {"device": {"iphone": _unit("Bilder"), "other": _unit("Alle")}}}
    repo = _project(tmp_path, make_repo, {
        "Dry": {"comment": "Count.", "localizations": {"en": phone, "de": plain}},
        "Wet": {"comment": "Count.", "localizations": {"en": plain, "de": phone}}})
    review = _entry_of(repo)["review"]["de"]
    assert {form: item["inApp"] for form, item in review.items()} == {
        "iphone.one": "", "iphone.other": "Bilder", "other": "Alle"}
    assert set(_entry_of(repo, "Wet")["review"]["de"]) == {"iphone.one", "iphone.other", "other"}


def test_only_a_named_reviewer_of_that_language_can_decide(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry", ja=_unit("乾かす"))})
    with pytest.raises(ValueError, match="Ryder.*ja"):
        _decide(repo, "approve", "ja", by="Ryder")
    with pytest.raises(ValueError, match="agent-1"):
        _decide(repo, "approve", "en", by="agent-1")
    _decide(repo, "approve", "ja", by="Mika")
    assert _review(repo, "ja")["by"] == "Mika"


def test_a_stale_page_never_overwrites_a_newer_change(tmp_path, make_repo):
    from vizzer.copy_register import StaleCopyError, decide_copy

    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry", de=_unit("Trocken"))})
    old = _entry_of(repo)["version"]
    _propose(repo, "de", "Trocknen")
    with pytest.raises(StaleCopyError, match="Dry"):
        decide_copy(repo, [{"action": "approve", "catalog": "mac", "key": "Dry", "language": "de",
                            "form": "", "version": old}], by="Ryder")
    assert _review(repo, "de")["state"] == "proposed"


def test_agents_propose_from_the_command_line_and_cannot_approve(tmp_path, make_repo, capsys):
    from vizzer.cli import main

    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry")})
    changes = tmp_path / "changes.json"
    changes.write_text(json.dumps([{"catalog": "mac", "key": "Dry", "language": "de", "text": "Trocknen"}]))
    assert main(["copy", "propose", str(changes), "--by", "agent-1", "--root", str(repo)]) == 0
    assert _review(repo, "de")["state"] == "proposed"
    with pytest.raises(SystemExit):
        main(["copy", "approve", str(changes), "--by", "agent-1", "--root", str(repo)])


@contextmanager
def _served(repo: Path):
    from vizzer.cli import _make_serve_server, main
    from vizzer.model import Graph

    assert main(["refresh", "--root", str(repo)]) == 0
    server = _make_serve_server(repo, Graph(), repo / "vizzer" / "views", 0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server.server_address[1]
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def _call(port: int, method: str, body=None, token="", origin=None):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    headers = {"Host": f"127.0.0.1:{port}"}
    if body is not None:
        headers.update({"Content-Type": "application/json", "X-Vizzer-CSRF": token,
                        "Origin": origin or f"http://127.0.0.1:{port}"})
    connection.request(method, "/api/interface-copy", json.dumps(body) if body is not None else None, headers)
    response = connection.getresponse()
    payload = json.loads(response.read().decode("utf-8"))
    connection.close()
    return response.status, payload


def test_the_served_page_saves_and_refuses_strangers_and_stale_pages(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry")}, {"Dry": _entry("Menu.", "Dry")})
    with _served(repo) as port:
        status, page = _call(port, "GET")
        assert status == 200 and page["available"] is True
        entry = page["entries"][0]
        assert page["reviewers"] == [{"name": "Ryder", "languages": ["en", "de"]},
                                     {"name": "Mika", "languages": ["ja"]}]
        change = {"action": "propose", "catalog": "mac", "key": "Dry", "language": "de", "form": "",
                  "text": "Trocknen", "version": entry["version"]}
        both = [change, {**change, "catalog": "pad",
                         "version": page["entries"][1]["version"]}]
        body = {"by": "Ryder", "changes": both}

        assert _call(port, "POST", body, token="wrong")[0] == 403
        assert _call(port, "POST", body, token=page["csrfToken"], origin="http://evil.example")[0] == 403
        status, saved = _call(port, "POST", body, token=page["csrfToken"])
        assert status == 200
        assert {e["review"]["de"][""]["text"] for e in saved["entries"]} == {"Trocknen"}

        status, stale = _call(port, "POST", body, token=page["csrfToken"])
        assert status == 409
        assert {e["key"] for e in stale["entries"]} == {"Dry"}  # the newer rows, to look at again
        bad = {"by": "Ryder", "changes": [{**change, "version": saved["entries"][0]["version"], "text": "%@"}]}
        assert _call(port, "POST", bad, token=page["csrfToken"])[0] == 400


def test_saving_a_wording_does_not_read_every_story(tmp_path, make_repo, monkeypatch):
    import vizzer.copy_register as register

    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry")})
    monkeypatch.setattr(register, "_story_sources", lambda *_: pytest.fail("read the stories"))
    change = {"action": "propose", "catalog": "mac", "key": "Dry", "language": "de", "form": "",
              "text": "Trocknen", "version": _entry_of(repo)["version"]}
    saved = register.write_copy_changes(repo, [change], by="Ryder")["entries"][0]
    register.write_copy_changes(
        repo, [{"action": "approve", "catalog": "mac", "key": "Dry", "language": "de", "form": "",
                "version": saved["version"]}], by="Ryder")
    assert _review(repo, "de")["state"] == "approved"


def test_the_page_never_writes_to_the_catalogs(tmp_path, make_repo):
    repo = _project(tmp_path, make_repo, {"Dry": _entry("Button.", "Dry")})
    before = (repo / "Mac" / "Localizable.xcstrings").read_bytes()
    _propose(repo, "de", "Trocknen")
    _decide(repo, "approve", "de")
    assert (repo / "Mac" / "Localizable.xcstrings").read_bytes() == before

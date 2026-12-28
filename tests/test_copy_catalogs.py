"""Several String Catalogs, notes, languages and git refs.

Story: product-spec/stories/interface-copy-many-catalogs.md
"""
from __future__ import annotations

import json
from pathlib import Path
import subprocess

import pytest

from test_stage_map import _story

CONFIG = '''
[interface_copy]
adapter = "xcstrings"
languages = ["de", "ja"]
{extra}
[[copy_catalog]]
id = "mac"
title = "Mac"
path = "Mac/Localizable.xcstrings"
[[copy_catalog]]
id = "pad"
title = "iPad"
path = "Pad/Localizable.xcstrings"
'''


def _configure(repo: Path, extra: str = "") -> None:
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + CONFIG.format(extra=extra))


def _unit(value: str, state: str = "translated") -> dict:
    return {"stringUnit": {"state": state, "value": value}}


def _entry(comment: str, text: str, **languages) -> dict:
    return {"comment": comment, "extractionState": "manual",
            "localizations": {"en": _unit(text), **languages}}


def _catalog(repo: Path, name: str, strings: dict) -> Path:
    path = repo / name / "Localizable.xcstrings"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps({"sourceLanguage": "en", "strings": strings, "version": "1.0"}),
                    encoding="utf-8")
    return path


def _git(repo: Path, *argv: str) -> str:
    return subprocess.run(
        ["git", "-C", str(repo), "-c", "user.name=T", "-c", "user.email=t@example.com", *argv],
        check=True, capture_output=True, text=True).stdout.strip()


def _read(repo: Path) -> dict:
    from vizzer.copy_inventory import read_interface_copy
    return read_interface_copy(repo)


def test_same_key_in_two_catalogs_is_two_entries(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _catalog(repo, "Mac", {"Back": _entry("Library window: button.", "Back")})
    _catalog(repo, "Pad", {"Back": _entry("Color panel: button.", "Back"),
                           "Dry": _entry("kind:label", "Dry")})

    inventory = _read(repo)

    assert [(e["catalog"], e["key"], e["alsoIn"]) for e in inventory["entries"]] == [
        ("mac", "Back", ["pad"]), ("pad", "Back", ["mac"]), ("pad", "Dry", [])]
    assert inventory["catalogs"] == [
        {"id": "mac", "title": "Mac", "path": "Mac/Localizable.xcstrings"},
        {"id": "pad", "title": "iPad", "path": "Pad/Localizable.xcstrings"}]


def test_a_free_text_comment_is_a_note_and_metadata_stays_strict(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _catalog(repo, "Mac", {
        "Pick": _entry("Color picker, picker: button; kind: not metadata.", "Pick"),
        "Undo": _entry("kind:warning; category:wet; rule:clears; undo", "Undo"),
    })
    _catalog(repo, "Pad", {})

    pick, undo = _read(repo)["entries"]
    assert pick["note"] == "Color picker, picker: button; kind: not metadata."
    assert (pick["kind"], pick["category"], pick["owner"]) == ("label", "uncategorized", None)
    assert (undo["kind"], undo["rule"], undo["note"]) == ("warning", "clears; undo", "")

    _catalog(repo, "Mac", {"Bad": _entry("kind:label; colour:red", "Bad")})
    with pytest.raises(ValueError, match="Bad.*colour"):
        _read(repo)


def test_every_language_shows_its_text_and_the_missing_ones_are_named(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _catalog(repo, "Mac", {
        "Free": _entry("Pie.", "Free", de=_unit("Frei", "needs_review"), fr=_unit("Libre")),
        "RAW": {**_entry("Name.", "RAW"), "shouldTranslate": False},
        "Empty": _entry("Blank German.", "Empty", de=_unit(" ", "new"), ja=_unit("空")),
    })
    _catalog(repo, "Pad", {})

    inventory = _read(repo)
    entries = {e["key"]: e for e in inventory["entries"]}

    assert inventory["sourceLanguage"] == "en"
    assert inventory["languages"] == ["de", "fr", "ja"]
    assert entries["Free"]["languages"]["en"] == {"text": "Free", "state": "translated"}
    assert entries["Free"]["languages"]["de"] == {"text": "Frei", "state": "needs_review"}
    assert entries["Free"]["missing"] == ["ja"]
    assert entries["RAW"]["missing"] == []
    assert entries["Empty"]["missing"] == ["de", "fr"]
    assert "approved" not in json.dumps(inventory).lower()


def test_plural_forms_are_listed_in_every_language(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _catalog(repo, "Mac", {"%lld images": {
        "comment": "Count.", "localizations": {
            "en": {"variations": {"plural": {"other": _unit("%lld images"), "one": _unit("%lld image")}}},
            "de": {"variations": {"plural": {"other": _unit("%lld Bilder"), "one": _unit("%lld Bild")}}},
        }}})
    _catalog(repo, "Pad", {})

    entry = _read(repo)["entries"][0]
    assert entry["text"] == "%lld images"
    assert entry["variants"] == ["one", "other"]
    assert entry["languages"]["en"]["forms"] == {
        "one": {"text": "%lld image", "state": "translated"},
        "other": {"text": "%lld images", "state": "translated"}}
    assert entry["languages"]["de"]["forms"]["one"]["text"] == "%lld Bild"


def test_catalogs_are_read_from_a_git_ref_with_its_commit(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo, 'ref = "refs/heads/shipped"')
    _git(repo, "init", "-q")
    _catalog(repo, "Mac", {"Dry": _entry("Button.", "Dry now")})
    _catalog(repo, "Pad", {})
    _git(repo, "add", "Mac", "Pad")
    _git(repo, "commit", "-qm", "catalogs")
    _git(repo, "branch", "-f", "shipped")
    commit = _git(repo, "rev-parse", "shipped")
    _catalog(repo, "Mac", {"Dry": _entry("Button.", "Unfinished work")})
    (repo / "Pad" / "Localizable.xcstrings").unlink()

    inventory = _read(repo)

    assert [e["text"] for e in inventory["entries"]] == ["Dry now"]
    assert inventory["ref"]["name"] == "refs/heads/shipped"
    assert inventory["ref"]["commit"] == commit
    assert inventory["ref"]["date"]


@pytest.mark.parametrize("extra, message", [
    ('ref = "--output=stolen"', "ref"),
    ('ref = "main:secrets"', "ref"),
    ('catalog_path = "Mac/Localizable.xcstrings"', "catalog_path"),
])
def test_unsafe_or_conflicting_settings_are_refused(tmp_path, make_repo, extra, message):
    from vizzer.config import Config, ConfigError

    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo, extra)
    with pytest.raises(ConfigError, match=message):
        Config.load(repo)


def test_a_missing_ref_says_so_on_the_page(tmp_path, make_repo):
    from vizzer.config import Config
    from vizzer.model import Graph
    from vizzer.render import render_all

    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo, 'ref = "refs/heads/nowhere"')
    page = render_all(Graph(), Config.load(repo), repo, only={"copy"})["copy.html"]
    assert "refs/heads/nowhere" in page
    assert '"available":false' in page


def test_confirming_a_story_covers_its_copy_in_every_catalog(tmp_path, make_repo):
    from vizzer.copy_inventory import confirm_interface_copy

    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _story(repo, "wet-media-undo", "> Status: specced · Release: R2")
    comment = "story:wet-media-undo; kind:warning"
    _catalog(repo, "Mac", {"Dry": _entry(comment, "Dry")})
    _catalog(repo, "Pad", {"Dry": _entry(comment, "Dry")})
    confirm_interface_copy(repo, "story:wet-media-undo")
    assert _read(repo)["stories"]["story:wet-media-undo"]["copyChanged"] is False

    _catalog(repo, "Pad", {"Dry": _entry(comment, "Dry the paint")})
    assert _read(repo)["stories"]["story:wet-media-undo"]["copyChanged"] is True


def test_the_hub_notices_a_changed_catalog_and_a_moved_ref(tmp_path, make_repo):
    from vizzer.config import Config
    from vizzer.hub_watch import _configured_files

    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    mac = _catalog(repo, "Mac", {})
    _catalog(repo, "Pad", {})
    assert mac in _configured_files(repo, Config.load(repo))


def test_the_hub_notices_when_the_ref_moves(tmp_path, make_repo):
    from vizzer.hub_watch import source_signature

    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo, 'ref = "refs/heads/shipped"')
    _git(repo, "init", "-q")
    _catalog(repo, "Mac", {})
    _catalog(repo, "Pad", {})
    _git(repo, "add", "Mac", "Pad")
    _git(repo, "commit", "-qm", "one")
    _git(repo, "branch", "-f", "shipped")
    before = source_signature(repo)
    tree = _git(repo, "rev-parse", "HEAD^{tree}")
    moved = _git(repo, "commit-tree", tree, "-p", "HEAD", "-m", "two")
    _git(repo, "update-ref", "refs/heads/shipped", moved)
    assert source_signature(repo) != before


def test_the_map_links_to_the_page_only_when_copy_is_configured(tmp_path, make_repo):
    from vizzer.config import Config
    from vizzer.model import Graph
    from vizzer.render import render_all

    repo = make_repo(tmp_path, "mixed_proj")

    def page():
        return render_all(Graph(), Config.load(repo), repo, only={"constellation"})["constellation.html"]

    assert 'href="copy.html"' not in page()
    _configure(repo)
    _catalog(repo, "Mac", {})
    _catalog(repo, "Pad", {})
    assert 'href="copy.html">User interface text</a>' in page()


def test_the_page_receives_the_ref_and_its_commit(tmp_path, make_repo):
    from vizzer.config import Config
    from vizzer.model import Graph
    from vizzer.render import render_all

    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo, 'ref = "refs/heads/shipped"')
    _git(repo, "init", "-q")
    _catalog(repo, "Mac", {})
    _catalog(repo, "Pad", {})
    _git(repo, "add", "Mac", "Pad")
    _git(repo, "commit", "-qm", "catalogs")
    _git(repo, "branch", "-f", "shipped")
    page = render_all(Graph(), Config.load(repo), repo, only={"copy"})["copy.html"]
    assert '"gitRef":{"name":"refs/heads/shipped","commit":"' + _git(repo, "rev-parse", "shipped") in page


def test_reordering_the_catalogs_is_not_a_copy_change(tmp_path, make_repo):
    from vizzer.copy_inventory import confirm_interface_copy

    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _story(repo, "wet-media-undo", "> Status: specced · Release: R2")
    for name in ("Mac", "Pad"):
        _catalog(repo, name, {"Dry": _entry("story:wet-media-undo", f"Dry {name}")})
    confirm_interface_copy(repo, "story:wet-media-undo")

    config = repo / "vizzer" / "vizzer.toml"
    head, mac, pad = config.read_text().split("[[copy_catalog]]")
    config.write_text("[[copy_catalog]]".join([head, pad.rstrip() + "\n", mac]))
    assert [c["id"] for c in _read(repo)["catalogs"]] == ["pad", "mac"]
    assert _read(repo)["stories"]["story:wet-media-undo"]["copyChanged"] is False


def test_catalogs_with_different_source_languages_are_refused(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _catalog(repo, "Mac", {})
    pad = _catalog(repo, "Pad", {})
    pad.write_text(pad.read_text().replace('"en"', '"de"'))
    with pytest.raises(ValueError, match="iPad.*'de'.*'en'"):
        _read(repo)

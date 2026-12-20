"""Interface copy inventory acceptance from product-spec/stories/interface-copy-inventory.md.

The configured Xcode String Catalog adapter must expose annotated copy, retain
unowned copy without inventing an owner, and compare each owner's Story and
copy against its tracked confirmation ledger.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

from test_stage_map import STORIES, _story


COPY_CONFIG = '''
[interface_copy]
adapter = "xcstrings"
catalog_path = "Resources/Localizable.xcstrings"
confirmation_ledger_path = "vizzer/interface-copy-confirmations.json"
'''


def _configure_copy_inventory(repo: Path) -> None:
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + COPY_CONFIG)


def _write_catalog(repo: Path, strings: dict) -> Path:
    catalog = repo / "Resources" / "Localizable.xcstrings"
    catalog.parent.mkdir()
    catalog.write_text(json.dumps({
        "sourceLanguage": "en",
        "strings": strings,
    }, indent=2) + "\n")
    return catalog


def _owned_entry(text: str = "Drying wet media clears Undo history.") -> dict:
    return {
        "comment": (
            "story:wet-media-undo; kind:warning; category:wet-media; "
            "rule:drying clears undo history"
        ),
        "extractionState": "manual",
        "localizations": {
            "en": {"stringUnit": {"state": "translated", "value": text}},
        },
    }


def _sha256(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def _write_confirmation(repo: Path, story: Path, entry: dict) -> None:
    """Write the tracked baseline defined by the proposed story contract."""
    confirmation = {
        "key": "wet-media.drying-undo",
        "text": entry["localizations"]["en"]["stringUnit"]["value"],
        "kind": "warning",
        "category": "wet-media",
        "owner": "story:wet-media-undo",
        "rule": "drying clears undo history",
    }
    ledger = repo / "vizzer" / "interface-copy-confirmations.json"
    ledger.write_text(json.dumps({
        "schema": 1,
        "confirmations": {
            "story:wet-media-undo": {
                "story_sha256": _sha256(story.read_bytes()),
                "copy_sha256": _sha256(json.dumps(
                    [confirmation], sort_keys=True, separators=(",", ":")
                ).encode()),
            },
        },
    }, indent=2) + "\n")


def test_xcstrings_adapter_reads_entries(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure_copy_inventory(repo)
    _write_catalog(repo, {"wet-media.drying-undo": _owned_entry()})

    from vizzer.copy_inventory import read_interface_copy

    inventory = read_interface_copy(repo)

    assert inventory["available"] is True
    assert inventory["entries"] == [{
        "key": "wet-media.drying-undo",
        "text": "Drying wet media clears Undo history.",
        "kind": "warning",
        "category": "wet-media",
        "owner": "story:wet-media-undo",
        "rule": "drying clears undo history",
        "storyChanged": False,
    }]


def test_unowned_entries_are_listed_not_guessed(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure_copy_inventory(repo)
    _write_catalog(repo, {
        "document.save-failed": {
            "comment": "kind:error; category:document; rule:save needs a destination",
            "extractionState": "manual",
            "localizations": {
                "en": {"stringUnit": {
                    "state": "translated", "value": "Choose a destination before saving.",
                }},
            },
        },
    })

    from vizzer.copy_inventory import read_interface_copy

    inventory = read_interface_copy(repo)

    assert inventory["entries"] == [{
        "key": "document.save-failed",
        "text": "Choose a destination before saving.",
        "kind": "error",
        "category": "document",
        "owner": None,
        "rule": "save needs a destination",
        "storyChanged": False,
    }]
    assert inventory["stories"] == {}


def test_story_change_flags_owned_copy(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure_copy_inventory(repo)
    story = repo / STORIES / "wet-media-undo.md"
    _story(repo, "wet-media-undo", "> Status: specced · Release: R2")
    entry = _owned_entry()
    catalog = _write_catalog(repo, {"wet-media.drying-undo": entry})
    _write_confirmation(repo, story, entry)

    from vizzer.copy_inventory import read_interface_copy

    confirmed = read_interface_copy(repo)
    assert confirmed["entries"][0]["storyChanged"] is False
    assert confirmed["stories"]["story:wet-media-undo"]["copyChanged"] is False

    original_story = story.read_text()
    story.write_text(original_story + "\nClarify the undo boundary.\n")
    story_changed = read_interface_copy(repo)
    assert story_changed["entries"][0]["storyChanged"] is True
    assert story_changed["stories"]["story:wet-media-undo"]["copyChanged"] is False

    story.write_text(original_story)
    catalog_data = json.loads(catalog.read_text())
    catalog_data["strings"]["wet-media.drying-undo"]["localizations"]["en"][
        "stringUnit"
    ]["value"] = "Drying wet media clears every Undo step."
    catalog.write_text(json.dumps(catalog_data, indent=2) + "\n")
    copy_changed = read_interface_copy(repo)
    assert copy_changed["entries"][0]["storyChanged"] is False
    assert copy_changed["stories"]["story:wet-media-undo"]["copyChanged"] is True


def test_no_adapter_is_unavailable(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")

    from vizzer.copy_inventory import read_interface_copy

    assert read_interface_copy(repo) == {"available": False, "entries": [], "stories": {}}


def test_confirming_a_story_clears_both_flags(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure_copy_inventory(repo)
    story = repo / STORIES / "wet-media-undo.md"
    _story(repo, "wet-media-undo", "> Status: specced · Release: R2")
    entry = _owned_entry()
    _write_catalog(repo, {"wet-media.drying-undo": entry})
    _write_confirmation(repo, story, entry)
    story.write_text(story.read_text() + "\nClarify the undo boundary.\n")

    from vizzer.copy_inventory import confirm_interface_copy, read_interface_copy

    assert read_interface_copy(repo)["entries"][0]["storyChanged"] is True
    confirm_interface_copy(repo, "story:wet-media-undo")
    after = read_interface_copy(repo)
    assert after["entries"][0]["storyChanged"] is False
    assert after["stories"]["story:wet-media-undo"]["copyChanged"] is False

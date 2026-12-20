"""Review regressions for the interface-copy inventory boundary."""
from __future__ import annotations

import json
from pathlib import Path
import threading

import pytest

from test_stage_map import STORIES, _story


COPY_CONFIG = '''
[interface_copy]
adapter = "xcstrings"
catalog_path = "Resources/Localizable.xcstrings"
confirmation_ledger_path = "vizzer/interface-copy-confirmations.json"
'''


def _configure(repo: Path) -> None:
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + COPY_CONFIG)


def _catalog(repo: Path, strings: dict) -> Path:
    path = repo / "Resources" / "Localizable.xcstrings"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps({"sourceLanguage": "en", "strings": strings}) + "\n")
    return path


def _entry(comment: str, text: str = "Inside the project.") -> dict:
    return {
        "comment": comment,
        "localizations": {"en": {"stringUnit": {"value": text}}},
    }


def test_copy_inventory_does_not_build_unrelated_adapters(tmp_path, make_repo, monkeypatch):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _catalog(repo, {"document.save": _entry("kind:label")})

    import vizzer.cli as cli
    from vizzer.copy_inventory import read_interface_copy

    def unrelated_adapter_failure(*_args):
        raise RuntimeError("broken unrelated TODO adapter")

    monkeypatch.setattr(cli, "_build", unrelated_adapter_failure)
    assert read_interface_copy(repo)["entries"][0]["text"] == "Inside the project."


def test_catalog_read_cannot_follow_a_leaf_symlink_swapped_after_validation(
    tmp_path, make_repo, monkeypatch,
):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    catalog = _catalog(repo, {"inside": _entry("kind:label")})
    outside = tmp_path / "outside.xcstrings"
    outside.write_text(json.dumps({
        "sourceLanguage": "en",
        "strings": {"outside": _entry("kind:label", "Outside the project.")},
    }))

    original_is_symlink = Path.is_symlink
    switched = False

    def swap_after_check(path: Path) -> bool:
        nonlocal switched
        if path == catalog:
            if not switched:
                switched = True
                catalog.unlink()
                catalog.symlink_to(outside)
            return False
        return original_is_symlink(path)

    monkeypatch.setattr(Path, "is_symlink", swap_after_check)
    from vizzer.copy_inventory import read_interface_copy

    inventory = read_interface_copy(repo)
    assert [entry["key"] for entry in inventory["entries"]] == ["inside"]


def test_confirmation_write_cannot_follow_a_parent_symlink_swapped_after_validation(
    tmp_path, make_repo, monkeypatch,
):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _story(repo, "wet-media-undo", "> Status: specced · Release: R2")
    _catalog(repo, {"wet.undo": _entry("story:wet-media-undo; kind:warning")})
    external = tmp_path / "external-ledger"
    external.mkdir()

    import vizzer.copy_inventory as inventory

    original_read = inventory._read_ledger
    switched = False

    def swap_parent(path, *args, **kwargs):
        nonlocal switched
        if not switched:
            switched = True
            internal = repo / "vizzer"
            retired = repo / "retired-vizzer"
            internal.rename(retired)
            internal.symlink_to(external, target_is_directory=True)
        return original_read(path, *args, **kwargs)

    monkeypatch.setattr(inventory, "_read_ledger", swap_parent)
    inventory.confirm_interface_copy(repo, "story:wet-media-undo")
    assert not (external / "interface-copy-confirmations.json").exists()


def test_confirmation_serializes_two_story_updates(tmp_path, make_repo, monkeypatch):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _story(repo, "wet-media-undo", "> Status: specced · Release: R2")
    _story(repo, "document-save", "> Status: specced · Release: R2")
    _catalog(repo, {
        "wet.undo": _entry("story:wet-media-undo; kind:warning"),
        "document.save": _entry("story:document-save; kind:label"),
    })

    import vizzer.copy_inventory as inventory

    original_read = inventory._read_ledger
    before_read = threading.Barrier(2, timeout=0.2)
    after_read = threading.Barrier(2, timeout=0.2)

    def synchronize_old_read(path, *args, **kwargs):
        try:
            before_read.wait()
        except threading.BrokenBarrierError:
            pass
        result = original_read(path, *args, **kwargs)
        try:
            after_read.wait()
        except threading.BrokenBarrierError:
            pass
        return result

    monkeypatch.setattr(inventory, "_read_ledger", synchronize_old_read)
    failures = []

    def confirm(story_id: str) -> None:
        try:
            inventory.confirm_interface_copy(repo, story_id)
        except BaseException as exc:  # keep thread failures in the assertion
            failures.append(exc)

    first = threading.Thread(target=confirm, args=("story:wet-media-undo",))
    second = threading.Thread(target=confirm, args=("story:document-save",))
    first.start()
    second.start()
    first.join()
    second.join()

    assert failures == []
    ledger = json.loads((repo / "vizzer" / "interface-copy-confirmations.json").read_text())
    assert set(ledger["confirmations"]) == {"story:wet-media-undo", "story:document-save"}


def test_duplicate_and_unknown_catalog_fields_name_the_offending_key(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _catalog(repo, {
        "duplicate": _entry("story:first; story:second"),
        "unknown": _entry("kind:label; audience:everyone"),
    })

    from vizzer.copy_inventory import CopyInventoryError, read_interface_copy

    with pytest.raises(CopyInventoryError, match="duplicate"):
        read_interface_copy(repo)
    _catalog(repo, {"unknown": _entry("kind:label; audience:everyone")})
    with pytest.raises(CopyInventoryError, match="audience"):
        read_interface_copy(repo)


def test_rule_metadata_keeps_semicolons_after_rule_marker(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _catalog(repo, {
        "wet.undo": _entry(
            "story:wet-media-undo; rule:drying clears undo; undo history resets"
        ),
    })

    from vizzer.copy_inventory import read_interface_copy

    assert read_interface_copy(repo)["entries"][0]["rule"] == (
        "drying clears undo; undo history resets"
    )


def test_variations_use_deterministic_source_forms_and_record_variants(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _catalog(repo, {
        "items.count": {
            "comment": "kind:label",
            "localizations": {"en": {"variations": {"plural": {
                "one": {"stringUnit": {"value": "%d item"}},
                "other": {"stringUnit": {"value": "%d items"}},
            }}}},
        },
        "device.help": {
            "comment": "kind:label",
            "localizations": {"en": {"variations": {"device": {
                "ipad": {"stringUnit": {"value": "Use Apple Pencil."}},
                "iphone": {"stringUnit": {"value": "Use your finger."}},
            }}}},
        },
    })

    from vizzer.copy_inventory import read_interface_copy

    entries = {entry["key"]: entry for entry in read_interface_copy(repo)["entries"]}
    assert entries["items.count"]["text"] == "%d items"
    assert entries["items.count"]["variants"] == ["one", "other"]
    assert entries["device.help"]["text"] == "Use Apple Pencil."
    assert entries["device.help"]["variants"] == ["ipad", "iphone"]


def test_missing_source_language_text_is_a_catalog_error_naming_the_key(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _catalog(repo, {
        "missing-text": {"comment": "kind:label", "localizations": {"en": {}}},
    })

    from vizzer.copy_inventory import CopyInventoryError, read_interface_copy

    with pytest.raises(CopyInventoryError, match="missing-text"):
        read_interface_copy(repo)


def test_confirmation_refuses_story_swapped_for_symlink_after_lookup(tmp_path, make_repo, monkeypatch):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    _story(repo, "wet-media-undo", "> Status: specced · Release: R2")
    story = repo / STORIES / "wet-media-undo.md"
    _catalog(repo, {"wet.undo": _entry("story:wet-media-undo; kind:warning")})
    outside = tmp_path / "outside.md"
    outside.write_text("external content")

    import vizzer.copy_inventory as inventory

    original_sources = inventory._story_sources

    def swap_after_lookup(*args, **kwargs):
        sources = original_sources(*args, **kwargs)
        story.unlink()
        story.symlink_to(outside)
        return sources

    monkeypatch.setattr(inventory, "_story_sources", swap_after_lookup)
    with pytest.raises(inventory.CopyInventoryError):
        inventory.confirm_interface_copy(repo, "story:wet-media-undo")

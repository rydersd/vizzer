"""Carry approved app strings into a checkout's catalogs.

Story: product-spec/stories/interface-copy-apply.md
"""
from __future__ import annotations

import difflib
import json
import os
from pathlib import Path
import subprocess

import pytest

from test_copy_catalogs import _configure, _git, _read, _unit
from test_copy_review import REVIEWERS

# Both layouts are in real catalogs: Xcode's own, and one line per language written by hand.
CATALOG = '''{
  "sourceLanguage" : "en",
  "strings" : {
    "Dry" : {
      "comment" : "Button \\"Dry\\" on the canvas.",
      "extractionState" : "manual",
      "localizations" : {
        "en" : { "stringUnit" : { "state" : "translated", "value" : "Dry" } },
        "de" : { "stringUnit" : { "state" : "needs_review", "value" : "Trocken" } },
        "fr" : { "stringUnit" : { "state" : "translated", "value" : "Sécher" } }
      }
    },
    "Add" : {
      "comment" : "Button.",
      "extractionState" : "manual",
      "localizations" : {
        "en" : {
          "stringUnit" : {
            "state" : "translated",
            "value" : "Add"
          }
        }
      }
    },
    "%lld images" : {
      "comment" : "Count.",
      "localizations" : {
        "en" : {
          "variations" : {
            "plural" : {
              "one" : {
                "stringUnit" : {
                  "state" : "translated",
                  "value" : "%lld image"
                }
              },
              "other" : {
                "stringUnit" : {
                  "state" : "translated",
                  "value" : "%lld images"
                }
              }
            }
          }
        }
      }
    },
    "Wet" : {
      "localizations" : { "en" : { "stringUnit" : { "state" : "translated", "value" : "Wet" } } }
    }
  },
  "version" : "1.0"
}
'''
PATH = Path("Mac") / "Localizable.xcstrings"


def _project(tmp_path: Path, make_repo) -> tuple[Path, Path]:
    """The project Vizzer reads, and a separate checkout of the same app."""
    repo = make_repo(tmp_path, "mixed_proj")
    _configure(repo)
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + REVIEWERS)
    for name in ("Mac", "Pad"):
        (repo / name).mkdir(exist_ok=True)
        (repo / name / "Localizable.xcstrings").write_text(CATALOG, encoding="utf-8")
    checkout = tmp_path / "checkout"
    for name in ("Mac", "Pad"):
        (checkout / name).mkdir(parents=True)
        (checkout / name / "Localizable.xcstrings").write_text(CATALOG, encoding="utf-8")
    _git(checkout, "init", "-q")
    _git(checkout, "add", ".")
    _git(checkout, "commit", "-qm", "Start")
    return repo, checkout


def _approve(repo: Path, language: str, text: str | None = None, *, key="Dry", form="", by=None, catalog="mac"):
    from vizzer.copy_register import decide_copy, propose_copy

    if text is not None:
        propose_copy(repo, [{"catalog": catalog, "key": key, "language": language, "form": form, "text": text}],
                     by="agent-1")
    entry = next(e for e in _read(repo)["entries"] if (e["catalog"], e["key"]) == (catalog, key))
    decide_copy(repo, [{"action": "approve", "catalog": catalog, "key": key, "language": language, "form": form,
                        "version": entry["version"]}], by=by or ("Mika" if language == "ja" else "Ryder"))


def _apply(repo: Path, checkout: Path, write: bool = True) -> dict:
    from vizzer.copy_apply import apply_copy
    return apply_copy(repo, checkout, write=write)


def _text(checkout: Path) -> str:
    return (checkout / PATH).read_bytes().decode("utf-8")


def _changed(checkout: Path) -> list[str]:
    lines = difflib.unified_diff(CATALOG.splitlines(), _text(checkout).splitlines(), lineterm="", n=0)
    return [line for line in lines if line[0] in "+-" and line[:3] not in ("+++", "---")]


def test_a_changed_text_touches_only_its_own_line_and_marks_it_translated(tmp_path, make_repo):
    repo, checkout = _project(tmp_path, make_repo)
    _approve(repo, "de", 'Mit "Föhn"\ntrocknen')
    result = _apply(repo, checkout)
    assert _changed(checkout) == [
        '-        "de" : { "stringUnit" : { "state" : "needs_review", "value" : "Trocken" } },',
        '+        "de" : { "stringUnit" : { "state" : "translated", "value" : "Mit \\"Föhn\\"\\ntrocknen" } },']
    assert [(c["catalog"], c["key"], c["language"], c["form"], c["before"], c["after"]) for c in result["changes"]] == [
        ("mac", "Dry", "de", "", "Trocken", 'Mit "Föhn"\ntrocknen')]
    assert (checkout / "Pad" / "Localizable.xcstrings").read_text(encoding="utf-8") == CATALOG


def test_a_new_language_follows_the_layout_around_it(tmp_path, make_repo):
    repo, checkout = _project(tmp_path, make_repo)
    _approve(repo, "ja", "乾かす")
    _approve(repo, "de", "Hinzufügen", key="Add")
    _approve(repo, "de", "Nass", key="Wet")
    _apply(repo, checkout)
    assert _changed(checkout) == [
        '-        "fr" : { "stringUnit" : { "state" : "translated", "value" : "Sécher" } }',
        '+        "fr" : { "stringUnit" : { "state" : "translated", "value" : "Sécher" } },',
        '+        "ja" : { "stringUnit" : { "state" : "translated", "value" : "乾かす" } }',
        '+        "de" : {',
        '+          "stringUnit" : {',
        '+            "state" : "translated",',
        '+            "value" : "Hinzufügen"',
        '+          }',
        '+        },',
        '-      "localizations" : { "en" : { "stringUnit" : { "state" : "translated", "value" : "Wet" } } }',
        '+      "localizations" : { "de" : { "stringUnit" : { "state" : "translated", "value" : "Nass" } }, '
        '"en" : { "stringUnit" : { "state" : "translated", "value" : "Wet" } } }']


def test_plural_forms_are_written_together_once_the_main_one_is_approved(tmp_path, make_repo):
    repo, checkout = _project(tmp_path, make_repo)
    _approve(repo, "de", "%lld Bild", key="%lld images", form="one")
    result = _apply(repo, checkout)
    assert result["changes"] == []
    assert [(s["key"], s["language"]) for s in result["skipped"]] == [("%lld images", "de")]
    assert _text(checkout) == CATALOG

    _approve(repo, "de", "%lld Bilder", key="%lld images", form="other")
    _apply(repo, checkout)
    german = json.loads(_text(checkout))["strings"]["%lld images"]["localizations"]["de"]
    assert {name: unit["stringUnit"] for name, unit in german["variations"]["plural"].items()} == {
        "one": {"state": "translated", "value": "%lld Bild"}, "other": {"state": "translated", "value": "%lld Bilder"}}
    assert not [line for line in _changed(checkout) if line.startswith("-")]


PLAIN = '''        },
        "de" : {
          "stringUnit" : {
            "state" : "translated",
            "value" : "%lld Bilder"
          }
        }
      }
    },
    "Wet"'''


@pytest.mark.parametrize("inline", [False, True])
def test_plural_forms_replace_a_plain_translation_and_keep_its_text(tmp_path, make_repo, inline):
    """A catalog holds one text or its forms, never both. The plain text was shown for every number."""
    repo, checkout = _project(tmp_path, make_repo)
    plain = '''        },
        "de" : { "stringUnit" : { "state" : "translated", "value" : "%lld Bilder" } }
      }
    },
    "Wet"''' if inline else PLAIN
    head, tail = CATALOG.split('''        }
      }
    },
    "Wet"''')
    catalog = head + plain + tail
    for folder in (repo, checkout):
        (folder / PATH).write_text(catalog, encoding="utf-8")
    _git(checkout, "commit", "-qam", "Plain German")

    _approve(repo, "de", "%lld Fotos", key="%lld images", form="other")
    assert [c["before"] for c in _apply(repo, checkout)["changes"]] == ["%lld Bilder"]
    assert _text(checkout) == catalog.replace("%lld Bilder", "%lld Fotos")  # still one text

    _git(checkout, "commit", "-qam", "New German")
    _approve(repo, "de", "%lld Foto", key="%lld images", form="one")
    assert [(c["form"], c["before"]) for c in _apply(repo, checkout)["changes"]] == [("one", None)]
    text = _text(checkout)
    assert json.loads(text)["strings"]["%lld images"]["localizations"]["de"] == {"variations": {"plural": {
        "one": _unit("%lld Foto"), "other": _unit("%lld Fotos")}}}
    before, after = text.rsplit('"de" : {', 1)[0], text.split('"Wet"', 1)[1]
    assert catalog.startswith(before) and catalog.endswith(after)
    assert ("\n" in text[len(before):-len(after)].split("}\n")[0]) is not inline  # in the layout it had


def test_a_plain_translation_for_one_device_becomes_that_devices_forms(tmp_path, make_repo):
    repo, checkout = _project(tmp_path, make_repo)
    phone = {"iphone": {"variations": {"plural": {"one": _unit("Image"), "other": _unit("Images")}}}, "other": _unit("All")}
    catalog = json.loads(CATALOG)
    catalog["strings"]["Wet"]["localizations"] = {
        "de": {"variations": {"device": {"iphone": _unit("Bilder"), "other": _unit("Alle")}}},
        "en": {"variations": {"device": phone}}}
    for folder in (repo, checkout):
        (folder / PATH).write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")
    _git(checkout, "commit", "-qam", "Device forms")

    def german():
        return json.loads(_text(checkout))["strings"]["Wet"]["localizations"]["de"]["variations"]["device"]

    _approve(repo, "de", "Fotos", key="Wet", form="iphone.other")
    _apply(repo, checkout)
    assert german() == {"iphone": _unit("Fotos"), "other": _unit("Alle")}
    _git(checkout, "commit", "-qam", "One text")
    _approve(repo, "de", "Foto", key="Wet", form="iphone.one")
    _apply(repo, checkout)
    assert german() == {"iphone": {"variations": {"plural": {"one": _unit("Foto"), "other": _unit("Fotos")}}},
                        "other": _unit("Alle")}


def test_nothing_is_written_until_it_is_told_to(tmp_path, make_repo, capsys):
    from vizzer.cli import main

    repo, checkout = _project(tmp_path, make_repo)
    _approve(repo, "de", "Trocknen")
    command = ["copy", "apply", "--to", str(checkout), "--root", str(repo)]
    assert main(command) == 0
    shown = capsys.readouterr().out
    assert "Trocken" in shown and "Trocknen" in shown and "--write" in shown
    assert _text(checkout) == CATALOG
    assert main([*command, "--write"]) == 0
    assert "Trocknen" in _text(checkout)
    before = (checkout / PATH).stat().st_mtime_ns
    assert main([*command, "--write"]) == 0  # nothing left to do
    assert (checkout / PATH).stat().st_mtime_ns == before


def test_only_approved_texts_are_written(tmp_path, make_repo):
    from vizzer.copy_register import propose_copy

    repo, checkout = _project(tmp_path, make_repo)
    propose_copy(repo, [{"catalog": "mac", "key": "Dry", "language": "de", "text": "Trocknen"}], by="agent-1")
    assert _apply(repo, checkout)["changes"] == []
    _approve(repo, "ja", "乾燥")
    propose_copy(repo, [{"catalog": "mac", "key": "Dry", "language": "ja", "text": "乾かす"}], by="agent-1")
    assert _apply(repo, checkout)["changes"] == []
    assert _text(checkout) == CATALOG


@pytest.mark.parametrize("old, new, named", [
    ('"value" : "Trocken"', '"value" : "Trocknet"', "Dry"),
    ('"value" : "Dry"', '"value" : "Dry it"', "Dry"),
    ('    "Dry" : {', '    "Dry canvas" : {', "Dry")])
def test_one_text_that_changed_since_its_approval_stops_everything(tmp_path, make_repo, old, new, named):
    repo, checkout = _project(tmp_path, make_repo)
    _approve(repo, "de", "Trocknen")
    _approve(repo, "de", "Nass", key="Wet")
    changed = CATALOG.replace(old, new, 1)
    (checkout / PATH).write_text(changed, encoding="utf-8")
    _git(checkout, "commit", "-qam", "Edit")
    with pytest.raises(ValueError, match=named):
        _apply(repo, checkout)
    assert _text(checkout) == changed


def test_new_english_and_its_translation_arrive_together(tmp_path, make_repo):
    repo, checkout = _project(tmp_path, make_repo)
    _approve(repo, "en", "Dry now")
    _approve(repo, "de", "Jetzt trocknen")
    assert {(c["language"], c["after"]) for c in _apply(repo, checkout)["changes"]} == {
        ("en", "Dry now"), ("de", "Jetzt trocknen")}
    (repo / PATH).write_text(_text(checkout), encoding="utf-8")  # the app's pull request is merged
    review = next(e for e in _read(repo)["entries"] if (e["catalog"], e["key"]) == ("mac", "Dry"))["review"]
    assert [(review[code][""]["state"], review[code][""]["waiting"]) for code in ("en", "de")] == [("approved", False)] * 2


def test_it_writes_only_to_a_checkout_and_never_over_unsaved_work(tmp_path, make_repo):
    repo, checkout = _project(tmp_path, make_repo)
    _approve(repo, "de", "Trocknen")
    plain = tmp_path / "plain"
    (plain / "Mac").mkdir(parents=True)
    (plain / PATH).write_text(CATALOG, encoding="utf-8")
    with pytest.raises(ValueError, match="checkout"):
        _apply(repo, plain)
    edited = CATALOG.replace("Count.", "How many.")
    (checkout / PATH).write_text(edited, encoding="utf-8")
    with pytest.raises(ValueError, match="uncommitted"):
        _apply(repo, checkout)
    assert _text(checkout) == edited
    _git(checkout, "checkout", "-q", ".")
    outside = tmp_path / "outside.xcstrings"
    outside.write_text(CATALOG, encoding="utf-8")
    (checkout / PATH).unlink()
    os.symlink(outside, checkout / PATH)
    with pytest.raises(ValueError, match="regular file"):
        _apply(repo, checkout)
    assert outside.read_text(encoding="utf-8") == CATALOG


def test_it_never_commits_or_stages(tmp_path, make_repo):
    repo, checkout = _project(tmp_path, make_repo)
    _approve(repo, "de", "Trocknen")
    _apply(repo, checkout)
    status = subprocess.run(["git", "-C", str(checkout), "status", "--porcelain"], capture_output=True, text=True)
    assert status.stdout == " M Mac/Localizable.xcstrings\n"


def test_both_apps_are_written_or_neither(tmp_path, make_repo):
    repo, checkout = _project(tmp_path, make_repo)
    _approve(repo, "de", "Trocknen")
    _approve(repo, "de", "Trocknen", catalog="pad")
    pad = checkout / "Pad" / "Localizable.xcstrings"
    pad.write_text(CATALOG.replace('"value" : "Trocken"', '"value" : "Trocknet"'), encoding="utf-8")
    _git(checkout, "commit", "-qam", "Edit")
    with pytest.raises(ValueError, match="Pad|pad"):
        _apply(repo, checkout)
    assert _text(checkout) == CATALOG

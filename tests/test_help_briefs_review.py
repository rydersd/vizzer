"""Regression coverage for the help-source brief review findings."""
from __future__ import annotations

import json

import pytest

from test_help_briefs import (
    WIKI,
    _brief_repo,
    _write_story,
)


def test_crlf_front_matter_is_replaced_not_stacked(tmp_path, make_repo):
    """Recording twice keeps one CRLF provenance entry and exactly the same body."""
    repo, _shipped, _catalog = _brief_repo(tmp_path, make_repo)
    from vizzer.help_briefs import record_page_sources

    page = repo / WIKI / "drawing.md"
    page.parent.mkdir()
    body = b"# Drawing help\r\n\r\nDraft body.\r\n"
    page.write_bytes(b"---\r\nexisting: metadata\r\n---\r\n" + body)

    record_page_sources(repo, page, "capability:drawing")
    record_page_sources(repo, page, "capability:drawing")

    recorded = page.read_bytes()
    assert recorded.count(b"vizzer-help-sources: ") == 1
    assert recorded.endswith(body)
    assert b"\n" not in recorded.replace(b"\r\n", b"")


def test_page_is_stale_when_shipped_sources_change_membership(tmp_path, make_repo):
    """Recorded Story and copy maps must equal the current shipped brief maps."""
    repo, _shipped, _catalog = _brief_repo(tmp_path, make_repo)
    from vizzer.help_briefs import record_page_sources, stale_pages

    page = repo / WIKI / "drawing.md"
    page.parent.mkdir()
    page.write_text("# Drawing help\n", encoding="utf-8")
    record_page_sources(repo, page, "capability:drawing")

    _write_story(repo, "newly-shipped", "shipped", "A newly shipped behavior.")
    assert stale_pages(repo) == [page]

    record_page_sources(repo, page, "capability:drawing")
    _write_story(repo, "brush-basics", "building", "No longer shipped.")
    assert stale_pages(repo) == [page]

    _write_story(repo, "brush-basics", "shipped", "Shipped again.")
    body = page.read_bytes().split(b"\n---\n", 1)[1]
    empty_stamp = {
        "capability": "capability:drawing",
        "copy": {},
        "schema": 1,
        "stories": {},
    }
    page.write_bytes(
        b"---\n"
        + b"vizzer-help-sources: "
        + json.dumps(empty_stamp, sort_keys=True, separators=(",", ":")).encode("utf-8")
        + b"\n---\n"
        + body
    )
    assert stale_pages(repo) == [page]


def test_output_and_wiki_dirs_must_not_escape_through_symlinks(tmp_path, make_repo):
    """Configured help directories may not escape the project through an ancestor."""
    from vizzer.help_briefs import stale_pages, write_briefs

    outside = tmp_path / "outside"
    outside.mkdir()

    output_root = tmp_path / "output-case"
    output_root.mkdir()
    output_repo, _shipped, _catalog = _brief_repo(output_root, make_repo)
    output_config = output_repo / "vizzer" / "vizzer.toml"
    output_config.write_text(
        output_config.read_text(encoding="utf-8")
        + '\n[help_briefs]\noutput_dir = "output-link/briefs"\nwiki_dir = "wiki"\n',
        encoding="utf-8",
    )
    (output_repo / "output-link").symlink_to(outside, target_is_directory=True)
    with pytest.raises(ValueError, match="output_dir.*outside the project"):
        write_briefs(output_repo)
    assert list(outside.iterdir()) == []

    wiki_root = tmp_path / "wiki-case"
    wiki_root.mkdir()
    wiki_repo, _shipped, _catalog = _brief_repo(wiki_root, make_repo)
    wiki_config = wiki_repo / "vizzer" / "vizzer.toml"
    wiki_config.write_text(
        wiki_config.read_text(encoding="utf-8")
        + '\n[help_briefs]\noutput_dir = "vizzer/help-briefs"\nwiki_dir = "wiki-link"\n',
        encoding="utf-8",
    )
    (wiki_repo / "wiki-link").symlink_to(outside, target_is_directory=True)
    with pytest.raises(ValueError, match="wiki_dir.*outside the project"):
        stale_pages(wiki_repo)


def test_help_stale_reports_config_errors_with_exit_2(tmp_path, make_repo, capsys):
    """The CLI reports invalid help config as one stderr line, not a traceback."""
    repo, _shipped, _catalog = _brief_repo(tmp_path, make_repo)
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(
        config.read_text(encoding="utf-8")
        + '\n[help_briefs]\noutput_dir = "."\nwiki_dir = "wiki"\n',
        encoding="utf-8",
    )

    from vizzer.cli import main

    assert main(["help", "stale", "--root", str(repo)]) == 2
    assert capsys.readouterr().out.splitlines() == [
        "help stale: configuration error: help_briefs.output_dir must stay inside the project",
    ]


@pytest.mark.parametrize("newline", [b"\n", b"\r\n"])
def test_empty_front_matter_is_replaced_not_stacked(tmp_path, make_repo, newline):
    """An empty front-matter block gains the provenance line instead of a second block."""
    repo, _shipped, _catalog = _brief_repo(tmp_path, make_repo)
    from vizzer.help_briefs import record_page_sources

    page = repo / WIKI / "drawing.md"
    page.parent.mkdir()
    body = b"# Drawing help" + newline
    page.write_bytes(b"---" + newline + b"---" + newline + body)

    record_page_sources(repo, page, "capability:drawing")

    recorded = page.read_bytes()
    assert recorded.count(b"---" + newline) == 2
    assert recorded.count(b"vizzer-help-sources: ") == 1
    assert recorded.endswith(body)


def test_help_stale_reports_symlinked_wiki_escape_with_exit_2(tmp_path, make_repo, capsys):
    """A wiki_dir that escapes through a symlink is a config error, not a traceback."""
    repo, _shipped, _catalog = _brief_repo(tmp_path, make_repo)
    outside = tmp_path / "outside"
    outside.mkdir()
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(
        config.read_text(encoding="utf-8")
        + '\n[help_briefs]\noutput_dir = "vizzer/help-briefs"\nwiki_dir = "wiki-link"\n',
        encoding="utf-8",
    )
    (repo / "wiki-link").symlink_to(outside, target_is_directory=True)

    from vizzer.cli import main

    assert main(["help", "stale", "--root", str(repo)]) == 2
    output = capsys.readouterr().out
    assert output.startswith("help stale: configuration error: help_briefs.wiki_dir")


def test_symlink_loop_in_help_dir_is_refused_not_crashed(tmp_path, make_repo):
    """A self-referential help directory is never a RuntimeError (Python 3.9-3.12)."""
    repo, _shipped, _catalog = _brief_repo(tmp_path, make_repo)
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(
        config.read_text(encoding="utf-8")
        + '\n[help_briefs]\noutput_dir = "loop/briefs"\nwiki_dir = "wiki"\n',
        encoding="utf-8",
    )
    (repo / "loop").symlink_to(repo / "loop")
    from vizzer.help_briefs import write_briefs

    with pytest.raises((ValueError, OSError)):
        write_briefs(repo)

"""Browser acceptance checks for the responsive Markdown formatting bar."""
from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import time
from pathlib import Path

import pytest

from vizzer.config import Config, DEFAULTS
from vizzer.model import Graph, Group, Item, OwnerQuestion, OwnerQuestionOption, OwnerQuestionRecommendation
from vizzer.render import render_all
from constellation_scripts import readable_page


_ORDER = [
    "Bold", "Italic", "Link", "Bulleted list", "Numbered list", "Inline code",
    "Checklist", "Quote", "Code block", "Strikethrough", "Table", "Divider", "Heading style",
]


def _terminate_owned_browser(pid_file: Path) -> None:
    """Close only the Chrome process recorded by this smoke-test invocation."""
    try:
        record = json.loads(pid_file.read_text(encoding="utf-8"))
        pid, profile = record["pid"], record["profile"]
    except (OSError, ValueError, KeyError, TypeError):
        return
    if not isinstance(pid, int) or pid <= 1 or not isinstance(profile, str):
        raise RuntimeError("browser smoke timeout left an invalid Chrome ownership record")
    if os.name == "nt":
        command = ("$p=Get-CimInstance Win32_Process -Filter 'ProcessId = {}';"
                   "if ($p) {{ $p.CommandLine }}").format(pid)
        inspected = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", command],
                                   capture_output=True, text=True, timeout=3)
        if profile in inspected.stdout:
            subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"],
                           capture_output=True, text=True, timeout=5)
        return
    inspected = subprocess.run(["ps", "-axo", "pgid=,command="], capture_output=True, text=True, timeout=3)
    owned_group = any(
        line.lstrip().split(None, 1)[0:1] == [str(pid)] and "--user-data-dir=" + profile in line
        for line in inspected.stdout.splitlines()
    )
    if not owned_group:
        return
    try:
        os.killpg(pid, signal.SIGTERM)
    except ProcessLookupError:
        return
    deadline = time.monotonic() + 2
    while time.monotonic() < deadline:
        try:
            os.killpg(pid, 0)
        except ProcessLookupError:
            return
        time.sleep(0.05)
    try:
        os.killpg(pid, signal.SIGKILL)
    except ProcessLookupError:
        return
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        try:
            os.killpg(pid, 0)
        except ProcessLookupError:
            return
        time.sleep(0.05)
    raise RuntimeError("owned Chrome process group remained after bounded SIGKILL cleanup")


def _graph() -> Graph:
    graph = Graph(
        groups=[Group(id="capability:markdown", kind="capability", title="Markdown")],
        vocab=Config(data=DEFAULTS).vocab,
        items=[Item(id="story:markdown-toolbar", title="Markdown toolbar", status="specced", release="R2",
                    group="capability:markdown", source={"adapter": "spec_tree", "path": "story.md"})],
    )
    graph.owner_questions = [OwnerQuestion(
        id="question:markdown-toolbar", story_id="story:markdown-toolbar", owner="Ryder",
        prompt="Leave a Markdown note", options=[OwnerQuestionOption("note", "Note", "")],
        recommendation=OwnerQuestionRecommendation("note", ""), falsifier="", evidence=[],
    )]
    return graph


@pytest.fixture(scope="module")
def toolbar_smoke(tmp_path_factory):
    chrome = next((candidate for candidate in (
        shutil.which("google-chrome"), shutil.which("chromium"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ) if candidate and Path(candidate).is_file()), None)
    if chrome is None:
        pytest.skip("Chrome is required for the physical Markdown-toolbar check")
    tmp_path = tmp_path_factory.mktemp("markdown-toolbar")
    rendered = render_all(_graph(), Config(data=DEFAULTS), tmp_path, only={"constellation"})
    html = rendered["constellation.html"]
    asset_dir = tmp_path / "browser-assets"
    asset_dir.mkdir()
    for name in ("milkdown.js", "milkdown.css"):
        (asset_dir / name).write_text(rendered[name], encoding="utf-8")
    record = tmp_path / "browser-process.json"
    script = Path(__file__).with_name("browser_markdown_toolbar_smoke.js")
    try:
        completed = subprocess.run([shutil.which("node") or "node", str(script), chrome, str(asset_dir), str(record)],
                                   input=readable_page(html), text=True, capture_output=True, timeout=60)
    except subprocess.TimeoutExpired:
        _terminate_owned_browser(record)
        raise
    assert completed.returncode == 0, completed.stderr
    return json.loads(completed.stdout)


def test_toolbar_stays_one_row_at_every_panel_width(toolbar_smoke):
    for theme in toolbar_smoke["themes"].values():
        assert theme["widths"]
        assert all(sample["oneRow"] for sample in theme["widths"])
        assert all(sample["resizeMs"] < 60 for sample in theme["widths"])


def test_controls_follow_usage_order_and_overflow_from_the_right(toolbar_smoke):
    for theme in toolbar_smoke["themes"].values():
        for sample in theme["widths"]:
            visible, overflow = sample["visible"], sample["overflow"]
            assert visible + overflow == _ORDER
            assert overflow == _ORDER[len(visible):]


def test_no_overflow_button_when_everything_fits(toolbar_smoke):
    for theme in toolbar_smoke["themes"].values():
        widest = theme["widths"][-1]
        assert widest["visible"] == _ORDER
        assert widest["overflow"] == []
        assert widest["morePresent"] is False


def test_heading_style_only_on_row_when_all_controls_fit(toolbar_smoke):
    for theme in toolbar_smoke["themes"].values():
        for sample in theme["widths"]:
            assert ("Heading style" in sample["visible"]) == (sample["visible"] == _ORDER)
            assert ("Heading style" in sample["overflow"]) == (sample["visible"] != _ORDER)


def test_overflow_menu_items_apply_same_formatting_and_keyboard_works(toolbar_smoke):
    for theme in toolbar_smoke["themes"].values():
        assert theme["formatting"] == "~~same~~"
        assert theme["keyboard"] == {
            "opens": True, "firstItemFocused": True, "downMoves": True,
            "enterRuns": True, "escapeCloses": True, "returnsFocus": True,
            "headingReached": True, "headingOpens": True, "focusSurvivesResize": True,
            "focusNeverVanishes": True,
            "headingArrowStays": True,
            "subEscapeReturns": True, "outerEscapeCloses": True, "boldActive": True,
        }

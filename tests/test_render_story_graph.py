import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from vizzer.cli import _render_graph
from vizzer.config import Config, DEFAULTS, deep_merge
from vizzer.model import Graph
from vizzer.render import story_graph

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "src" / "vizzer" / "render" / "story_graph_assets"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"


def _cfg(enabled=True, name="project"):
    over = {"project": {"name": name}}
    if enabled:
        over["story_graph"] = {"store": "Story - viz"}
    return Config(data=deep_merge(DEFAULTS, over))


def test_render_disabled_returns_nothing(tmp_path):
    assert story_graph.render(_cfg(enabled=False), tmp_path) == {}


def test_render_inlines_assets_and_escapes_json(tmp_path):
    hostile = "</script><script>alert(1)</script> x"
    out = story_graph.render(_cfg(name=hostile), tmp_path)
    assert list(out) == ["story-graph.html"]
    page = out["story-graph.html"]
    for name in ("layout.js", "canvas.js", "boot.js", "app.css"):
        assert (ASSETS / name).read_text(encoding="utf-8").strip() in page, name
    assert (ROOT / "src/vizzer/render/constellation/tokens.css").read_text(
        encoding="utf-8").strip() in page
    assert not re.search(r"__[A-Z_]+__", page), "unresolved slot"
    # every </script> closes one of our own blocks, never the hostile title
    assert "</script><script>alert(1)" not in page
    assert " " not in page
    boot = re.search(r'<script type="application/json" id="story-graph-boot">(.*?)</script>', page, re.S)
    assert boot, "bootstrap JSON block missing"
    assert json.loads(boot.group(1))["title"] == hostile
    assert page.count("</script>") == 4  # bootstrap JSON, layout, canvas, boot: nothing in the data closes one early


def test_page_has_no_external_resources(tmp_path):
    page = story_graph.render(_cfg(), tmp_path)["story-graph.html"]
    assert not re.search(r"(?:src|href)\s*=\s*[\"']?(?:https?:)?//", page)
    assert not re.search(r"url\(\s*[\"']?(?:https?:)?//", page)
    assert "@import" not in page
    assert "font-face" not in page


def test_colours_are_tokens_with_light_and_dark(tmp_path):
    css = (ASSETS / "app.css").read_text(encoding="utf-8")
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", css), "hardcoded colour in app.css"
    assert "--sg-" in css
    # the card/wire/frame tokens are defined, and reuse the shared light/dark tokens
    for token in ("--sg-card", "--sg-frame", "--sg-wire", "--sg-select", "--sg-placeholder"):
        assert token + ":" in css, token
    assert "var(--bg)" in css and "var(--ink)" in css
    js = (ASSETS / "canvas.js").read_text(encoding="utf-8")
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", js), "hardcoded colour in canvas.js"
    assert not re.search(r"rgba?\(", js), "hardcoded colour in canvas.js"
    assert "getComputedStyle" in js


def test_canvas_is_dpr_aware_and_repaints_only_on_change():
    js = (ASSETS / "canvas.js").read_text(encoding="utf-8")
    assert "devicePixelRatio" in js
    assert "requestAnimationFrame" in js
    assert "setInterval" not in js


def test_cli_render_writes_story_graph_beside_developer_flow(tmp_path):
    assert _render_graph(_cfg(), Graph(), tmp_path, "story_graph", "render") == 0
    page = tmp_path / "vizzer/views/story-graph.html"
    assert page.is_file() and "StoryGraphLayout" in page.read_text(encoding="utf-8")
    assert not (tmp_path / "vizzer/views/developer-flow.html").exists()


def test_cli_render_all_includes_story_graph_only_when_enabled(tmp_path):
    on, off = tmp_path / "on", tmp_path / "off"
    on.mkdir(); off.mkdir()
    assert _render_graph(_cfg(), Graph(), on, "manifest", "render") == 0
    assert not (on / "vizzer/views/story-graph.html").exists()
    assert _render_graph(_cfg(), Graph(), on, None, "render") == 0
    assert (on / "vizzer/views/story-graph.html").is_file()
    assert _render_graph(_cfg(enabled=False), Graph(), off, None, "render") == 0
    assert not (off / "vizzer/views/story-graph.html").exists()


def test_package_data_ships_the_assets():
    text = (ROOT / "pyproject.toml").read_text(encoding="utf-8")
    assert '"story_graph_assets/*"' in text


@pytest.mark.skipif(not Path(CHROME).is_file(), reason="Chrome is required for the browser smoke")
def test_story_graph_browser_smoke():
    page = story_graph.render(_cfg(), ROOT)["story-graph.html"]
    done = subprocess.run([shutil.which("node") or "node", str(ROOT / "tests/browser_story_graph_smoke.js"), CHROME],
                          input=page, capture_output=True, text=True, timeout=180, cwd=str(ROOT))
    assert done.returncode == 0, done.stdout + done.stderr

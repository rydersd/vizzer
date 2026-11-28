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
    for name in ("layout.js", "edit.js", "sidebar.js", "canvas.js", "boot.js", "app.css"):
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
    assert page.count("</script>") == 7  # bootstrap JSON, layout, edit, sidebar, keys, canvas, boot: nothing in the data closes one early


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


def test_refresh_writes_story_graph_page_when_enabled(tmp_path, make_repo):
    """install runs refresh, not render: refresh alone must leave a servable story-graph.html."""
    from vizzer.cli import main

    repo = make_repo(tmp_path, "mixed_proj")
    toml = repo / "vizzer/vizzer.toml"
    toml.write_text(toml.read_text() + '\n[story_graph]\nstore = "Refresh Story - viz"\n', encoding="utf-8")
    assert main(["refresh", "--root", str(repo)]) == 0
    page = repo / "vizzer/views/story-graph.html"
    assert page.is_file() and "StoryGraphLayout" in page.read_text(encoding="utf-8")


def test_package_data_ships_the_assets():
    text = (ROOT / "pyproject.toml").read_text(encoding="utf-8")
    assert '"story_graph_assets/*"' in text


@pytest.mark.skipif(not Path(CHROME).is_file(), reason="Chrome is required for the browser smoke")
def test_story_graph_browser_smoke():
    page = story_graph.render(_cfg(), ROOT)["story-graph.html"]
    done = subprocess.run([shutil.which("node") or "node", str(ROOT / "tests/browser_story_graph_smoke.js"), CHROME],
                          input=page, capture_output=True, text=True, timeout=180, cwd=str(ROOT))
    assert done.returncode == 0, done.stdout + done.stderr


@pytest.mark.skipif(not Path(CHROME).is_file(), reason="Chrome is required for the browser smoke")
def test_story_graph_edit_browser_smoke(tmp_path, make_repo):
    """Real server, real store, real Chrome: every edit round-trips and the 409 path uses the real CLI."""
    import os
    import sys
    import threading

    from vizzer import story_graph_store as store
    from vizzer.cli import _make_serve_server, _read_graph, main

    repo = make_repo(tmp_path, "mixed_proj")
    toml = repo / "vizzer/vizzer.toml"
    toml.write_text(toml.read_text() + '\n[story_graph]\nstore = "Edit Story - viz"\nthumb_px = 64\n', encoding="utf-8")
    assert main(["refresh", "--root", str(repo)]) == 0
    cfg = Config(data=deep_merge(DEFAULTS, {"story_graph": {"store": "Edit Story - viz"}}))

    def add(ref, level, title, parent):
        return {"op": "add_node", "ref": ref, "level": level, "title": title, "parent": parent}

    store.apply(repo, cfg, [
        add("m", "movement", "Act One", None),
        add("s1", "scene", "Arrival", "@m"), add("s2", "scene", "Departure", "@m"),
        add("b1", "beat", "Door", "@s1"), add("b2", "beat", "Hall", "@s1"), add("b3", "beat", "Stairs", "@s1"),
        add("b4", "beat", "Window", "@s2"),
        add("h1", "shot", "Wide", "@b1"),
        {"op": "set_wiki_state", "id": "@b1", "wiki_state": "owner-established"},
    ], actor="agent")
    assert main(["render", "--root", str(repo)]) == 0
    assert (repo / "vizzer/views/story-graph.html").is_file()
    server = _make_serve_server(repo, _read_graph(repo), repo / "vizzer/views", 0, csrf_token="edit-smoke-token")
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        host, port = server.server_address[:2]
        env = dict(os.environ, PYTHONPATH=str(ROOT / "src"))
        done = subprocess.run(
            [shutil.which("node") or "node", str(ROOT / "tests/browser_story_graph_edit_smoke.js"), CHROME,
             f"http://{host}:{port}/", sys.executable, str(repo), "Edit Story - viz"],
            capture_output=True, text=True, timeout=240, cwd=str(ROOT), env=env)
        assert done.returncode == 0, done.stdout + done.stderr
        print(done.stdout)
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


# ---- story-only shell (Task 12 step 1) ---------------------------------------------------------
from vizzer.model import Item  # noqa: E402
from vizzer.render import constellation  # noqa: E402

WORK_VIEWS = ("roadmap", "structure", "features", "completion", "workstreams", "reviews", "ledgers")


def _shell(cfg, graph, tmp_path):
    return constellation.render(graph, cfg, tmp_path)["constellation.html"]


def _menu(page):
    return re.search(r'<details id="viewmenu">.*?</details>', page, re.S).group(0)


def test_story_only_project_links_to_story_graph(tmp_path):
    page = _shell(_cfg(), Graph(), tmp_path)
    assert '<a href="story-graph.html">Story graph</a>' in _menu(page), "the view menu links to the Story graph"
    landing = re.search(r'<aside id="story-landing".*?</aside>', page, re.S)
    assert landing and 'href="story-graph.html"' in landing.group(0), "no delivery items: the landing page links straight to it"


def test_story_only_project_hides_empty_work_views_and_keeps_the_library(tmp_path):
    menu = _menu(_shell(_cfg(), Graph(), tmp_path))
    for view in WORK_VIEWS:
        assert f'data-view="{view}"' not in menu, view
    assert 'data-view="dashboard"' in menu, "the Dashboard holds the project library"
    assert 'href="story-graph.html"' in menu


def test_project_with_delivery_work_keeps_its_views_and_gets_only_the_menu_link(tmp_path):
    graph = Graph(items=[Item(id="story:a", title="A", status="ready")])
    page = _shell(_cfg(), graph, tmp_path)
    menu = _menu(page)
    assert 'href="story-graph.html"' in menu
    assert "story-landing" not in page
    for view in WORK_VIEWS:
        assert f'data-view="{view}"' in menu, view


def test_project_without_story_graph_renders_no_story_markup(tmp_path):
    for graph in (Graph(), Graph(items=[Item(id="story:a", title="A", status="ready")])):
        page = _shell(_cfg(enabled=False), graph, tmp_path)
        assert "story-graph" not in page and "story-landing" not in page and "__VIZZER_" not in page
        assert all(f'data-view="{v}"' in _menu(page) for v in WORK_VIEWS)

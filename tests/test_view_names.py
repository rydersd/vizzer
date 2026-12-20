"""Views name the project they show: product-spec/stories/viz-app-view-names.md."""
from __future__ import annotations

import re

from vizzer.cli import main
from vizzer.config import Config


def _titles(views):
    return {path.relative_to(views).as_posix(): re.search(r"<title>([^<]*)</title>", path.read_text()).group(1)
            for path in views.rglob("*.html") if "third-party" not in path.parts}


def test_every_view_title_starts_with_viz_and_the_project_name(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    assert main(["sync", "--root", str(repo)]) == 0
    assert main(["render", "--root", str(repo)]) == 0
    cfg = Config.load(repo)
    prefix = f"viz-{cfg.get('project.name')}"
    titles = _titles(repo / cfg.get("render.output_dir"))
    assert titles
    for name, title in titles.items():
        assert title == prefix or title.startswith(prefix + " · "), (name, title)
    assert titles["constellation.html"] == prefix


def test_configured_render_title_follows_the_project_name(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    config = repo / "vizzer" / "vizzer.toml"
    text = config.read_text()
    if "[render]" in text:
        text = text.replace("[render]", '[render]\ntitle = "Mac + iPad"', 1)
    else:
        text += '\n[render]\ntitle = "Mac + iPad"\n'
    config.write_text(text)
    assert main(["sync", "--root", str(repo)]) == 0
    assert main(["render", "--root", str(repo)]) == 0
    cfg = Config.load(repo)
    titles = _titles(repo / cfg.get("render.output_dir"))
    assert titles["constellation.html"] == f"viz-{cfg.get('project.name')} · Mac + iPad"


def test_project_names_are_never_read_as_regex_templates(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    config = repo / "vizzer" / "vizzer.toml"
    assert "[project]" not in config.read_text()
    config.write_text('[project]\nname = "a\\\\1b&"\n\n' + config.read_text())
    assert main(["sync", "--root", str(repo)]) == 0
    assert main(["render", "--root", str(repo)]) == 0
    cfg = Config.load(repo)
    name = cfg.get("project.name")
    assert "\\1" in name and name.endswith("&")
    titles = _titles(repo / cfg.get("render.output_dir"))
    assert titles["constellation.html"] == "viz-" + name.replace("&", "&amp;")

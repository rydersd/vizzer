import json
import re

from vizzer.adapters import spec_tree
from vizzer.cli import _refresh
from vizzer.config import Config, DEFAULTS, deep_merge
from vizzer.model import Graph
from vizzer.render import render_all
from constellation_scripts import readable_page


def _data(html):
    return json.loads(re.search(r"const DATA=(\{.*?\});\n", html, re.S).group(1))


def _config(cluster_level=""):
    return Config(data=deep_merge(DEFAULTS, {"sources": {"spec_tree": {
        "enabled": True,
        "glob": "prod_spec/*/capabilities/*/epics/*/stories/*.md",
        "levels": ["platform", "capability", "epic"],
        "cluster_level": cluster_level,
    }}}))


def _story(root, platform, capability, epic, slug):
    path = root / "prod_spec" / platform / "capabilities" / capability / "epics" / epic / "stories" / f"{slug}.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"# Story: {slug}\n\n> Status: specced\n", encoding="utf-8")


def _graph(root, cluster_level=""):
    _story(root, "shared", "painting", "wet", "shared-paint")
    _story(root, "ipad", "painting", "wet", "ipad-paint")
    _story(root, "mac", "mac-app", "shell", "mac-shell")
    cfg = _config(cluster_level)
    scanned = spec_tree.scan(cfg, root)
    return cfg, Graph(groups=scanned.groups, items=scanned.items, vocab=cfg.vocab)


def _render_data(root, cluster_level=""):
    cfg, graph = _graph(root, cluster_level)
    html = render_all(graph, cfg, root, only={"constellation"})["constellation.html"]
    return _data(html)


def test_default_clusters_by_top_level_unchanged(tmp_path):
    data = _render_data(tmp_path)

    assert {node["c"] for node in data["nodes"]} == {"shared", "ipad", "mac"}
    assert set(data["caps"]) == {"shared", "ipad", "mac"}


def test_capability_level_merges_same_name_across_platforms(tmp_path):
    data = _render_data(tmp_path, "capability")

    assert {node["c"] for node in data["nodes"]} == {"painting", "mac-app"}
    assert data["caps"] == {
        "painting": {"total": 2, "shipped": 0},
        "mac-app": {"total": 1, "shipped": 0},
    }
    painting = [node for node in data["nodes"] if node["c"] == "painting"]
    assert len({node["ek"] for node in painting}) == 2
    assert {node["e"] for node in painting} == {"Wet"}


def test_levels_above_cluster_become_a_filterable_facet(tmp_path):
    data = _render_data(tmp_path, "capability")

    assert {node["id"]: node["facets"]["platform"] for node in data["nodes"]} == {
        "story:shared-paint": ["shared"],
        "story:ipad-paint": ["ipad"],
        "story:mac-shell": ["mac"],
    }
    assert data["areas"] == [{
        "id": "platform", "title": "Platform", "facet": "platform",
        "values": ["ipad", "mac", "shared"],
    }]


def test_undeclared_cluster_level_is_refused_with_named_level(tmp_path, capsys):
    (tmp_path / "vizzer").mkdir()
    (tmp_path / "vizzer" / "vizzer.toml").write_text(
        "[sources.spec_tree]\nenabled = true\n"
        "glob = \"prod_spec/*/capabilities/*/epics/*/stories/*.md\"\n"
        "levels = [\"platform\", \"capability\", \"epic\"]\n"
        "cluster_level = \"product\"\n",
        encoding="utf-8",
    )

    assert _refresh(tmp_path) == 2
    output = capsys.readouterr().out
    assert "cluster_level 'product'" in output
    assert "platform" in output


def test_merged_cluster_layout_keeps_same_named_epics_apart(tmp_path):
    """Run the rendered layout: every Story gets a finite position, and the two
    "Wet" epics (shared and iPad) sit at separate anchors inside one cluster."""
    import shutil
    import subprocess

    from test_render_constellation import _CONSTELLATION_COUNT_DOM_SHIM

    node = shutil.which("node")
    assert node is not None, "Node is required to execute the rendered constellation"
    _story(tmp_path, "shared", "painting", "wet", "shared-paint-2")
    _story(tmp_path, "ipad", "painting", "wet", "ipad-paint-2")
    cfg, graph = _graph(tmp_path, "capability")
    html = render_all(graph, cfg, tmp_path, only={"constellation"})["constellation.html"]
    prefix = _CONSTELLATION_COUNT_DOM_SHIM.split("const dispatchWindow=", 1)[0]
    driver = prefix + (
        "process.stdout.write(JSON.stringify(ev(`(()=>{"
        "const finite=DATA.nodes.every(n=>[n.x,n.y,n.z].every(Number.isFinite));"
        "const anchors=Object.keys(epicAnchor).filter(k=>k.startsWith('painting/'));"
        "const [a,b]=anchors.map(k=>epicAnchor[k]);"
        "const apart=anchors.length===2&&Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])>1;"
        "return {finite,anchors,apart};})()`)));"
    )
    run = subprocess.run([node, "-e", driver], input=readable_page(html), text=True,
                         capture_output=True, timeout=10, check=False)
    assert run.returncode == 0, run.stdout + run.stderr
    result = json.loads(run.stdout)
    assert result["finite"], "every Story has a finite layout position"
    assert sorted(result["anchors"]) == [
        "painting/epic:ipad/painting/wet", "painting/epic:shared/painting/wet"]
    assert result["apart"], "same-named epics on two platforms get separate anchors"


def test_merged_cluster_rail_lists_each_platform_and_its_stories(tmp_path):
    """The rail under a merged cluster shows a row per platform and every Story,
    instead of an empty section (no parentless group carries the cluster slug)."""
    import shutil
    import subprocess

    from test_render_constellation import _CONSTELLATION_COUNT_DOM_SHIM

    node = shutil.which("node")
    assert node is not None, "Node is required to execute the rendered constellation"
    cfg, graph = _graph(tmp_path, "capability")
    html = render_all(graph, cfg, tmp_path, only={"constellation"})["constellation.html"]
    prefix = _CONSTELLATION_COUNT_DOM_SHIM.split("const dispatchWindow=", 1)[0]
    driver = prefix + (
        "process.stdout.write(JSON.stringify(ev(`(()=>{const model=railModel();"
        "const groups=[],stories=[];const walk=children=>{for(const child of children){"
        "if(Object.prototype.hasOwnProperty.call(child,'children')){groups.push(child.id);walk(child.children);}"
        "else stories.push(child.id);}};for(const capability of model.hierarchy.capabilities)walk(capability.children);"
        "const headings=[...(model.areas?['Areas']:[]),model.hierarchy.heading];"
        "return {headings,groups:groups.sort(),stories:stories.sort()};})()`)));"
    )
    run = subprocess.run([node, "-e", driver], input=readable_page(html), text=True,
                         capture_output=True, timeout=10, check=False)
    assert run.returncode == 0, run.stdout + run.stderr
    result = json.loads(run.stdout)
    assert result["headings"] == ["Areas", "Capabilities"], "platform filter, then the hierarchy"
    assert {"capability:ipad/painting", "capability:shared/painting"} <= set(result["groups"])
    assert result["stories"] == ["story:ipad-paint", "story:mac-shell", "story:shared-paint"]

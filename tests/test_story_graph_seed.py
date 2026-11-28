import contextlib
import hashlib
import io
import os
import re
import shutil
import time
from pathlib import Path

from vizzer import story_graph_model as model
from vizzer import story_graph_seed as seeder
from vizzer import story_graph_store as store
from vizzer.cli import main
from vizzer.config import Config

FIXTURE = Path(__file__).parent / "fixtures" / "story_project"
STORE = "Lantern Road - viz"
SEED = {
    "movements": "wiki/story/outline.md#Causal chronology — what happens in the world",
    "scenes": ["wiki/story/opening-scene.md", "wiki/story/sections/*/README.md"],
    "beats": ["wiki/story/opening-scene.md#Beats", "wiki/story/sections/crossing/README.md#Beats"],
    "shots": ["wiki/story/prompts/*"],
}
PROMPTS = "wiki/story/prompts"


def _project(tmp_path, name="proj"):
    root = tmp_path / name
    shutil.copytree(FIXTURE, root)
    return root


def _cfg(**seed):
    return Config(data={"story_graph": {"store": STORE, "seed": {**SEED, **seed}}})


def _seeded(tmp_path, **seed):
    root, cfg = _project(tmp_path), _cfg(**seed)
    report = seeder.seed(root, cfg)
    return root, cfg, report, store.load(root, cfg)


def _hash_tree(root, skip=STORE):
    out = {}
    for p in sorted(Path(root).rglob("*")):
        rel = p.relative_to(root)
        if p.is_file() and rel.parts[0] != skip:
            out[rel.as_posix()] = hashlib.sha256(p.read_bytes()).hexdigest()
    return out


def _node(graph, title):
    found = [n for n in graph.nodes.values() if n.title == title]
    assert len(found) == 1, (title, [n.title for n in graph.nodes.values()])
    return found[0]


def _titles(graph, parent_id):
    return [n.title for n in model.children(graph, parent_id)]


def _files(root, cfg, node, folder):
    d = store.node_dir(root, cfg, node) / folder
    return sorted(p.name for p in d.iterdir()) if d.exists() else []


def _texts(root, cfg, node, folder):
    d = store.node_dir(root, cfg, node) / folder
    return [p.read_text(encoding="utf-8") for p in sorted(d.iterdir())]


def test_seed_builds_four_levels_from_fixture(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    assert model.validate(g) == []
    levels = [n.level for n in g.nodes.values()]
    assert {lv: levels.count(lv) for lv in model.LEVELS} == {
        "movement": 3, "scene": 8, "beat": 9, "shot": 10, "angle": 0}
    assert report.created == len(g.nodes) == 30
    movements = [n for n in model.children(g, None) if n.level == "movement"]
    assert [m.title for m in movements] == ["The Lamplighter Leaves", "The Crossing", "The Return"]
    assert [_titles(g, m.id) for m in movements] == [
        ["Opening scene", "Harbour", "Dock"], ["Crossing", "ferry pairs"], ["Kiln"]]
    opening = _node(g, "Opening scene")
    assert _titles(g, opening.id) == [
        "Trim the lamp", "Count the boats", "Hear the bell", "Pocket the key"]
    trim = _node(g, "Trim the lamp")
    assert _titles(g, trim.id) == ["01 trim the lamp"]
    assert _titles(g, _node(g, "Crossing").id) == ["Ferry bell", "Lantern handover"]
    assert sorted(g.unplaced) == sorted(
        n.id for n in g.nodes.values() if n.parent is None and n.level != "movement")
    assert report.unplaced == len(g.unplaced) == 2
    assert report.changed_originals == []


def test_originals_are_byte_identical_after_seed(tmp_path):
    root = _project(tmp_path)
    before = _hash_tree(root)
    seeder.seed(root, _cfg())
    seeder.seed(root, _cfg())
    assert _hash_tree(root) == before


def test_beat_text_is_copied_out_as_its_own_file(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    beat = _node(g, "Count the boats")
    assert _files(root, cfg, beat, "story") == ["count-the-boats.md"]
    text = _texts(root, cfg, beat, "story")[0]
    assert "four hulls where there should be five" in text
    assert "Trim the lamp" not in text and "Hear the bell" not in text
    original = (root / "wiki/story/opening-scene.md").read_bytes()
    (origin,) = beat.origins
    assert origin.file == "story/count-the-boats.md"
    assert origin.path == "wiki/story/opening-scene.md"
    assert origin.anchor.startswith("Beats")
    line = next(l for l in original.decode().splitlines() if "Count the boats" in l)
    assert origin.sha256 == hashlib.sha256(line.encode()).hexdigest()


def test_dialogue_section_is_copied_to_script(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    scene = _node(g, "Opening scene")
    script = "\n".join(_texts(root, cfg, scene, "script"))
    story = "\n".join(_texts(root, cfg, scene, "story"))
    assert "OLD TOM: Count again." in script
    assert "OLD TOM" not in story and "Four hulls" not in story
    assert "Trim the lamp" in story
    beat_script = "\n".join(_texts(root, cfg, _node(g, "Ferry bell"), "script"))
    assert "FERRYMAN: Twice means someone is waiting." in beat_script
    beat_story = "\n".join(_texts(root, cfg, _node(g, "Ferry bell"), "story"))
    assert "FERRYMAN" not in beat_story and "The bell sounds twice" in beat_story
    assert any(o.path == "wiki/story/opening-scene.md" and o.file.startswith("script/")
               for o in scene.origins)


def test_lettered_prompt_is_a_sibling_shot(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    plain, lettered = _node(g, "02 ferry bell"), _node(g, "02a ferry bell wide")
    assert plain.level == lettered.level == "shot"
    assert plain.parent == lettered.parent == _node(g, "Ferry bell").id
    assert lettered.order == plain.order + 1
    assert _files(root, cfg, lettered, "images") == ["02a-ferry-bell-wide.txt"]
    assert not [n for n in g.nodes.values() if n.level == "angle"]


def test_stated_alternatives_become_a_group(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    assert len(g.alternates) == 1
    group = g.alternates[0]
    assert [g.nodes[m].title for m in group.members] == ["A — Lantern lit", "B — Lantern dark"]
    assert group.chosen is None
    assert len({g.nodes[m].parent for m in group.members}) == 1


def test_duplicate_prompt_is_copied_once(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    shot = _node(g, "2 — Midpoint of the river")
    texts = _texts(root, cfg, shot, "images")
    assert len(texts) == 2
    assert sum("Two boats side by side" in t for t in texts) == 1
    assert report.duplicates_skipped == 1


def test_images_are_not_seeded(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    assert (root / "art/lamp.png").exists()
    copied = [p for p in (root / STORE).rglob("*") if p.is_file()]
    assert not [p for p in copied if p.suffix.lower() in (".png", ".jpg", ".jpeg")]
    assert all(o.path.endswith((".md", ".txt")) for n in g.nodes.values() for o in n.origins)
    every = seeder.seed(root, _cfg(shots=["art/*", "wiki/story/prompts/*"]))
    assert every.created == 0 and every.copied == 0


def test_reseed_only_adds_unplaced_and_keeps_owner_edits(tmp_path):
    root, cfg, first, g1 = _seeded(tmp_path)
    crossing, ferry = _node(g1, "Crossing"), _node(g1, "Ferry bell")
    store.apply(root, cfg, [
        {"op": "rename_node", "id": crossing.id, "title": "River Crossing"},
        {"op": "set_state", "id": ferry.id, "state": "owner-established"},
        {"op": "move_node", "id": ferry.id, "parent": _node(g1, "Kiln").id, "order": 0},
    ], actor="owner" )
    (root / PROMPTS / "04-new-lamp.txt").write_text("A new lamp prompt. --ar 16:9\n")
    outline = root / "wiki/story/outline.md"
    outline.write_text(outline.read_text().replace("Proposed; may be cut", "Historical; cut"))
    before = store.load(root, cfg)
    report = seeder.seed(root, cfg)
    after = store.load(root, cfg)
    assert report.created == 1 and report.copied == 1
    assert after_revision(root, cfg) == before.revision + 1
    new = [n for n in after.nodes.values() if n.id not in before.nodes]
    assert len(new) == 1 and new[0].level == "shot" and new[0].parent is None
    assert new[0].id in after.unplaced and new[0].state == "proposed"
    assert after.nodes[crossing.id].title == "River Crossing"
    assert after.nodes[ferry.id].state == "owner-established"
    assert after.nodes[ferry.id].parent == _node(g1, "Kiln").id
    for nid, node in before.nodes.items():
        kept = after.nodes[nid]
        assert (kept.title, kept.parent, kept.order, kept.state, kept.folder) == (
            node.title, node.parent, node.order, node.state, node.folder)
    assert after.nodes[_node(g1, "The Crossing").id].wiki_state == "historical"
    assert after.nodes[_node(g1, "The Crossing").id].state == "proposed"
    assert after.links == before.links and after.alternates == before.alternates
    again = seeder.seed(root, cfg)
    assert again.created == 0 and again.copied == 0


def test_store_is_excluded_from_globs(tmp_path):
    root = _project(tmp_path)
    cfg = Config(data={"story_graph": {"store": STORE, "seed": {"scenes": ["**/README.md"]}}})
    first = seeder.seed(root, cfg)
    g = store.load(root, cfg)
    assert sorted(n.title for n in g.nodes.values()) == [
        "Crossing", "Dock", "Harbour", "Kiln"]
    assert first.created == 4
    assert not any(o.path.startswith(("vizzer/", STORE)) for n in g.nodes.values()
                   for o in n.origins)
    assert any((root / STORE).rglob("README.md"))
    again = seeder.seed(root, cfg)
    assert again.created == 0
    assert sorted(n.title for n in store.load(root, cfg).nodes.values()) == [
        "Crossing", "Dock", "Harbour", "Kiln"]


def test_changed_original_is_flagged_and_pull_adds_a_file(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    assert seeder.changed_originals(root, cfg) == []
    target = root / "wiki/story/sections/harbour/README.md"
    target.write_text(target.read_text() + "\nA gull lands on the rail.\n")
    changed = seeder.changed_originals(root, cfg)
    harbour = _node(g, "Harbour")
    assert changed == [{"node": harbour.id, "file": "story/README.md",
                        "path": "wiki/story/sections/harbour/README.md"}]
    assert seeder.seed(root, cfg).changed_originals == ["wiki/story/sections/harbour/README.md"]
    before = _hash_tree(root)
    pulled = seeder.pull_original(root, cfg, harbour.id, "story/README.md")
    assert pulled.parent == store.node_dir(root, cfg, harbour) / "story"
    assert pulled.name.startswith("README.updated-") and pulled.name.endswith(".md")
    assert "A gull lands on the rail." in pulled.read_text()
    old = store.node_dir(root, cfg, harbour) / "story" / "README.md"
    assert "gull" not in old.read_text()
    assert _hash_tree(root) == before
    second = seeder.seed(root, cfg)
    assert second.created == 0 and second.changed_originals == []
    assert seeder.pull_original(root, cfg, harbour.id, "story/README.md") is None
    target.write_text(target.read_text() + "\nMore.\n")
    assert [c["path"] for c in seeder.changed_originals(root, cfg)] == [
        "wiki/story/sections/harbour/README.md"]
    again = seeder.pull_original(root, cfg, harbour.id, "story/README.md")
    assert again != pulled and pulled.exists() and again.exists()
    assert seeder.changed_originals(root, cfg) == []


def test_orphan_shot_gets_placeholder_parents(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    toll = _node(g, "03 toll gate")
    beat = g.nodes[toll.parent]
    scene = g.nodes[beat.parent]
    assert (beat.title, beat.level, beat.state) == ("Numbered prompts", "beat", "proposed")
    assert (scene.title, scene.level, scene.state, scene.parent) == (
        "Numbered prompts", "scene", "proposed", None)
    assert scene.id in g.unplaced
    assert report.placeholders == ["Numbered prompts", "crossing package", "ferry pairs"]
    matched = g.nodes[_node(g, "02 ferry bell").parent]
    assert matched.title == "Ferry bell" and matched.parent == _node(g, "Crossing").id
    pairs = g.nodes[_node(g, "A — Lantern lit").parent]
    assert (pairs.title, g.nodes[pairs.parent].title) == ("ferry pairs", "ferry pairs")
    assert g.nodes[pairs.parent].parent == _node(g, "The Crossing").id


def test_dry_run_writes_nothing(tmp_path):
    root = _project(tmp_path)
    cfg = _cfg()
    before = _hash_tree(root, skip="\0")
    report = seeder.seed(root, cfg, dry_run=True)
    assert not (root / STORE).exists()
    assert _hash_tree(root, skip="\0") == before
    assert sorted(p.name for p in root.iterdir()) == sorted(p.name for p in FIXTURE.iterdir())
    for needle in ("The Lamplighter Leaves", "Trim the lamp", "01 trim the lamp",
                   "Numbered prompts", "Lantern dark"):
        assert needle in report.tree
    real = seeder.seed(_project(tmp_path, "other"), cfg)
    assert (report.created, report.copied, report.duplicates_skipped, report.unplaced) == (
        real.created, real.copied, real.duplicates_skipped, real.unplaced)
    assert report.placeholders == real.placeholders
    seeder.seed(root, cfg)
    raw = (root / STORE / "graph.json").read_bytes()
    snapshot = _hash_tree(root, skip="\0")
    (root / PROMPTS / "05-more.txt").write_text("More.\n")
    snapshot = _hash_tree(root, skip="\0")
    planned = seeder.seed(root, cfg, dry_run=True)
    assert planned.created == 1
    assert (root / STORE / "graph.json").read_bytes() == raw
    assert _hash_tree(root, skip="\0") == snapshot


def test_beats_from_subheadings(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    crossing = _node(g, "Crossing")
    beats = model.children(g, crossing.id)
    assert [b.title for b in beats] == ["Ferry bell", "Lantern handover"]
    assert all(b.level == "beat" and b.parent == crossing.id for b in beats)
    handover = beats[1]
    assert _files(root, cfg, handover, "story") == ["lantern-handover.md"]
    assert "passes the lantern across the gap" in _texts(root, cfg, handover, "story")[0]
    assert _files(root, cfg, handover, "script") == []
    assert beats[0].origins[0].anchor == "Beats > Ferry bell"


def test_numbered_package_seeds_one_shot_per_section(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    one, two = _node(g, "1 — Boarding the ferry"), _node(g, "2 — Midpoint of the river")
    assert one.parent == two.parent
    holder = g.nodes[one.parent]
    assert holder.title == "crossing package" and g.nodes[holder.parent].title == "crossing package"
    assert two.order == one.order + 1
    assert _files(root, cfg, one, "images") == ["graphic-novel-page-prompt.txt", "storyboard-prompt.txt"]
    first = "\n".join(_texts(root, cfg, one, "images"))
    assert "Mara steps onto a ferry plank" in first and "Four panels" in first
    assert "Two boats side by side" not in first
    assert "Five panels following the lantern" in "\n".join(_texts(root, cfg, two, "images"))
    assert {o.anchor for o in one.origins} == {"1 — Boarding the ferry"}
    assert {o.path for o in one.origins} == {PROMPTS + "/crossing-package.md"}
    assert not [n for n in g.nodes.values() if n.title.startswith("crossing-package")]


def test_seeded_state_is_proposed_with_wiki_state(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    assert {n.state for n in g.nodes.values()} == {"proposed"}
    assert _node(g, "The Lamplighter Leaves").wiki_state == "owner-established"
    assert _node(g, "The Crossing").wiki_state == "proposed"
    assert _node(g, "The Return").wiki_state == "historical"
    assert _node(g, "Opening scene").wiki_state == "owner-established"
    assert _node(g, "Harbour").wiki_state == "proposed"
    assert _node(g, "Kiln").wiki_state == "open"
    assert _node(g, "Count the boats").wiki_state is None
    assert _node(g, "01 trim the lamp").wiki_state is None


def after_revision(root, cfg):
    return store.load(root, cfg).revision


def _run(*argv):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = main(list(argv))
    return code, out.getvalue(), err.getvalue()


def test_seed_cli_dry_run_prints_tree(tmp_path):
    root = _project(tmp_path)
    code, out, err = _run("story", "seed", "--root", str(root), "--dry-run")
    assert (code, err) == (0, "")
    assert "The Lamplighter Leaves" in out and "Trim the lamp" in out
    assert out.rstrip().endswith("dry run: nothing written")
    assert not (root / STORE).exists()
    code, out, err = _run("story", "seed", "--root", str(root))
    assert (code, err) == (0, "")
    assert "created 30" in out and "dry run" not in out
    assert (root / STORE / "graph.json").exists()


def test_seed_is_one_revision_and_one_undo_reverts_it(tmp_path):
    root, cfg = _project(tmp_path), _cfg()
    seeder.seed(root, cfg)
    g = store.load(root, cfg)
    assert g.revision == 1 and len(g.nodes) == 30
    assert any(n.origins for n in g.nodes.values())
    store.undo(root, cfg)
    assert store.load(root, cfg).nodes == {}


def test_unlinked_pages_follow_the_page_that_links_them(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    dock, harbour = _node(g, "Dock"), _node(g, "Harbour")
    assert dock.parent == harbour.parent == _node(g, "The Lamplighter Leaves").id
    assert dock.id not in g.unplaced
    pairs_scene = [n for n in g.nodes.values() if n.title == "ferry pairs" and n.level == "scene"][0]
    assert pairs_scene.parent == _node(g, "The Crossing").id and pairs_scene.id not in g.unplaced
    still = [n.title for n in g.nodes.values() if n.id in g.unplaced]
    assert sorted(still) == ["Numbered prompts", "crossing package"]


def test_copy_failure_is_reported_and_graph_is_kept(tmp_path):
    root, cfg = _project(tmp_path), _cfg()
    real, calls = seeder._write, []

    def flaky(folder, name, data):
        calls.append(name)
        if len(calls) == 3:
            raise OSError("disk full")
        return real(folder, name, data)

    seeder._write = flaky
    try:
        report = seeder.seed(root, cfg)
    finally:
        seeder._write = real
    assert len(report.copy_errors) == 1 and "disk full" in report.copy_errors[0]
    assert len(store.load(root, cfg).nodes) == 30


# ----------------------------------------------------------------- review round 1

def _scene_page(root, rel, text, data=None):
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    if data is None:
        path.write_text(text, encoding="utf-8")
    else:
        path.write_bytes(data)
    return path


def test_unreadable_and_junk_files_are_skipped_and_reported(tmp_path):
    root, cfg = _project(tmp_path), _cfg()
    _scene_page(root, "wiki/story/sections/bad/README.md", "", data=b"# Bad\n\xff\xfe not utf-8\n")
    _scene_page(root, "wiki/story/sections/locked/README.md", "# Locked\n")
    (root / "wiki/story/sections/locked/README.md").chmod(0)
    _scene_page(root, "wiki/story/prompts/._04-ghost.txt", "ghost\n")
    _scene_page(root, "wiki/story/prompts/.DS_Store", "x")
    try:
        report = seeder.seed(root, cfg)
    finally:
        (root / "wiki/story/sections/locked/README.md").chmod(0o644)
    titles = [n.title for n in store.load(root, cfg).nodes.values()]
    assert "Bad" not in titles and "Junk" not in titles and "ghost" not in "".join(titles)
    paths = " ".join(report.skipped)
    assert "wiki/story/sections/bad/README.md" in paths and "UTF-8" in paths
    if os.geteuid() != 0:
        assert "wiki/story/sections/locked/README.md" in paths
    assert "._" not in paths and "DS_Store" not in paths
    code, out, err = _run("story", "seed", "--root", str(root), "--dry-run")
    assert code == 0 and "skipped: wiki/story/sections/bad/README.md" in out


def test_script_only_page_still_records_its_unit_key(tmp_path):
    root, cfg = _project(tmp_path), _cfg()
    _scene_page(root, "wiki/story/sections/kiln/README.md", "# Script notes\n\nOLD TOM: Count again.\n")
    seeder.seed(root, cfg)
    before = len(store.load(root, cfg).nodes)
    node = _node(store.load(root, cfg), "Script notes")
    assert ("wiki/story/sections/kiln/README.md", "") in {(o.path, o.anchor) for o in node.origins}
    for _ in range(2):
        assert seeder.seed(root, cfg).created == 0
    assert len(store.load(root, cfg).nodes) == before


def _dup_heading_package(root):
    pk = root / PROMPTS / "crossing-package.md"
    pk.write_text(pk.read_text() + "\n## 2 — Midpoint of the river\n\n**Alt**\n\n```\n"
                  "Storyboard other. --ar 16:9\n```\n")


def test_duplicate_section_headings_have_distinct_origin_anchors(tmp_path):
    root, cfg = _project(tmp_path), _cfg()
    _dup_heading_package(root)
    seeder.seed(root, cfg)
    g = store.load(root, cfg)
    pair = [n for n in g.nodes.values() if n.title.startswith("2 —")]
    assert len(pair) == 2
    anchors = [{o.anchor for o in n.origins} for n in pair]
    assert anchors[0].isdisjoint(anchors[1])
    assert all(len(a) == 1 for a in anchors)
    n = len(g.nodes)
    for _ in range(2):
        assert seeder.seed(root, cfg).created == 0
    assert len(store.load(root, cfg).nodes) == n
    second = [x for x in pair if "Storyboard other" in
              "\n".join(_texts(root, cfg, x, "images"))][0]
    target = root / PROMPTS / "crossing-package.md"
    target.write_text(target.read_text().replace("Storyboard other.", "Storyboard changed."))
    flagged = seeder.changed_originals(root, cfg)
    assert {f["node"] for f in flagged} == {second.id}
    pulled = seeder.pull_original(root, cfg, second.id, next(
        f["file"] for f in flagged if f["file"].startswith("images/")))
    assert "Storyboard changed." in pulled.read_text()


def test_invariants_after_seed_and_two_reseeds(tmp_path):
    root, cfg = _project(tmp_path), _cfg()
    _dup_heading_package(root)
    _scene_page(root, "wiki/story/sections/kiln/README.md", "# Script notes\n\nOLD TOM: Count again.\n")
    seeder.seed(root, cfg)
    first = store.load(root, cfg)
    for _ in range(2):
        seeder.seed(root, cfg)
    g = store.load(root, cfg)
    assert len(g.nodes) == len(first.nodes) and model.validate(g) == []
    owner = {}
    for n in g.nodes.values():
        for o in n.origins:
            assert owner.setdefault((o.path, o.anchor), n.id) == n.id, (o.path, o.anchor)
    for n in g.nodes.values():
        for o in n.origins:
            assert (store.node_dir(root, cfg, n) / o.file).is_file()


def test_every_source_line_is_copied_into_some_node(tmp_path):
    root = _project(tmp_path)
    pk = root / PROMPTS / "crossing-package.md"
    pk.write_text(pk.read_text().replace("**Storyboard prompt**",
                  "Paste this with the lamp reference attached and keep the ferryman out of frame:", 1))
    outline = root / "wiki/story/outline.md"
    outline.write_text(outline.read_text().replace(
        "## Proposed audience assembly", "UNIQUE-PARA-UNDER-TABLE: movement two is told in flashback.\n\n"
        "## Proposed audience assembly") + "\n### Movement 1 notes\n\nUNIQUE-OUTLINE-NOTE end of file.\n")
    _scene_page(root, "wiki/story/extra.md",
                "# Extra\n\nINTRO-TEXT-UNIQUE before.\n\n## Beats\n\n- First beat: one\n- Second beat: two\n\n"
                "## Aftermath\n\nAFTERMATH-UNIQUE text.\n")
    for d in ("a", "b"):
        _scene_page(root, f"wiki/story/prompts/{d}/pkg.md",
                    f"# Pkg {d}\n\nPREAMBLE-{d}\n\n## 1 — Shot {d}\n\n```\nprompt {d}\n```\n")
    cfg = _cfg(beats=SEED["beats"] + ["wiki/story/extra.md#Beats"],
               shots=["wiki/story/prompts/*", "wiki/story/prompts/*/pkg.md"])
    seeder.seed(root, cfg)
    blob = "\n".join(p.read_text(encoding="utf-8")
                     for p in (root / STORE / "nodes").rglob("*") if p.is_file())
    fence = re.compile(r"^\s*(```|~~~)")
    heading = re.compile(r"^## (\d+|[A-Z]) — ")
    lost = []
    for src in sorted((root / "wiki/story").rglob("*")):
        if not src.is_file():
            continue
        lines = src.read_text(encoding="utf-8").splitlines()
        package = src.suffix == ".md" and "prompts" in src.parts
        for line in lines:
            text = line.strip()
            if not text or fence.match(line) or text.startswith("|") or (package and heading.match(line)):
                continue
            if text not in blob:
                lost.append((src.name, text))
    assert lost == []


def test_reseed_heals_a_missing_copy_and_counts_written_files(tmp_path):
    root, cfg, first, g = _seeded(tmp_path)
    node = _node(g, "Count the boats")
    gone = store.node_dir(root, cfg, node) / "story" / "count-the-boats.md"
    gone.unlink()
    report = seeder.seed(root, cfg)
    assert gone.is_file() and report.created == 0 and report.copied == 1
    assert seeder.seed(root, cfg).copied == 0
    gone.unlink()
    page = root / "wiki/story/opening-scene.md"
    page.write_text(page.read_text().replace("four hulls", "three hulls"))
    report = seeder.seed(root, cfg)
    assert not gone.exists() and report.copied == 0
    assert "wiki/story/opening-scene.md" in report.changed_originals


def test_first_seed_means_no_seeded_origin_yet(tmp_path):
    root, cfg = _project(tmp_path), _cfg()
    store.apply(root, cfg, [{"op": "add_node", "level": "movement", "title": "Mine", "parent": None}],
                actor="owner")
    report = seeder.seed(root, cfg)
    g = store.load(root, cfg)
    assert report.created == 30 and report.unplaced == 2 and len(g.unplaced) == 2
    assert _titles(g, _node(g, "The Crossing").id) == ["Crossing", "ferry pairs"]


def test_wiki_state_comes_only_from_explicit_markers(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    assert "gate open" in (root / "wiki/story/opening-scene.md").read_text()
    assert _node(g, "Pocket the key").wiki_state is None
    assert _node(g, "The Lamplighter Leaves").wiki_state == "owner-established"
    page = _scene_page(root, "wiki/story/sections/dock/README.md",
                       "# Dock\n\nMara left the gate open and walked on.\n")
    seeder.seed(root, cfg)
    assert _node(store.load(root, cfg), "Dock").wiki_state is None
    page.write_text("# Dock\n\n**Status:** Historical\n\nMara left the gate open.\n")
    seeder.seed(root, cfg)
    assert _node(store.load(root, cfg), "Dock").wiki_state == "historical"
    outline = root / "wiki/story/outline.md"
    outline.write_text(outline.read_text().replace("| Historical backstory, told later |",
                                                   "| Backstory; the gate stays open |"))
    seeder.seed(root, cfg)
    assert _node(store.load(root, cfg), "The Return").wiki_state is None
    outline.write_text(outline.read_text().replace("| Backstory; the gate stays open |",
                                                   "| Open; the gate stays open |"))
    seeder.seed(root, cfg)
    assert _node(store.load(root, cfg), "The Return").wiki_state == "open"


def test_unit_hash_covers_only_its_section(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    one, two = _node(g, "1 — Boarding the ferry"), _node(g, "2 — Midpoint of the river")
    pk = root / PROMPTS / "crossing-package.md"
    section = pk.read_text().split("## 2 — ")[1]
    assert one.origins[0].sha256 != hashlib.sha256(pk.read_bytes()).hexdigest()
    pk.write_text(pk.read_text().replace("Five panels following", "Six panels following"))
    flagged = seeder.changed_originals(root, cfg)
    assert {c["node"] for c in flagged} == {two.id}
    before = sorted((store.node_dir(root, cfg, one) / "images").iterdir())
    assert seeder.pull_original(root, cfg, one.id, "images/storyboard-prompt.txt") is None
    assert sorted((store.node_dir(root, cfg, one) / "images").iterdir()) == before
    pulled = seeder.pull_original(root, cfg, two.id, "images/graphic-novel-page-prompt.txt")
    assert "Six panels" in pulled.read_text()
    assert seeder.changed_originals(root, cfg) == [
        c for c in seeder.changed_originals(root, cfg) if c["node"] == two.id]


def test_spec_paths_are_normalised_and_confined(tmp_path):
    root = _project(tmp_path)
    spec = "./wiki//STORY/Outline.MD#Causal chronology — what happens in the world"
    report = seeder.seed(root, _cfg(movements=spec))
    g = store.load(root, _cfg())
    assert [n.title for n in g.nodes.values() if n.level == "movement"] == [
        "The Lamplighter Leaves", "The Crossing", "The Return"]
    assert all(o.path == "wiki/story/outline.md" for n in g.nodes.values() for o in n.origins
               if n.level == "movement")
    outside = tmp_path / "outside.md"
    outside.write_text("# Out\n\n| # | Name |\n|---|---|\n| 1 | Secret movement |\n")
    other = tmp_path / "second"
    shutil.copytree(FIXTURE, other)
    linked = tmp_path / "outdir"
    linked.mkdir()
    (linked / "o.md").write_text("# Out\n\n| # | Name |\n|---|---|\n| 1 | Linked movement |\n")
    os.symlink(linked, other / "wiki" / "linked")
    for spec in ("../outside.md#Out", "wiki/linked/o.md#Out"):
        cfg = _cfg(movements=spec, scenes=[], beats=[], shots=[])
        rep = seeder.seed(other, cfg)
        assert rep.created == 0 and any(spec.split("#")[0] in line for line in rep.skipped), rep.skipped
    assert not (other / STORE / "graph.json").exists()


def test_titles_keep_underscores_and_asterisks_that_are_not_emphasis(tmp_path):
    assert seeder._title("seed_titan flyover (street_truck)", "x") == "seed_titan flyover (street_truck)"
    assert seeder._title("**Bold** move", "x") == "Bold move"
    assert seeder._title("**Heilo_draft** hover: x", "x") == "Heilo_draft hover"
    assert seeder._plain("2 * 3 = 6 and a*b") == "2 * 3 = 6 and a*b"
    assert seeder._plain("_leaning_ and snake_case") == "leaning and snake_case"
    root = _project(tmp_path)
    pk = root / PROMPTS / "crossing-package.md"
    pk.write_text(pk.read_text().replace("## 2 — Midpoint of the river",
                                         "## 2 — seed_titan flyover (street_truck)"))
    seeder.seed(root, _cfg())
    assert "2 — seed_titan flyover (street_truck)" in [
        n.title for n in store.load(root, _cfg()).nodes.values()]


def test_bom_link_case_and_percent_encoding_and_linear_regexes(tmp_path):
    root, cfg = _project(tmp_path), _cfg()
    dock = root / "wiki/story/sections/dock/README.md"
    dock.write_bytes(b"\xef\xbb\xbf" + dock.read_bytes())
    _scene_page(root, "wiki/story/sections/tide pool/README.md", "# Tide pool\n\nStatus: open\n")
    outline = root / "wiki/story/outline.md"
    outline.write_text(outline.read_text()
                       .replace("sections/kiln/README.md", "Sections/KILN/readme.MD")
                       .replace("[Harbour](sections/harbour/README.md)",
                                "[Harbour](sections/harbour/README.md), "
                                "[Pool](sections/tide%20pool/README.md)"))
    seeder.seed(root, cfg)
    g = store.load(root, cfg)
    assert _node(g, "Dock").parent == _node(g, "The Lamplighter Leaves").id
    assert _node(g, "Tide pool").parent == _node(g, "The Lamplighter Leaves").id
    assert _node(g, "Kiln").parent == _node(g, "The Return").id
    for text in ("[" * 40000, "[a](" * 10000, "](" * 20000, "*" * 40000, "_" * 40000):
        start = time.time()
        seeder._links(text, "a.md")
        seeder._plain(text)
        assert time.time() - start < 0.5, text[:4]


def test_beats_page_that_is_not_a_scene_is_copied_whole_into_a_placeholder_scene(tmp_path):
    root = _project(tmp_path)
    _scene_page(root, "wiki/story/loose-beats.md",
                "# Loose\n\n## Beats\n\nIntro before the first beat.\n\n### One\n\nFirst.\n\n"
                "### Dialogue\n\nMARA: Between beats.\n\n### Two\n\nSecond.\n\n## Aftermath\n\nAFTER-TEXT.\n")
    cfg = _cfg(movements=None, scenes=[], beats=["wiki/story/loose-beats.md#Beats",
                                                  "wiki/story/loose-beats.md#Aftermath"], shots=[])
    report = seeder.seed(root, cfg)
    g = store.load(root, cfg)
    scene = g.nodes[_node(g, "One").parent]
    assert (scene.title, scene.level) == ("Loose", "scene") and report.placeholders == ["Loose"]
    assert g.nodes[_node(g, "Two").parent] is scene or _node(g, "Two").parent == scene.id
    story = "\n".join(_texts(root, cfg, scene, "story"))
    script = "\n".join(_texts(root, cfg, scene, "script"))
    assert "Intro before the first beat." in story and "AFTER-TEXT." in story
    assert "MARA: Between beats." in script
    assert len([n for n in g.nodes.values() if n.level == "scene"]) == 1
    assert seeder.seed(root, cfg).created == 0


def test_crossing_scene_keeps_text_between_beats_and_dialogue_between_beats(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    scene = _node(g, "Crossing")
    assert "The ferry runs only at dusk." in "\n".join(_texts(root, cfg, scene, "story"))
    assert "MARA: Pass it across." in "\n".join(_texts(root, cfg, scene, "script"))


def test_section_prose_is_copied_to_the_shot_story(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    shot = _node(g, "1 — Boarding the ferry")
    assert "Keep the fog low" in "\n".join(_texts(root, cfg, shot, "story"))
    holder = g.nodes[g.nodes[shot.parent].parent]
    assert "Prompts for the crossing sequence." in "\n".join(_texts(root, cfg, holder, "story"))


def test_missing_copies_are_only_reported_unless_the_node_has_none_left(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    node = _node(g, "Opening scene")
    d = store.node_dir(root, cfg, node)
    os.rename(d / "story/opening-scene.md", d / "story/my-edited-scene.md")
    before = sorted(p.relative_to(d).as_posix() for p in d.rglob("*") if p.is_file())
    report = seeder.seed(root, cfg)
    assert report.copied == 0 and report.restored == []
    assert f"missing copy (not restored): {node.id} story/opening-scene.md" in report.missing
    assert sorted(p.relative_to(d).as_posix() for p in d.rglob("*") if p.is_file()) == before
    code, out, err = _run("story", "seed", "--root", str(root))
    assert code == 0 and "missing copy (not restored):" in out and "restored:" not in out
    code, out, err = _run("story", "seed", "--root", str(root), "--heal")
    assert code == 0 and f"restored: {node.id} story/opening-scene.md" in out
    assert (d / "story/opening-scene.md").is_file() and (d / "story/my-edited-scene.md").is_file()
    assert seeder.seed(root, cfg).missing == []


def test_a_node_whose_files_were_all_renamed_is_not_healed(tmp_path):
    root, cfg, report, g = _seeded(tmp_path)
    node = _node(g, "Opening scene")
    d = store.node_dir(root, cfg, node)
    os.rename(d / "story/opening-scene.md", d / "story/mine.md")
    for p in list((d / "script").iterdir()):
        os.rename(p, d / "notes" / p.name)
    before = sorted(p.relative_to(d).as_posix() for p in d.rglob("*") if p.is_file())
    report = seeder.seed(root, cfg)
    assert report.copied == 0 and report.restored == []
    assert any(f"{node.id} story/opening-scene.md" in line for line in report.missing)
    assert sorted(p.relative_to(d).as_posix() for p in d.rglob("*") if p.is_file()) == before
    for p in d.rglob("*"):
        if p.is_file():
            p.unlink()
    assert seeder.seed(root, cfg).copied == 2


def test_a_write_that_fails_partway_leaves_no_file_behind(tmp_path):
    folder = tmp_path / "node"
    folder.mkdir()
    (folder / "keep.txt").write_text("x")
    real = os.fsync

    def boom(fd):
        raise OSError("interrupted")

    os.fsync = boom
    try:
        try:
            seeder._write(folder, "a.md", b"data")
            raise AssertionError("write should have failed")
        except OSError as exc:
            assert "interrupted" in str(exc)
    finally:
        os.fsync = real
    assert [p.name for p in folder.iterdir()] == ["keep.txt"]
    assert seeder._write(folder, "a.md", b"data") == "a.md"
    assert seeder._write(folder, "a.md", b"more") == "a-2.md"
    assert sorted(p.name for p in folder.iterdir()) == ["a-2.md", "a.md", "keep.txt"]
    assert (folder / "a.md").stat().st_mode & 0o777 == 0o644


def test_prompt_labels_outline_notes_and_same_stem_packages(tmp_path):
    root = _project(tmp_path)
    for d in ("a", "b"):
        _scene_page(root, f"wiki/story/prompts/{d}/pkg.md",
                    f"# Pkg {d}\n\nPREAMBLE-{d}\n\n## 1 — Shot {d}\n\n```\nprompt {d}\n```\n")
    cfg = _cfg(shots=["wiki/story/prompts/*", "wiki/story/prompts/*/pkg.md"])
    seeder.seed(root, cfg)
    g = store.load(root, cfg)
    shot = _node(g, "1 — Boarding the ferry")
    labels = "\n".join(_texts(root, cfg, shot, "notes"))
    assert "storyboard-prompt.txt: **Storyboard prompt**" in labels
    assert "graphic-novel-page-prompt.txt: **Graphic-novel page prompt**" in labels
    first = _node(g, "The Lamplighter Leaves")
    note = "\n".join(_texts(root, cfg, first, "notes"))
    assert "# Lantern Road outline" in note and "Fictional test project" in note
    last = _node(g, "The Return")
    assert "Proposed audience assembly" in "\n".join(_texts(root, cfg, last, "notes"))
    scenes = [n for n in g.nodes.values() if n.title == "pkg" and n.level == "scene"]
    assert len(scenes) == 2
    for letter in "ab":
        shot_b = _node(g, f"1 — Shot {letter}")
        holder = g.nodes[g.nodes[shot_b.parent].parent]
        assert f"PREAMBLE-{letter}" in "\n".join(_texts(root, cfg, holder, "story"))
        other = "b" if letter == "a" else "a"
        assert f"PREAMBLE-{other}" not in "\n".join(_texts(root, cfg, holder, "story"))


def test_unmatched_patterns_are_listed_and_globs_use_the_real_case(tmp_path):
    root = _project(tmp_path)
    cfg = _cfg(scenes=["Wiki/Story/opening-scene.md", "wiki/story/sectionz/*/README.md",
                       "wiki/STORY/sections/*/readme.md"])
    report = seeder.seed(root, cfg)
    assert "pattern matched no files: wiki/story/sectionz/*/README.md" in report.skipped
    assert not any("opening-scene" in line or "STORY/sections" in line for line in report.skipped)
    g = store.load(root, cfg)
    assert _node(g, "Opening scene").origins[0].path == "wiki/story/opening-scene.md"
    assert {"Harbour", "Crossing", "Kiln", "Dock"} <= {n.title for n in g.nodes.values()}


def test_wiki_state_must_be_the_first_word_after_the_marker(tmp_path):
    root, cfg = _project(tmp_path), _cfg()
    page = root / "wiki/story/sections/dock/README.md"
    for text, want in (("# Dock\n\nStatus: not yet open to change.\n", None),
                       ("# Dock\n\nState: the quay at dusk, open water.\n", None),
                       ("# Dock\n\n**Status:** Proposed; maybe open\n", "proposed"),
                       ("# Dock\n\nSTATUS: Owner established\n", "owner-established"),
                       ("# Dock\n\nStatus: open\n", "open")):
        page.write_text(text)
        seeder.seed(root, cfg)
        assert _node(store.load(root, cfg), "Dock").wiki_state == want, text


def test_decomposed_unicode_links_and_paths_match(tmp_path):
    import unicodedata
    root, cfg = _project(tmp_path), _cfg()
    nfc, nfd = unicodedata.normalize("NFC", "Café"), unicodedata.normalize("NFD", "Café")
    assert nfc != nfd
    _scene_page(root, f"wiki/story/sections/{nfd}/README.md", "# Cafe scene\n")
    outline = root / "wiki/story/outline.md"
    outline.write_text(outline.read_text().replace(
        "[Crossing](sections/crossing/)", f"[Crossing](sections/crossing/), [C](sections/{nfc}/README.md)"))
    seeder.seed(root, cfg)
    g = store.load(root, cfg)
    assert _node(g, "Cafe scene").parent == _node(g, "The Crossing").id


# ----------------------------------------------------------------------------- placement suggestions

FEED = "vizzer/active-work.json"
LEDGER = "vizzer/question-answers.json"
PAGE = "wiki/story/opening-scene.md"
PAGE_STORY = "doc:wiki/story/opening-scene"
UNPLACED_PROMPTS = ["03-toll-gate", "04-bell-far-out-on-the-water", "05-brass-key-from-the-lamp-base"]


def _story_ids(path):
    return PAGE_STORY if path == PAGE else None


def _feed_cfg(**seed):
    return Config(data={"story_graph": {"store": STORE, "seed": {**SEED, **seed}},
                        "activity": {"path": FEED}})


def _canonical(data):
    import json
    return (json.dumps(data, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def _write_feed(root, data):
    (root / FEED).write_bytes(_canonical(data))


def _read_feed(root):
    import json
    return json.loads((root / FEED).read_text(encoding="utf-8"))


def _asked(root):
    return [q for q in _read_feed(root)["questions"] if q["id"].startswith("question:sg-place-")]


def _other_entries():
    return {"schema": 1,
            "work": [{"storyId": "doc:wiki/story/outline", "agent": "codex", "task": "outline",
                      "state": "active", "completed": 1, "total": 2,
                      "updatedAt": "2026-11-28T01:02:03Z", "unknownKey": [3, {"b": 1, "a": 2}]}],
            "questions": [{"id": "question:other", "storyId": "doc:wiki/story/outline", "owner": "Ryder",
                           "prompt": "Keep me?", "options": [{"id": "y", "label": "Yes", "tradeoff": "t"},
                                                              {"id": "n", "label": "No", "tradeoff": "t"}],
                           "recommendation": {"optionId": "y", "rationale": "r"}, "falsifier": "f",
                           "evidence": ["a.md:1"], "extra": {"z": 1, "a": 2}}]}


def _seed_with_feed(tmp_path, feed=None):
    root, cfg = _project(tmp_path), _feed_cfg()
    _write_feed(root, feed or _other_entries())
    report = seeder.seed(root, cfg, story_ids=_story_ids)
    return root, cfg, report, store.load(root, cfg)


def _title_of(graph, node_id):
    return graph.nodes[node_id].title


def _node_of(question):
    return next(e[len("story-graph:"):] for e in question["evidence"] if e.startswith("story-graph:"))


def test_unplaced_numbered_prompts_get_one_question_each(tmp_path):
    from vizzer.model import owner_question_from_dict
    root, cfg, report, g = _seed_with_feed(tmp_path)
    questions = _asked(root)
    assert report.suggested == len(questions) == 3
    assert sorted(_title_of(g, _node_of(q)).replace(" ", "-") for q in questions) == sorted(UNPLACED_PROMPTS)
    assert len({q["id"] for q in questions}) == 3
    by_title = {_title_of(g, _node_of(q)): q for q in questions}
    q = by_title["04 bell far out on the water"]
    node = _node_of(q)
    assert q["id"] == f"question:sg-place-{node}"
    assert q["storyId"] == PAGE_STORY and q["owner"] == "Ryder"
    assert q["prompt"] == "Which beat does 04 bell far out on the water belong to?"
    assert q["falsifier"] == "The item's text describes a moment from a different beat."
    options = q["options"]
    assert options[-1] == {"id": "unplaced", "label": "Leave unplaced", "tradeoff": options[-1]["tradeoff"]}
    beats = options[:-1]
    assert all(o["id"].startswith("beat:") and g.nodes[o["id"][5:]].level == "beat" for o in beats)
    assert beats[0]["label"] == "Hear the bell" and "bell" in beats[0]["tradeoff"]
    assert q["recommendation"]["optionId"] == beats[0]["id"]
    assert q["recommendation"]["rationale"].startswith("Matched words: ") and "bell" in q["recommendation"]["rationale"]
    assert all(len(o["tradeoff"].split(": ", 1)[-1].split(", ")) <= 5 for o in options[:-1])
    assert f"{PAGE}#Hear the bell" in q["evidence"]
    assert "wiki/story/prompts/04-bell-far-out-on-the-water.txt" in q["evidence"]
    assert any(e.startswith("sha256:") and len(e) == 71 for e in q["evidence"])
    # the feed reader's own validation accepts it (storyId and option count included)
    owner_question_from_dict({
        "id": q["id"], "story_id": q["storyId"], "owner": q["owner"], "prompt": q["prompt"], "options": q["options"],
        "recommendation": {"option_id": q["recommendation"]["optionId"], "rationale": q["recommendation"]["rationale"]},
        "falsifier": q["falsifier"], "evidence": q["evidence"]})
    # suggest, never place: the items are exactly where they were
    assert sorted(g.unplaced) == sorted(n.id for n in g.nodes.values()
                                        if n.parent is None and n.level != "movement")
    placeholder = next(n for n in g.nodes.values() if n.level == "beat" and n.title == "Numbered prompts")
    assert {g.nodes[_node_of(x)].parent for x in questions} == {placeholder.id}
    # placed numbered prompts (01, 02, 02a) are not asked about
    assert not [x for x in questions if _title_of(g, _node_of(x)).startswith(("01", "02"))]
    # a re-seed neither duplicates nor rewrites
    before = (root / FEED).read_bytes()
    again = seeder.seed(root, cfg, story_ids=_story_ids)
    assert (root / FEED).read_bytes() == before and again.suggested == 3
    assert len(_asked(root)) == 3


def test_seed_keeps_other_feed_entries_byte_for_byte(tmp_path):
    other = _other_entries()
    root, cfg, report, g = _seed_with_feed(tmp_path, other)
    after = _read_feed(root)
    assert after["work"] == other["work"] and after["schema"] == 1
    assert after["questions"][0] == other["questions"][0]
    assert [q["id"] for q in after["questions"]][:1] == ["question:other"]
    # only the questions array grew: serialising the original questions back gives the old text
    expected = dict(other)
    expected["questions"] = after["questions"]
    assert (root / FEED).read_bytes() == _canonical(expected)
    # without [activity] path nothing is written and the seed still succeeds
    root2 = _project(tmp_path, "plain")
    quiet = seeder.seed(root2, _cfg(), story_ids=_story_ids)
    assert quiet.created == 30 and quiet.suggested == 0
    assert "suggestions need [activity] path" in quiet.suggestion_notes
    assert not (root2 / FEED).exists()
    # a feed that is not a schema-1 object is left alone
    root3, cfg3 = _project(tmp_path, "bad"), _feed_cfg()
    (root3 / FEED).write_text("[1, 2]", encoding="utf-8")
    seeder.seed(root3, cfg3, story_ids=_story_ids)
    assert (root3 / FEED).read_text(encoding="utf-8") == "[1, 2]"


def test_alignment_keeps_story_order(tmp_path):
    import collections
    from vizzer import story_graph_suggest as suggest
    doc = lambda text: collections.Counter(suggest.tokens(text))
    beats = [doc("harbour lamp quay"), doc("ferry bell water"), doc("brass key gate")]
    # the second prompt reads like the first beat, but it follows a prompt that reads like the last one
    items = [doc("brass key gate"), doc("harbour lamp quay"), doc("ferry bell water")]
    choice, scores = suggest.align(items, beats)
    assert choice == sorted(choice), choice
    assert max(range(3), key=lambda j: scores[1][j]) == 0 and choice[1] >= choice[0]
    # an item order that already follows the story is kept exactly
    ordered, _ = suggest.align([beats[0], beats[1], beats[2]], beats)
    assert ordered == [0, 1, 2]
    assert suggest.align([], beats)[0] == [] and suggest.align(items, [])[0] == []
    # through the seed: suggestions never run backwards along the prompt order
    root, cfg, report, g = _seed_with_feed(tmp_path)
    order = [t for t in UNPLACED_PROMPTS]
    asked = {_title_of(g, _node_of(q)).replace(" ", "-"): q for q in _asked(root)}
    beat_index = {n.id: n.order for n in g.nodes.values() if n.level == "beat" and n.parent == _node(g, "Opening scene").id}
    picks = [beat_index[asked[t]["recommendation"]["optionId"][5:]] for t in order]
    assert picks == sorted(picks), picks
    assert asked["04-bell-far-out-on-the-water"]["recommendation"]["optionId"] == \
        "beat:" + _node(g, "Hear the bell").id
    assert asked["05-brass-key-from-the-lamp-base"]["recommendation"]["optionId"] == \
        "beat:" + _node(g, "Pocket the key").id


def _answer_ledger(root, question, option_id, *, revision=1):
    import json
    from dataclasses import asdict
    from vizzer.model import owner_question_fingerprint, owner_question_from_dict
    snapshot = owner_question_from_dict({
        "id": question["id"], "story_id": question["storyId"], "owner": question["owner"],
        "prompt": question["prompt"], "options": question["options"],
        "recommendation": {"option_id": question["recommendation"]["optionId"],
                           "rationale": question["recommendation"]["rationale"]},
        "falsifier": question["falsifier"], "evidence": question["evidence"]})
    path = root / LEDGER
    ledger = json.loads(path.read_text()) if path.exists() else {"schema": 1, "revision": 0, "answers": []}
    ledger["answers"].append({
        "revision": len(ledger["answers"]) + 1, "questionId": snapshot.id, "question": asdict(snapshot),
        "fingerprint": owner_question_fingerprint(snapshot), "answeredAt": "2026-11-28T01:02:03Z",
        "answeredBy": "owner", "kind": "option", "optionId": option_id, "text": None})
    ledger["revision"] = len(ledger["answers"])
    path.write_text(json.dumps(ledger, indent=2), encoding="utf-8")


def test_reseed_does_not_repeat_an_answered_question(tmp_path):
    root, cfg, report, g = _seed_with_feed(tmp_path)
    questions = {_title_of(g, _node_of(q)): q for q in _asked(root)}
    answered = questions["03 toll gate"]
    _answer_ledger(root, answered, "unplaced")
    kept = _canonical(_read_feed(root))
    # the answered entry is never refreshed (that would change its fingerprint and reopen it) ...
    assert seeder.seed(root, cfg, story_ids=_story_ids).suggested == 3
    assert (root / FEED).read_bytes() == kept
    # ... and is not asked again even if its entry disappears from the feed
    feed = _read_feed(root)
    feed["questions"] = [q for q in feed["questions"] if q["id"] != answered["id"]]
    _write_feed(root, feed)
    again = seeder.seed(root, cfg, story_ids=_story_ids)
    assert answered["id"] not in [q["id"] for q in _asked(root)] and len(_asked(root)) == 2
    assert again.suggested == 2
    # the text changed: the same item is asked again, under the same id, with the new sha
    prompt = root / "wiki/story/prompts/03-toll-gate.txt"
    prompt.write_text(prompt.read_text() + " A second lantern hangs beside the first.\n")
    seeder.seed(root, cfg, story_ids=_story_ids)
    asked = {q["id"]: q for q in _asked(root)}
    assert len(asked) == 3 and answered["id"] in asked
    old_sha = [e for e in answered["evidence"] if e.startswith("sha256:")]
    new_sha = [e for e in asked[answered["id"]]["evidence"] if e.startswith("sha256:")]
    assert old_sha and new_sha and old_sha != new_sha


def test_open_question_is_refreshed_in_place_not_duplicated(tmp_path):
    root, cfg, report, g = _seed_with_feed(tmp_path)
    ids = [q["id"] for q in _read_feed(root)["questions"]]
    prompt = root / "wiki/story/prompts/05-brass-key-from-the-lamp-base.txt"
    prompt.write_text(prompt.read_text() + " The gate stays open.\n")
    seeder.seed(root, cfg, story_ids=_story_ids)
    assert [q["id"] for q in _read_feed(root)["questions"]] == ids


def _late_writer(root, counter):
    """What another feed writer does between our read and our replace."""
    def racing(feed):
        counter.append(1)
        data = _read_feed(root)
        late = dict(_other_entries()["questions"][0], id=f"question:late-{len(counter)}")
        data["questions"].append(late)
        feed.write_bytes(_canonical(data))
    return racing


def test_feed_write_survives_a_concurrent_writer(tmp_path, monkeypatch):
    from vizzer import story_graph_suggest as suggest
    root, cfg = _project(tmp_path), _feed_cfg()
    _write_feed(root, _other_entries())
    calls = []
    racing = _late_writer(root, calls)
    monkeypatch.setattr(suggest, "_before_swap", lambda feed: racing(feed) if len(calls) < 1 else None)
    report = seeder.seed(root, cfg, story_ids=_story_ids)
    ids = [q["id"] for q in _read_feed(root)["questions"]]
    assert "question:late-1" in ids and "question:other" in ids      # the other writer's entry survived
    assert len(_asked(root)) == 3 and report.suggested == 3           # and ours were merged on top of it


def test_feed_that_keeps_changing_is_left_untouched(tmp_path, monkeypatch):
    from vizzer import story_graph_suggest as suggest
    root, cfg = _project(tmp_path), _feed_cfg()
    _write_feed(root, _other_entries())
    calls = []
    monkeypatch.setattr(suggest, "_before_swap", _late_writer(root, calls))
    report = seeder.seed(root, cfg, story_ids=_story_ids)
    assert "activity feed kept changing; suggestions not written" in report.suggestion_notes
    assert len(calls) == suggest.SWAP_TRIES and _asked(root) == [] and report.suggested == 0

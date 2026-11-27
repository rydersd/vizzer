import json
import multiprocessing
import os
from pathlib import Path

import pytest

from vizzer import story_graph_store as store
from vizzer.config import Config
from vizzer.story_graph_model import validate
from vizzer.story_graph_store import (
    StoryGraphConflict, StoryGraphError, StoryGraphForbidden, apply, enabled,
    layout_report, load, node_dir, slug, store_dir, undo,
)

STORE = "Lantern Road - viz"


def _project(tmp_path, name=STORE):
    root = tmp_path / "project"
    root.mkdir(exist_ok=True)
    cfg = Config(data={"story_graph": {"store": name}})
    return root, cfg


def _add(level, title, parent=None, **kw):
    return {"op": "add_node", "level": level, "title": title, "parent": parent, **kw}


def _graph_bytes(root, cfg):
    return (store_dir(root, cfg) / "graph.json").read_bytes()


def _tree(root, cfg):
    """n0001 movement, n0002 scene, n0003 beat."""
    return apply(root, cfg, [_add("movement", "Act One"), _add("scene", "Arrival", "n0001"),
                             _add("beat", "The lamp", "n0002")], actor="agent")


def _siblings_group(root, cfg):
    """n0001 movement; n0002 and n0003 scenes (grouped), n0004 scene outside the group."""
    apply(root, cfg, [_add("movement", "Act One"), _add("scene", "A", "n0001"),
                      _add("scene", "B", "n0001"), _add("scene", "C", "n0001")], actor="agent")
    return apply(root, cfg, [{"op": "group_alternates", "members": ["n0002", "n0003"]}], actor="agent")


def test_enabled_needs_a_non_empty_string(tmp_path):
    assert enabled(Config(data={"story_graph": {"store": "x"}}))
    assert not enabled(Config(data={}))
    assert not enabled(Config(data={"story_graph": {"store": "  "}}))
    assert not enabled(Config(data={"story_graph": {"store": 3}}))


def test_load_of_absent_graph_is_empty_and_creates_nothing(tmp_path):
    root, cfg = _project(tmp_path)
    g = load(root, cfg)
    assert g.revision == 0 and g.nodes == {}
    assert not (root / STORE).exists()


def test_add_node_creates_the_five_folders(tmp_path):
    root, cfg = _project(tmp_path)
    g = apply(root, cfg, [_add("movement", "Act One")], actor="agent")
    d = node_dir(root, cfg, g.nodes["n0001"])
    assert sorted(p.name for p in d.iterdir()) == ["images", "notes", "script", "story", "vo+sounds"]
    assert g.nodes["n0001"].state == "proposed" and g.revision == 1
    assert g.nodes["n0001"].folder == "nodes/n0001-act-one"


def test_add_node_records_wiki_state_and_after_places_sibling(tmp_path):
    root, cfg = _project(tmp_path)
    g = apply(root, cfg, [_add("movement", "One"), _add("movement", "Two"),
                          _add("movement", "Mid", after="n0001", wiki_state="owner-established")],
              actor="agent")
    assert g.nodes["n0003"].wiki_state == "owner-established"
    assert g.nodes["n0003"].state == "proposed"
    assert [g.nodes[i].order for i in ("n0001", "n0003", "n0002")] == [0, 1, 2]
    with pytest.raises(StoryGraphError, match="wiki_state"):
        apply(root, cfg, [_add("movement", "Bad", wiki_state="canon")], actor="agent")


def test_store_slug_rules(tmp_path):
    assert slug("") == "node" and slug("🚀🚀") == "node"
    assert slug("A  B/C") == "a-b-c" and slug("--x--") == "x"
    assert len(slug("word " * 30)) <= 40 and not slug("word " * 30).endswith("-")
    assert slug('a/b "c" 🚀') == "a-b-c"


def test_store_name_with_spaces_and_awkward_titles(tmp_path):
    root, cfg = _project(tmp_path, "Lantern Road - viz")
    title = 'a/b "c" 🚀' * 30
    g = apply(root, cfg, [_add("movement", title), _add("movement", "vo+sounds"),
                          _add("movement", "../../x")], actor="agent")
    base = store_dir(root, cfg)
    assert base.name == "Lantern Road - viz"
    assert len(slug(title)) <= 40
    for node in g.nodes.values():
        d = node_dir(root, cfg, node)
        assert d.is_dir() and d.resolve().is_relative_to(base.resolve())
        assert d.parent == base / "nodes"
        assert (d / "vo+sounds").is_dir()
    assert load(root, cfg).nodes["n0001"].title == title


def test_rename_keeps_folder(tmp_path):
    root, cfg = _project(tmp_path)
    g = apply(root, cfg, [_add("movement", "Act One")], actor="agent")
    folder = g.nodes["n0001"].folder
    g = apply(root, cfg, [{"op": "rename_node", "id": "n0001", "title": "Prologue"}], actor="agent")
    assert g.nodes["n0001"].title == "Prologue" and g.nodes["n0001"].folder == folder
    assert node_dir(root, cfg, g.nodes["n0001"]).is_dir()


def test_stale_revision_conflicts_and_writes_nothing(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "One")], actor="agent")
    before = _graph_bytes(root, cfg)
    with pytest.raises(StoryGraphConflict):
        apply(root, cfg, [_add("movement", "Two")], actor="agent", expected_revision=0)
    assert _graph_bytes(root, cfg) == before
    assert sorted(p.name for p in (store_dir(root, cfg) / "nodes").iterdir()) == ["n0001-one"]
    g = apply(root, cfg, [_add("movement", "Two")], actor="agent", expected_revision=1)
    assert g.revision == 2


def test_agent_cannot_set_state_select_or_choose(tmp_path):
    root, cfg = _project(tmp_path)
    _siblings_group(root, cfg)
    gid = load(root, cfg).alternates[0].id
    before = _graph_bytes(root, cfg)
    forbidden = [
        {"op": "set_state", "id": "n0002", "state": "owner-established"},
        {"op": "select_image", "id": "n0002", "name": "a.png"},
        {"op": "unselect_image", "id": "n0002", "name": "a.png"},
        {"op": "choose_alternate", "id": gid, "chosen": "n0002"},
    ]
    for op in forbidden:
        with pytest.raises(StoryGraphForbidden, match=op["op"]):
            apply(root, cfg, [op], actor="agent")
        with pytest.raises(StoryGraphForbidden):
            apply(root, cfg, [_add("movement", "Fine"), op], actor="agent")
    assert _graph_bytes(root, cfg) == before
    assert load(root, cfg).revision == 2
    assert not any("fine" in p.name for p in (store_dir(root, cfg) / "nodes").iterdir())


def test_owner_can_set_state(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "One")], actor="agent")
    g = apply(root, cfg, [{"op": "set_state", "id": "n0001", "state": "owner-established"}], actor="owner")
    assert g.nodes["n0001"].state == "owner-established"
    with pytest.raises(StoryGraphError, match="state"):
        apply(root, cfg, [{"op": "set_state", "id": "n0001", "state": "canon"}], actor="owner")


def test_owner_can_select_unselect_and_choose(tmp_path):
    root, cfg = _project(tmp_path)
    _siblings_group(root, cfg)
    gid = load(root, cfg).alternates[0].id
    g = apply(root, cfg, [{"op": "select_image", "id": "n0002", "name": "a.png"},
                          {"op": "choose_alternate", "id": gid, "chosen": "n0003"}], actor="owner")
    assert g.nodes["n0002"].selected == ["a.png"] and g.alternates[0].chosen == "n0003"
    g = apply(root, cfg, [{"op": "unselect_image", "id": "n0002", "name": "a.png"}], actor="owner")
    assert g.nodes["n0002"].selected == []
    with pytest.raises(StoryGraphError):
        apply(root, cfg, [{"op": "select_image", "id": "n0002", "name": "../x.png"}], actor="owner")


def test_invalid_result_is_refused(tmp_path):
    root, cfg = _project(tmp_path)
    _tree(root, cfg)
    before = _graph_bytes(root, cfg)
    with pytest.raises(StoryGraphError) as info:
        apply(root, cfg, [{"op": "move_node", "id": "n0002", "parent": "n0003", "order": 0}],
              actor="agent")
    assert not isinstance(info.value, (StoryGraphConflict, StoryGraphForbidden))
    assert "n0002" in str(info.value)
    assert _graph_bytes(root, cfg) == before


def test_moving_a_node_under_its_own_descendant_is_refused(tmp_path):
    root, cfg = _project(tmp_path)
    _tree(root, cfg)
    before = _graph_bytes(root, cfg)
    for op in ({"op": "move_node", "id": "n0001", "parent": "n0002", "order": 0},
               {"op": "move_node", "id": "n0001", "parent": "n0003", "order": 0},
               {"op": "move_node", "id": "n0002", "parent": "n0002", "order": 0}):
        with pytest.raises(StoryGraphError):
            apply(root, cfg, [op], actor="agent")
    assert _graph_bytes(root, cfg) == before


def test_move_node_reorders_and_regroups(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "One"), _add("movement", "Two"),
                      _add("scene", "A", "n0001"), _add("scene", "B", "n0001")], actor="agent")
    g = apply(root, cfg, [{"op": "move_node", "id": "n0004", "parent": "n0001", "order": 0}], actor="agent")
    assert g.nodes["n0004"].order == 0 and g.nodes["n0003"].order == 1
    g = apply(root, cfg, [{"op": "move_node", "id": "n0003", "parent": "n0002", "order": 0}], actor="agent")
    assert g.nodes["n0003"].parent == "n0002" and g.nodes["n0004"].order == 0


def test_set_lane(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "One")], actor="agent")
    g = apply(root, cfg, [{"op": "set_lane", "id": "n0001", "order_kind": "audience", "lane": 2}], actor="agent")
    assert g.nodes["n0001"].lanes == {"audience": 2}
    with pytest.raises(StoryGraphError, match="set_lane"):
        apply(root, cfg, [{"op": "set_lane", "id": "n0001", "order_kind": "cut", "lane": 1}], actor="agent")


def test_delete_moves_folder_and_unplaces_children(tmp_path):
    root, cfg = _project(tmp_path)
    _tree(root, cfg)
    base = store_dir(root, cfg)
    apply(root, cfg, [{"op": "add_link", "source": "n0002", "target": "n0003", "kind": "related"}],
          actor="agent")
    g = apply(root, cfg, [{"op": "delete_node", "id": "n0002"}], actor="agent")
    assert "n0002" not in g.nodes
    assert g.nodes["n0003"].parent is None and "n0003" in g.unplaced
    assert g.links == []
    assert not (base / "nodes" / "n0002-arrival").exists()
    assert (base / "removed" / "n0002-arrival" / "images").is_dir()
    assert validate(g) == []


def test_link_to_a_deleted_node_is_removed(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A"), _add("movement", "B"), _add("movement", "C")], actor="agent")
    apply(root, cfg, [{"op": "add_link", "source": "n0001", "target": "n0002", "kind": "causal"},
                      {"op": "add_link", "source": "n0002", "target": "n0003", "kind": "audience"},
                      {"op": "add_link", "source": "n0001", "target": "n0003", "kind": "related"}],
          actor="agent")
    g = apply(root, cfg, [{"op": "delete_node", "id": "n0002"}], actor="agent")
    assert [(l.source, l.target) for l in g.links] == [("n0001", "n0003")]
    assert validate(g) == []
    with pytest.raises(StoryGraphError, match="add_link|does not exist"):
        apply(root, cfg, [{"op": "add_link", "source": "n0001", "target": "n0002", "kind": "causal"}],
              actor="agent")


def test_add_and_remove_link(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A"), _add("movement", "B")], actor="agent")
    g = apply(root, cfg, [{"op": "add_link", "source": "n0001", "target": "n0002", "kind": "causal",
                           "label": "then"}], actor="agent")
    assert g.links[0].label == "then"
    g = apply(root, cfg, [{"op": "remove_link", "id": g.links[0].id}], actor="agent")
    assert g.links == []
    with pytest.raises(StoryGraphError, match="remove_link"):
        apply(root, cfg, [{"op": "remove_link", "id": "l9999"}], actor="agent")
    with pytest.raises(StoryGraphError, match="cycle"):
        apply(root, cfg, [{"op": "add_link", "source": "n0001", "target": "n0002", "kind": "causal"},
                          {"op": "add_link", "source": "n0002", "target": "n0001", "kind": "causal"}],
              actor="agent")


def test_undo_restores_deleted_node_and_folder(tmp_path):
    root, cfg = _project(tmp_path)
    _tree(root, cfg)
    base = store_dir(root, cfg)
    (base / "nodes" / "n0002-arrival" / "story" / "text.md").write_text("kept")
    apply(root, cfg, [{"op": "delete_node", "id": "n0002"}], actor="agent")
    g = undo(root, cfg)
    assert "n0002" in g.nodes and g.nodes["n0003"].parent == "n0002"
    assert (base / "nodes" / "n0002-arrival" / "story" / "text.md").read_text() == "kept"
    assert not (base / "removed" / "n0002-arrival").exists()
    assert g.unplaced == [] and layout_report(root, cfg) == []
    assert g.revision == 3


def test_undo_twice_steps_back_two_revisions(tmp_path):
    root, cfg = _project(tmp_path)
    for title in ("A", "B", "C"):
        apply(root, cfg, [_add("movement", title)], actor="agent")
    g = undo(root, cfg)
    assert sorted(g.nodes) == ["n0001", "n0002"]
    g = undo(root, cfg)
    assert sorted(g.nodes) == ["n0001"]
    assert g.revision == 5
    g = undo(root, cfg)
    assert g.nodes == {}
    with pytest.raises(StoryGraphError, match="nothing to undo"):
        undo(root, cfg)
    # a new change clears the undo pointer and ids are never reused
    g = apply(root, cfg, [_add("movement", "D")], actor="agent")
    assert list(g.nodes) == ["n0004"] and "undo_cursor" not in g.extra
    assert sorted(undo(root, cfg).nodes) == []


def test_undo_of_add_moves_folder_to_removed(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    base = store_dir(root, cfg)
    undo(root, cfg)
    assert not (base / "nodes" / "n0001-a").exists()
    assert (base / "removed" / "n0001-a" / "notes").is_dir()
    assert layout_report(root, cfg) == []


def test_undo_with_no_store_is_an_error(tmp_path):
    root, cfg = _project(tmp_path)
    with pytest.raises(StoryGraphError, match="nothing to undo"):
        undo(root, cfg)


def test_moving_an_alternate_to_another_parent_leaves_the_group(tmp_path):
    root, cfg = _project(tmp_path)
    _siblings_group(root, cfg)
    apply(root, cfg, [_add("movement", "Two")], actor="agent")
    g = apply(root, cfg, [{"op": "move_node", "id": "n0002", "parent": "n0006", "order": 0}], actor="agent")
    assert g.alternates == [] and g.nodes["n0002"].parent == "n0006"
    assert validate(g) == []


def test_reordering_an_alternate_keeps_the_group(tmp_path):
    root, cfg = _project(tmp_path)
    _siblings_group(root, cfg)
    g = apply(root, cfg, [{"op": "move_node", "id": "n0002", "parent": "n0001", "order": 2}], actor="agent")
    assert [a.members for a in g.alternates] == [["n0002", "n0003"]]


def test_grouping_moves_member_links_to_group(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "Act"), _add("scene", "A", "n0001"), _add("scene", "B", "n0001"),
                      _add("scene", "C", "n0001")], actor="agent")
    apply(root, cfg, [{"op": "add_link", "source": "n0004", "target": "n0002", "kind": "causal"},
                      {"op": "add_link", "source": "n0003", "target": "n0004", "kind": "audience"},
                      {"op": "add_link", "source": "n0002", "target": "n0003", "kind": "related"}],
          actor="agent")
    g = apply(root, cfg, [{"op": "group_alternates", "members": ["n0002", "n0003"]}], actor="agent")
    gid = g.alternates[0].id
    links = {(l.source, l.target, l.kind) for l in g.links}
    assert links == {("n0004", gid, "causal"), (gid, "n0004", "audience"), ("n0002", "n0003", "related")}
    assert validate(g) == []
    g = apply(root, cfg, [{"op": "ungroup_alternates", "id": gid}], actor="agent")
    assert g.alternates == []
    assert {(l.source, l.target) for l in g.links} == {("n0004", "n0002"), ("n0002", "n0004"), ("n0002", "n0003")}
    assert validate(g) == []


def test_ungroup_moves_links_to_the_chosen_member(tmp_path):
    root, cfg = _project(tmp_path)
    _siblings_group(root, cfg)
    gid = load(root, cfg).alternates[0].id
    apply(root, cfg, [{"op": "add_link", "source": "n0004", "target": gid, "kind": "causal"}], actor="agent")
    apply(root, cfg, [{"op": "choose_alternate", "id": gid, "chosen": "n0003"}], actor="owner")
    g = apply(root, cfg, [{"op": "ungroup_alternates", "id": gid}], actor="agent")
    assert [(l.source, l.target) for l in g.links] == [("n0004", "n0003")]


def test_dissolving_group_repoints_links_to_survivor(tmp_path):
    root, cfg = _project(tmp_path)
    _siblings_group(root, cfg)
    gid = load(root, cfg).alternates[0].id
    apply(root, cfg, [{"op": "add_link", "source": "n0004", "target": gid, "kind": "causal"},
                      {"op": "add_link", "source": gid, "target": "n0001", "kind": "related"}],
          actor="agent")
    apply(root, cfg, [_add("movement", "Two")], actor="agent")
    g = apply(root, cfg, [{"op": "move_node", "id": "n0002", "parent": "n0008", "order": 0}], actor="agent")
    assert g.alternates == []
    assert {(l.source, l.target) for l in g.links} == {("n0004", "n0003"), ("n0003", "n0001")}
    assert validate(g) == []


def test_deleting_a_group_member_dissolves_the_group(tmp_path):
    root, cfg = _project(tmp_path)
    _siblings_group(root, cfg)
    gid = load(root, cfg).alternates[0].id
    apply(root, cfg, [{"op": "add_link", "source": "n0004", "target": gid, "kind": "causal"}], actor="agent")
    g = apply(root, cfg, [{"op": "delete_node", "id": "n0002"}], actor="agent")
    assert g.alternates == [] and [(l.source, l.target) for l in g.links] == [("n0004", "n0003")]
    assert validate(g) == []


def test_add_note_writes_unique_timestamped_files(tmp_path):
    root, cfg = _project(tmp_path)
    g = apply(root, cfg, [_add("movement", "A")], actor="agent")
    g = apply(root, cfg, [{"op": "add_note", "id": "n0001", "text": "first"},
                          {"op": "add_note", "id": "n0001", "text": "second"}], actor="agent")
    notes = sorted((node_dir(root, cfg, g.nodes["n0001"]) / "notes").iterdir())
    assert len(notes) == 2 and all(p.suffix == ".md" for p in notes)
    assert sorted(p.read_text().strip() for p in notes) == ["first", "second"]
    assert all(p.name[:8].isdigit() for p in notes)


def test_unknown_op_and_missing_fields_name_the_op(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    before = _graph_bytes(root, cfg)
    with pytest.raises(StoryGraphError, match="frobnicate"):
        apply(root, cfg, [{"op": "frobnicate"}], actor="agent")
    with pytest.raises(StoryGraphError, match="add_node.*title"):
        apply(root, cfg, [{"op": "add_node", "level": "movement", "parent": None}], actor="agent")
    with pytest.raises(StoryGraphError, match="move_node.*order"):
        apply(root, cfg, [{"op": "move_node", "id": "n0001", "parent": None}], actor="agent")
    with pytest.raises(StoryGraphError, match="rename_node"):
        apply(root, cfg, [{"op": "rename_node", "id": "n9999", "title": "x"}], actor="agent")
    with pytest.raises(StoryGraphError):
        apply(root, cfg, [{"nope": 1}], actor="agent")
    with pytest.raises(StoryGraphError):
        apply(root, cfg, [], actor="agent")
    assert _graph_bytes(root, cfg) == before


def test_corrupt_graph_json_raises_and_is_not_overwritten(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    path = store_dir(root, cfg) / "graph.json"
    for bad in (b"{not json", b"\xff\xfe", json.dumps({"schema": 2}).encode(),
                json.dumps({"schema": 1, "revision": 1, "next_id": 2, "nodes": {"n1": {}}}).encode()):
        path.write_bytes(bad)
        with pytest.raises(StoryGraphError, match="graph.json"):
            load(root, cfg)
        with pytest.raises(StoryGraphError):
            apply(root, cfg, [_add("movement", "B")], actor="agent")
        with pytest.raises(StoryGraphError):
            undo(root, cfg)
        with pytest.raises(StoryGraphError):
            layout_report(root, cfg)
        assert path.read_bytes() == bad


def test_store_outside_root_or_symlinked_is_refused(tmp_path):
    root, cfg = _project(tmp_path)
    outside = tmp_path / "outside"
    outside.mkdir()
    for bad in ("../outside", str(outside), ".", "a/../.."):
        with pytest.raises(StoryGraphError):
            store_dir(root, Config(data={"story_graph": {"store": bad}}))
        with pytest.raises(StoryGraphError):
            apply(root, Config(data={"story_graph": {"store": bad}}), [_add("movement", "A")], actor="agent")
    (root / "link").symlink_to(outside, target_is_directory=True)
    (root / "real").mkdir()
    (root / "viaparent").symlink_to(root / "real", target_is_directory=True)
    for bad in ("link", "link/viz", "viaparent/viz"):
        with pytest.raises(StoryGraphError, match="symlink"):
            apply(root, Config(data={"story_graph": {"store": bad}}), [_add("movement", "A")], actor="agent")
    assert list(outside.iterdir()) == [] and list((root / "real").iterdir()) == []
    with pytest.raises(StoryGraphError, match="not configured"):
        store_dir(root, Config(data={}))


def test_files_written_in_the_store_may_not_be_symlinks(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    base = store_dir(root, cfg)
    target = tmp_path / "elsewhere.json"
    target.write_text("{}")
    (base / "graph.json").unlink()
    (base / "graph.json").symlink_to(target)
    with pytest.raises(StoryGraphError, match="symlink"):
        apply(root, cfg, [_add("movement", "B")], actor="agent")
    with pytest.raises(StoryGraphError, match="symlink"):
        load(root, cfg)
    assert target.read_text() == "{}"
    (base / "graph.json").unlink()
    outside = tmp_path / "outdir"
    outside.mkdir()
    for p in list((base / "snapshots").glob("*")):
        p.unlink()
    (base / "snapshots").rmdir()
    (base / "snapshots").symlink_to(outside, target_is_directory=True)
    with pytest.raises(StoryGraphError, match="symlink"):
        apply(root, cfg, [_add("movement", "C")], actor="agent")
    assert list(outside.iterdir()) == []
    (base / "snapshots").unlink()
    (base / "nodes" / "n0001-a").rename(tmp_path / "moved")
    (base / "nodes" / "n0001-a").symlink_to(tmp_path / "moved", target_is_directory=True)
    with pytest.raises(StoryGraphError, match="symlink"):
        node_dir(root, cfg, type("N", (), {"folder": "nodes/n0001-a"})())


def test_a_hand_edited_folder_path_cannot_escape_the_store(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    path = store_dir(root, cfg) / "graph.json"
    data = json.loads(path.read_text())
    data["nodes"]["n0001"]["folder"] = "../../outside"
    path.write_text(json.dumps(data))
    with pytest.raises(StoryGraphError, match="folder"):
        apply(root, cfg, [{"op": "delete_node", "id": "n0001"}], actor="agent")
    with pytest.raises(StoryGraphError, match="folder"):
        apply(root, cfg, [{"op": "add_note", "id": "n0001", "text": "x"}], actor="agent")


def test_failed_graph_write_rolls_back_folder_changes(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A"), _add("movement", "B")], actor="agent")
    base = store_dir(root, cfg)
    before = _graph_bytes(root, cfg)
    real = store._atomic_write

    def failing(path, data):
        if path.name == "graph.json":
            raise OSError("disk full")
        return real(path, data)

    store._atomic_write = failing
    try:
        with pytest.raises(OSError, match="disk full"):
            apply(root, cfg, [_add("movement", "New"), {"op": "delete_node", "id": "n0001"},
                              {"op": "add_note", "id": "n0002", "text": "x"}], actor="agent")
    finally:
        store._atomic_write = real
    assert _graph_bytes(root, cfg) == before
    assert sorted(p.name for p in (base / "nodes").iterdir()) == ["n0001-a", "n0002-b"]
    assert list((base / "nodes" / "n0002-b" / "notes").iterdir()) == []
    assert not (base / "removed").exists() or list((base / "removed").iterdir()) == []
    assert layout_report(root, cfg) == []


def test_layout_report_recreates_missing_and_flags_foreign(tmp_path):
    root, cfg = _project(tmp_path)
    _tree(root, cfg)
    base = store_dir(root, cfg)
    import shutil
    shutil.rmtree(base / "nodes" / "n0001-act-one")                 # missing node folder
    shutil.rmtree(base / "nodes" / "n0003-the-lamp" / "script")     # missing content folder
    (base / "nodes" / "stray-folder").mkdir()                       # foreign
    (base / "nodes" / "n0002-arrival").rename(base / "nodes" / "n0002-renamed")  # renamed
    report = layout_report(root, cfg)
    by_kind = {}
    for r in report:
        by_kind.setdefault(r["kind"], []).append(r)
    assert all(set(r) == {"kind", "path", "repaired"} for r in report)
    assert [r["repaired"] for r in by_kind["missing-node-folder"]] == [True]
    assert [r["repaired"] for r in by_kind["missing-content-folder"]] == [True]
    assert [r["repaired"] for r in by_kind["unowned-folder"]] == [False]
    assert [r["repaired"] for r in by_kind["renamed-folder"]] == [False]
    assert by_kind["unowned-folder"][0]["path"].endswith("nodes/stray-folder")
    assert by_kind["renamed-folder"][0]["path"].endswith("nodes/n0002-renamed")
    assert (base / "nodes" / "n0001-act-one" / "vo+sounds").is_dir()
    assert (base / "nodes" / "n0003-the-lamp" / "script").is_dir()
    assert (base / "nodes" / "stray-folder").is_dir() and (base / "nodes" / "n0002-renamed").is_dir()
    assert not (base / "nodes" / "n0002-arrival").exists()
    remaining = layout_report(root, cfg)
    assert sorted(r["kind"] for r in remaining) == ["renamed-folder", "unowned-folder"]


def test_snapshots_are_capped_at_100(tmp_path):
    root, cfg = _project(tmp_path)
    for i in range(104):
        apply(root, cfg, [{"op": "add_node", "level": "movement", "title": "m", "parent": None}], actor="agent")
    names = sorted(int(p.stem) for p in (store_dir(root, cfg) / "snapshots").glob("*.json"))
    assert len(names) == 100 and names[-1] == 103 and names[0] == 4
    assert load(root, cfg).revision == 104


def _writer(root, cfg, title, barrier, queue):
    """Child process: pause after reading the graph until the other process has read it too."""
    real = store._read_current

    def hooked(path):
        result = real(path)
        try:
            barrier.wait(timeout=1.5)
        except Exception:
            pass
        return result

    store._read_current = hooked
    try:
        g = apply(root, cfg, [_add("movement", title)], actor="agent", expected_revision=0)
        queue.put(("ok", title, g.revision))
    except StoryGraphConflict:
        queue.put(("conflict", title, None))
    except BaseException as exc:  # reported, never swallowed
        queue.put(("error", title, repr(exc)))


def test_two_processes_cannot_lose_a_write(tmp_path):
    root, cfg = _project(tmp_path)
    ctx = multiprocessing.get_context("fork")
    barrier, queue = ctx.Barrier(2), ctx.Queue()
    procs = [ctx.Process(target=_writer, args=(root, cfg, t, barrier, queue)) for t in ("Alpha", "Beta")]
    for p in procs:
        p.start()
    results = [queue.get(timeout=30) for _ in procs]
    for p in procs:
        p.join(30)
        assert p.exitcode == 0
    kinds = sorted(r[0] for r in results)
    assert kinds == ["conflict", "ok"], results
    winner = next(r[1] for r in results if r[0] == "ok")
    g = load(root, cfg)
    assert g.revision == 1
    assert [n.title for n in g.nodes.values()] == [winner]
    assert sorted(p.name for p in (store_dir(root, cfg) / "nodes").iterdir()) == [f"n0001-{winner.lower()}"]


# ----------------------------------------------------------------------- fix round

def _edit_graph(root, cfg, fn):
    path = store_dir(root, cfg) / "graph.json"
    data = json.loads(path.read_text())
    fn(data)
    path.write_text(json.dumps(data))


def test_new_ids_never_reuse_an_existing_id(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "One"), _add("movement", "Two")], actor="agent")
    _edit_graph(root, cfg, lambda d: d.update(next_id=2))
    g = apply(root, cfg, [_add("movement", "Three")], actor="agent")
    assert sorted(g.nodes) == ["n0001", "n0002", "n0003"] and g.nodes["n0002"].title == "Two"

    def lag(d):
        d["links"] = [{"id": "l0003", "source": "n0001", "target": "n0002", "kind": "related", "label": "old"}]
        d["next_id"] = 3
    _edit_graph(root, cfg, lag)
    g = apply(root, cfg, [{"op": "add_link", "source": "n0002", "target": "n0001", "kind": "related"}],
              actor="agent")
    assert len(g.links) == 2 and g.links[0].label == "old" and len({l.id for l in g.links}) == 2

    def lag_group(d):
        d["alternates"] = []
        d["next_id"] = 1
    _edit_graph(root, cfg, lag_group)
    g = apply(root, cfg, [{"op": "group_alternates", "members": ["n0001", "n0002"]}], actor="agent")
    used = set(g.nodes) | {l.id for l in g.links}
    assert g.alternates[0].id not in used


def test_preexisting_problems_do_not_block_unrelated_or_fixing_changes(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "One"), _add("movement", "Two")], actor="agent")

    def damage(d):
        d["links"] = [{"id": "l0009", "source": "n0001", "target": "n9999", "kind": "causal", "label": ""}]
        d["nodes"]["n0002"]["state"] = "canon"
        d["nodes"]["n0001"]["lanes"] = {"bogus": 3}
        d["next_id"] = 10
    _edit_graph(root, cfg, damage)
    assert len(store.last_warnings(root, cfg)) == 3
    g = apply(root, cfg, [_add("movement", "Three")], actor="agent")          # unrelated change
    assert "n0010" in g.nodes
    assert len(store.last_warnings(root, cfg)) == 3
    before = _graph_bytes(root, cfg)
    with pytest.raises(StoryGraphError, match="cycle"):                         # adds a NEW problem
        apply(root, cfg, [{"op": "add_link", "source": "n0001", "target": "n0002", "kind": "causal"},
                          {"op": "add_link", "source": "n0002", "target": "n0001", "kind": "causal"}],
              actor="agent")
    assert _graph_bytes(root, cfg) == before
    apply(root, cfg, [{"op": "remove_link", "id": "l0009"}], actor="agent")   # fixes one
    assert len(store.last_warnings(root, cfg)) == 2
    apply(root, cfg, [{"op": "set_state", "id": "n0002", "state": "open"}], actor="owner")  # fixes another
    assert len(store.last_warnings(root, cfg)) == 1
    g = apply(root, cfg, [{"op": "clear_lane", "id": "n0001", "order_kind": "bogus"}], actor="agent")
    assert g.nodes["n0001"].lanes == {} and store.last_warnings(root, cfg) == []
    with pytest.raises(StoryGraphError, match="clear_lane"):
        apply(root, cfg, [{"op": "clear_lane", "id": "n0001", "order_kind": "bogus"}], actor="agent")


def test_agent_undo_cannot_revert_owner_only_values(tmp_path):
    root, cfg = _project(tmp_path)
    _siblings_group(root, cfg)
    gid = load(root, cfg).alternates[0].id
    apply(root, cfg, [{"op": "set_state", "id": "n0002", "state": "owner-established"}], actor="owner")
    before = _graph_bytes(root, cfg)
    with pytest.raises(StoryGraphForbidden):
        undo(root, cfg)
    with pytest.raises(StoryGraphForbidden):
        undo(root, cfg, actor="agent")
    assert _graph_bytes(root, cfg) == before
    g = undo(root, cfg, actor="owner")
    assert g.nodes["n0002"].state == "proposed"
    apply(root, cfg, [{"op": "select_image", "id": "n0002", "name": "a.png"}], actor="owner")
    with pytest.raises(StoryGraphForbidden):
        undo(root, cfg)
    undo(root, cfg, actor="owner")
    apply(root, cfg, [{"op": "choose_alternate", "id": gid, "chosen": "n0003"}], actor="owner")
    with pytest.raises(StoryGraphForbidden):
        undo(root, cfg)
    assert undo(root, cfg, actor="owner").alternates[0].chosen is None
    apply(root, cfg, [_add("movement", "Harmless")], actor="agent")
    assert "n0007" not in undo(root, cfg).nodes and "n0008" not in load(root, cfg).nodes


def test_undo_honours_expected_revision(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    before = _graph_bytes(root, cfg)
    with pytest.raises(StoryGraphConflict):
        undo(root, cfg, expected_revision=7)
    assert _graph_bytes(root, cfg) == before
    assert undo(root, cfg, expected_revision=1).nodes == {}


def test_undo_stack_follows_applies_and_nothing_comes_back_from_other_branches(tmp_path):
    root, cfg = _project(tmp_path)
    for t in ("A", "B", "C"):
        apply(root, cfg, [_add("movement", t)], actor="agent")
    assert sorted(undo(root, cfg).nodes) == ["n0001", "n0002"]
    assert sorted(undo(root, cfg).nodes) == ["n0001"]
    g = apply(root, cfg, [_add("movement", "D")], actor="agent")
    assert sorted(n.title for n in g.nodes.values()) == ["A", "D"]
    assert [n.title for n in undo(root, cfg).nodes.values()] == ["A"]
    assert undo(root, cfg).nodes == {}
    with pytest.raises(StoryGraphError, match="nothing to undo"):
        undo(root, cfg)
    g = load(root, cfg)
    assert "undo_cursor" not in g.extra and g.extra["undo_stack"] == []


def test_undo_stack_is_bounded_to_100_oldest_dropped(tmp_path):
    root, cfg = _project(tmp_path)
    for _ in range(105):
        apply(root, cfg, [{"op": "add_node", "level": "movement", "title": "m", "parent": None}], actor="agent")
    stack = load(root, cfg).extra["undo_stack"]
    assert len(stack) == 100 and stack[0] == 5 and stack[-1] == 104


def test_wrong_field_types_raise_store_errors_naming_op_and_field(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A"), _add("movement", "B")], actor="agent")
    before = _graph_bytes(root, cfg)
    cases = [
        ({"op": "add_node", "level": "movement", "title": "x", "parent": ["n0001"]}, "add_node", "parent"),
        ({"op": "add_node", "level": ["movement"], "title": "x", "parent": None}, "add_node", "level"),
        ({"op": "add_node", "level": "movement", "title": 5, "parent": None}, "add_node", "title"),
        ({"op": "add_node", "level": "movement", "title": "x", "parent": None, "after": ["n0001"]}, "add_node", "after"),
        ({"op": "rename_node", "id": "n0001", "title": None}, "rename_node", "title"),
        ({"op": "move_node", "id": "n0001", "parent": None, "order": "1"}, "move_node", "order"),
        ({"op": "move_node", "id": ["n0001"], "parent": None, "order": 1}, "move_node", "id"),
        ({"op": "add_link", "source": ["n0001"], "target": "n0002", "kind": "related"}, "add_link", "source"),
        ({"op": "add_link", "source": "n0001", "target": "n0002", "kind": "related", "label": 3}, "add_link", "label"),
        ({"op": "group_alternates", "members": "n0001"}, "group_alternates", "members"),
        ({"op": "group_alternates", "members": [["n0001"], "n0002"]}, "group_alternates", "members"),
        ({"op": "add_note", "id": "n0001", "text": 3}, "add_note", "text"),
        ({"op": "set_lane", "id": "n0001", "order_kind": "audience", "lane": True}, "set_lane", "lane"),
        ({"op": "add_node", "level": "movement", "title": "bad\x00title", "parent": None}, "add_node", "title"),
        ({"op": "add_node", "level": "movement", "title": "lone\ud800", "parent": None}, "add_node", "title"),
        ({"op": "add_note", "id": "n0001", "text": "x\x00"}, "add_note", "text"),
    ]
    for op, name, field in cases:
        with pytest.raises(StoryGraphError) as info:
            apply(root, cfg, [op], actor="agent")
        assert name in str(info.value) and field in str(info.value), (op, str(info.value))
        assert type(info.value) is StoryGraphError
    assert _graph_bytes(root, cfg) == before


def test_refused_apply_on_a_fresh_project_creates_no_store(tmp_path):
    root, cfg = _project(tmp_path)
    for ops in ([{"op": "set_state", "id": "n0001", "state": "open"}],
                [{"op": "frobnicate"}], [{"op": "add_node", "level": "movement", "title": ["x"], "parent": None}],
                [], [{"op": "add_node"}]):
        with pytest.raises(StoryGraphError):
            apply(root, cfg, ops, actor="agent")
    assert list(root.iterdir()) == []


def test_files_written_by_vizzer_are_mode_644(tmp_path):
    root, cfg = _project(tmp_path)
    old = os.umask(0o077)
    try:
        apply(root, cfg, [_add("movement", "A")], actor="agent")
        apply(root, cfg, [{"op": "add_note", "id": "n0001", "text": "hi"}], actor="agent")
        base = store_dir(root, cfg)
        files = [base / "graph.json", base / "snapshots" / "1.json"]
        files += list((base / "nodes" / "n0001-a" / "notes").iterdir())
        assert len(files) == 3
        for f in files:
            assert (f.stat().st_mode & 0o777) == 0o644, f
    finally:
        os.umask(old)


def test_symlinked_removed_folder_is_refused_by_undo(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    apply(root, cfg, [{"op": "delete_node", "id": "n0001"}], actor="agent")
    base = store_dir(root, cfg)
    outside = tmp_path / "outside"
    (base / "removed").rename(outside)
    (base / "removed").symlink_to(outside, target_is_directory=True)
    before = _graph_bytes(root, cfg)
    with pytest.raises(StoryGraphError, match="symlink"):
        undo(root, cfg)
    assert _graph_bytes(root, cfg) == before
    assert (outside / "n0001-a" / "images").is_dir() and not (base / "nodes" / "n0001-a").exists()


def test_symlinked_entry_inside_removed_is_refused(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    apply(root, cfg, [{"op": "delete_node", "id": "n0001"}], actor="agent")
    base = store_dir(root, cfg)
    outside = tmp_path / "outside"
    (base / "removed" / "n0001-a").rename(outside)
    (base / "removed" / "n0001-a").symlink_to(outside, target_is_directory=True)
    with pytest.raises(StoryGraphError, match="symlink"):
        undo(root, cfg)
    assert (outside / "images").is_dir() and not (base / "nodes" / "n0001-a").exists()


def test_layout_report_reports_a_file_where_a_node_folder_belongs(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A"), _add("movement", "B")], actor="agent")
    base = store_dir(root, cfg)
    import shutil
    shutil.rmtree(base / "nodes" / "n0001-a")
    (base / "nodes" / "n0001-a").write_text("not a folder")
    _edit_graph(root, cfg, lambda d: d["nodes"]["n0002"].update(folder="nodes/../escape"))
    report = layout_report(root, cfg)
    kinds = {r["kind"]: r for r in report}
    assert kinds["node-folder-is-file"]["repaired"] is False
    assert kinds["node-folder-is-file"]["path"].endswith("nodes/n0001-a")
    assert kinds["bad-node-folder"]["path"] == "nodes/../escape"
    assert (base / "nodes" / "n0001-a").read_text() == "not a folder"
    assert all(set(r) == {"kind", "path", "repaired"} for r in report)


# ----------------------------------------------------------------------- round 3

def _link(source, target, kind="causal"):
    return {"op": "add_link", "source": source, "target": target, "kind": kind}


def test_a_new_cycle_cannot_hide_behind_an_existing_one(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A"), _add("movement", "B"), _add("movement", "C"),
                      _add("movement", "D")], actor="agent")

    def cyc(d):
        d["links"] = [{"id": "l0010", "source": "n0001", "target": "n0002", "kind": "causal", "label": ""},
                      {"id": "l0011", "source": "n0002", "target": "n0001", "kind": "causal", "label": ""}]
        d["next_id"] = 12
    _edit_graph(root, cfg, cyc)
    assert len(store.last_warnings(root, cfg)) == 1
    before = _graph_bytes(root, cfg)
    with pytest.raises(StoryGraphError, match="cycle"):
        apply(root, cfg, [_link("n0001", "n0003"), _link("n0003", "n0002")], actor="agent")
    assert _graph_bytes(root, cfg) == before
    with pytest.raises(StoryGraphError, match="cycle"):
        apply(root, cfg, [_link("n0004", "n0004")], actor="agent")
    with pytest.raises(StoryGraphError, match="cycle"):
        apply(root, cfg, [_link("n0003", "n0004", "audience"), _link("n0004", "n0003", "audience")],
              actor="agent")
    g = apply(root, cfg, [_link("n0003", "n0004"), _link("n0001", "n0004", "related"),
                          _link("n0004", "n0003", "related")], actor="agent")
    assert len(g.links) == 5


def test_huge_integers_are_refused_with_store_errors_and_leave_nothing(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    before = _graph_bytes(root, cfg)
    snaps = sorted(p.name for p in (store_dir(root, cfg) / "snapshots").iterdir())
    for op in ({"op": "set_lane", "id": "n0001", "order_kind": "audience", "lane": 10 ** 5000},
               {"op": "move_node", "id": "n0001", "parent": None, "order": 10 ** 5000},
               {"op": "set_lane", "id": "n0001", "order_kind": "audience", "lane": 10 ** 9 + 1},
               {"op": "set_lane", "id": "n0001", "order_kind": "audience", "lane": -1}):
        with pytest.raises(StoryGraphError) as info:
            apply(root, cfg, [op], actor="agent")
        assert type(info.value) is StoryGraphError
    for call in (lambda: apply(root, cfg, [_add("movement", "B")], actor="agent", expected_revision=10 ** 5000),
                 lambda: apply(root, cfg, [_add("movement", "B")], actor="agent", expected_revision=-1),
                 lambda: undo(root, cfg, expected_revision=10 ** 5000)):
        with pytest.raises(StoryGraphError):
            call()
    assert _graph_bytes(root, cfg) == before
    assert sorted(p.name for p in (store_dir(root, cfg) / "snapshots").iterdir()) == snaps
    g = apply(root, cfg, [{"op": "set_lane", "id": "n0001", "order_kind": "audience", "lane": 10 ** 9}],
              actor="agent")
    assert g.nodes["n0001"].lanes == {"audience": 10 ** 9}


def test_a_hand_edited_huge_node_id_does_not_break_the_next_id_bump(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    big = "n" + "9" * 5000

    def edit(d):
        node = d["nodes"].pop("n0001")
        node["id"] = big
        d["nodes"][big] = node
    _edit_graph(root, cfg, edit)
    g = apply(root, cfg, [_add("movement", "B")], actor="agent")
    assert big in g.nodes and len(g.nodes) == 2


def test_undo_depth_reaches_100(tmp_path):
    root, cfg = _project(tmp_path)
    for _ in range(100):
        apply(root, cfg, [{"op": "add_node", "level": "movement", "title": "m", "parent": None}], actor="agent")
    for i in range(100):
        g = undo(root, cfg)
        assert len(g.nodes) == 99 - i
    assert load(root, cfg).nodes == {}
    with pytest.raises(StoryGraphError, match="nothing to undo"):
        undo(root, cfg)


def test_undo_skips_a_stack_entry_whose_snapshot_is_gone(tmp_path):
    root, cfg = _project(tmp_path)
    for t in ("A", "B", "C"):
        apply(root, cfg, [_add("movement", t)], actor="agent")
    (store_dir(root, cfg) / "snapshots" / "2.json").unlink()
    g = undo(root, cfg)
    assert [n.title for n in g.nodes.values()] == ["A"]
    assert g.extra["undo_stack"] == [0]
    (store_dir(root, cfg) / "snapshots" / "0.json").unlink()
    with pytest.raises(StoryGraphError, match="nothing to undo"):
        undo(root, cfg)


def test_undo_keeps_current_top_level_unknown_fields(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    _edit_graph(root, cfg, lambda d: d.update(illmater={"project": "x"}))
    apply(root, cfg, [_add("movement", "B")], actor="agent")
    _edit_graph(root, cfg, lambda d: d.update(illmater={"project": "y"}, other=1))
    g = undo(root, cfg)
    assert list(g.nodes) == ["n0001"]
    assert g.extra["illmater"] == {"project": "y"} and g.extra["other"] == 1
    assert g.extra["undo_stack"] == [0]


def test_delete_refuses_a_folder_shared_with_another_node(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A"), _add("movement", "B")], actor="agent")
    _edit_graph(root, cfg, lambda d: d["nodes"]["n0002"].update(folder=d["nodes"]["n0001"]["folder"]))
    before = _graph_bytes(root, cfg)
    base = store_dir(root, cfg)
    with pytest.raises(StoryGraphError) as info:
        apply(root, cfg, [{"op": "delete_node", "id": "n0001"}], actor="agent")
    assert "n0001" in str(info.value) and "n0002" in str(info.value)
    assert _graph_bytes(root, cfg) == before and (base / "nodes" / "n0001-a").is_dir()
    assert not (base / "removed").exists()


def test_lock_file_is_mode_644(tmp_path):
    root, cfg = _project(tmp_path)
    old = os.umask(0o077)
    try:
        apply(root, cfg, [_add("movement", "A")], actor="agent")
        assert ((store_dir(root, cfg) / ".lock").stat().st_mode & 0o777) == 0o644
    finally:
        os.umask(old)


def _origin(nid, file="story/outline.md", **kw):
    return {"op": "add_origin", "id": nid, "file": file, "path": "wiki/story/outline.md",
            "anchor": "Beats", "sha256": "ab" * 32, **kw}


def test_add_origin_appends_and_checks_the_file_path(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    g = apply(root, cfg, [_origin("n0001"), _origin("n0001", "images/a/b.png")], actor="agent")
    assert [o.file for o in g.nodes["n0001"].origins] == ["story/outline.md", "images/a/b.png"]
    assert g.nodes["n0001"].origins[0].anchor == "Beats"
    before = _graph_bytes(root, cfg)
    for bad in ("", "../x.md", "story/../../x", "/etc/passwd", "a//b", "./a", "a\\b", "a/."):
        with pytest.raises(StoryGraphError, match="add_origin"):
            apply(root, cfg, [_origin("n0001", bad)], actor="agent")
    with pytest.raises(StoryGraphError, match="add_origin"):
        apply(root, cfg, [_origin("n9999")], actor="agent")
    with pytest.raises(StoryGraphError, match="add_origin.*sha256"):
        apply(root, cfg, [{**_origin("n0001"), "sha256": 3}], actor="agent")
    assert _graph_bytes(root, cfg) == before


def test_set_wiki_state_never_touches_state(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    g = apply(root, cfg, [{"op": "set_wiki_state", "id": "n0001", "wiki_state": "owner-established"}],
              actor="agent")
    assert g.nodes["n0001"].wiki_state == "owner-established" and g.nodes["n0001"].state == "proposed"
    g = apply(root, cfg, [{"op": "set_wiki_state", "id": "n0001", "wiki_state": None}], actor="agent")
    assert g.nodes["n0001"].wiki_state is None
    with pytest.raises(StoryGraphError, match="set_wiki_state"):
        apply(root, cfg, [{"op": "set_wiki_state", "id": "n0001", "wiki_state": "canon"}], actor="agent")


def test_a_whole_tree_with_origins_and_links_in_one_apply_is_one_undo(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "Existing")], actor="agent")
    ops = [dict(_add("movement", "Act"), ref="m"),
           dict(_add("scene", "Scene", "@m"), ref="s"),
           dict(_add("beat", "Beat", "@s"), ref="b"),
           dict(_add("beat", "Beat 2", "@s", after="@b"), ref="b2"),
           _origin("@b"), _origin("@s", "story/s.md"),
           _link("@b", "@b2"),
           {"op": "group_alternates", "members": ["@b", "@b2"]}]
    g = apply(root, cfg, ops, actor="agent", expected_revision=1)
    assert g.revision == 2 and len(g.nodes) == 5
    by_title = {n.title: n for n in g.nodes.values()}
    assert by_title["Scene"].parent == by_title["Act"].id
    assert by_title["Beat 2"].order == 1 and by_title["Beat"].origins[0].file == "story/outline.md"
    assert "ref" not in json.dumps(to_dict_nodes(g))
    g = undo(root, cfg)
    assert sorted(n.title for n in g.nodes.values()) == ["Existing"] and g.revision == 3
    assert layout_report(root, cfg) == []
    assert sorted(p.name for p in (store_dir(root, cfg) / "removed").iterdir()) == [
        "n0002-act", "n0003-scene", "n0004-beat", "n0005-beat-2"]


def to_dict_nodes(g):
    from vizzer.story_graph_model import to_dict
    return to_dict(g)["nodes"]


def test_unknown_or_duplicate_refs_are_refused_and_nothing_is_written(tmp_path):
    root, cfg = _project(tmp_path)
    for ops in ([dict(_add("movement", "A"), ref="m"), _add("scene", "S", "@nope")],
                [_add("scene", "S", "@m"), dict(_add("movement", "A"), ref="m")],
                [dict(_add("movement", "A"), ref="m"), dict(_add("movement", "B"), ref="m")],
                [dict(_add("movement", "A"), ref="")], [dict(_add("movement", "A"), ref=3)]):
        with pytest.raises(StoryGraphError, match="ref|nope|'m'"):
            apply(root, cfg, ops, actor="agent")
    assert list(root.iterdir()) == []
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    before = _graph_bytes(root, cfg)
    with pytest.raises(StoryGraphError, match="@nope"):
        apply(root, cfg, [dict(_add("movement", "B"), ref="b"), _link("@b", "@nope", "related")], actor="agent")
    assert _graph_bytes(root, cfg) == before


def test_ref_on_a_non_add_node_op_or_a_bad_ref_is_a_store_error(tmp_path):
    root, cfg = _project(tmp_path)
    apply(root, cfg, [_add("movement", "A")], actor="agent")
    before = _graph_bytes(root, cfg)
    node = next(iter(load(root, cfg).nodes))
    bad = ([{"op": "rename_node", "id": node, "title": "t", "ref": "x"},
            {"op": "rename_node", "id": "@x", "title": "u"}],
           [{"op": "rename_node", "id": node, "title": "t", "ref": 5}],
           [{"op": "rename_node", "id": node, "title": "t", "ref": [1]}],
           [{"op": "add_origin", "id": node, "file": "story/a.md", "path": "p", "anchor": "",
             "sha256": "x", "ref": "@"}],
           [dict(_add("movement", "B"), ref=["m"])], [dict(_add("movement", "B"), ref=None)],
           [dict(_add("movement", "B"), ref={})], [dict(_add("movement", "B"), ref=True)])
    for ops in bad:
        with pytest.raises(StoryGraphError, match="ref"):
            apply(root, cfg, ops, actor="agent")
    assert _graph_bytes(root, cfg) == before

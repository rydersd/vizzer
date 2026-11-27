import copy
import json
import re

import pytest

from vizzer.story_graph_model import (
    SCHEMA, StoryGraphFormatError, empty_graph, from_dict, to_dict,
    validate, new_id, children, Link,
)


def _node(nid, level, parent=None, order=0, **kw):
    d = {"id": nid, "level": level, "title": nid, "parent": parent, "order": order,
         "state": "proposed", "wiki_state": None, "folder": f"nodes/{nid}", "lanes": {},
         "selected": [], "origins": []}
    d.update(kw)
    return d


def _graph(*nodes, links=(), alternates=(), **top):
    data = to_dict(empty_graph())
    data["nodes"] = {n["id"]: n for n in nodes}
    data["links"] = list(links)
    data["alternates"] = list(alternates)
    suffixes = [int(m.group(1)) for i in list(data["nodes"]) + [x["id"] for x in data["links"]]
                + [x["id"] for x in data["alternates"]] for m in [re.search(r"(\d{1,12})$", i)] if m]
    data["next_id"] = max(suffixes, default=0) + 1
    data.update(top)
    return from_dict(data)


def _link(lid, s, t, kind="causal", **kw):
    return {"id": lid, "source": s, "target": t, "kind": kind, "label": "", **kw}


def _group(gid, members, chosen=None, **kw):
    return {"id": gid, "members": members, "chosen": chosen, **kw}


def test_round_trip_preserves_unknown_fields():
    data = to_dict(empty_graph()); data["illmater"] = {"project": "x"}
    data["nodes"] = {"n0001": {**_node("n0001", "movement"), "illmater_id": "abc"}}
    assert to_dict(from_dict(data)) == data


def test_parent_must_be_exactly_one_level_above():
    g = _graph(_node("n0001", "movement"), _node("n0002", "beat", parent="n0001"))
    assert any("n0002" in p and "scene" in p for p in validate(g))


def test_node_cannot_be_its_own_ancestor():
    g = _graph(_node("n0001", "scene", parent="n0002"), _node("n0002", "scene", parent="n0001"))
    problems = validate(g)
    assert any("ancestor" in p and "n0001" in p for p in problems)


def test_causal_cycle_is_reported():
    g = _graph(_node("n0001", "movement"), _node("n0002", "movement"),
               links=[_link("l0001", "n0001", "n0002"), _link("l0002", "n0002", "n0001")])
    cyc = [p for p in validate(g) if "cycle" in p]
    assert len(cyc) == 1 and "n0001" in cyc[0] and "n0002" in cyc[0]


def test_related_cycle_is_allowed():
    g = _graph(_node("n0001", "movement"), _node("n0002", "movement"),
               links=[_link("l0001", "n0001", "n0002", "related"),
                      _link("l0002", "n0002", "n0001", "related")])
    assert validate(g) == []


def test_alternates_must_share_parent_and_level():
    g = _graph(_node("n0001", "movement"), _node("n0002", "movement"),
               _node("n0003", "scene", parent="n0001"), _node("n0004", "scene", parent="n0002"),
               _node("n0005", "beat", parent="n0003"),
               alternates=[_group("a0001", ["n0003", "n0004"]),
                           _group("a0002", ["n0003", "n0005"])])
    problems = validate(g)
    assert any("a0001" in p and "parent" in p for p in problems)
    assert any("a0002" in p and "level" in p for p in problems)
    assert any("a0003" in p and "fewer" in p for p in validate(
        _graph(_node("n0001", "movement"), alternates=[_group("a0003", ["n0001"])])))


def test_node_in_two_alternate_groups_is_reported():
    g = _graph(_node("n0001", "movement"), _node("n0002", "movement"), _node("n0003", "movement"),
               alternates=[_group("a0001", ["n0001", "n0002"]), _group("a0002", ["n0002", "n0003"])])
    assert any("n0002" in p and "a0001" in p and "a0002" in p for p in validate(g))


def test_chosen_must_be_a_member():
    g = _graph(_node("n0001", "movement"), _node("n0002", "movement"), _node("n0003", "movement"),
               alternates=[_group("a0001", ["n0001", "n0002"], chosen="n0003")])
    assert any("chosen" in p and "n0003" in p for p in validate(g))


def test_new_id_never_reuses():
    g = empty_graph()
    assert new_id(g, "n") == "n0001"
    assert new_id(g, "n") == "n0002"
    assert g.next_id == 3
    g.next_id = 10000
    assert new_id(g, "l") == "l10000"


def test_from_dict_rejects_wrong_schema():
    data = to_dict(empty_graph()); data["schema"] = 2
    with pytest.raises(StoryGraphFormatError) as e:
        from_dict(data)
    assert "2" in str(e.value) and "1" in str(e.value)


def test_schema_must_be_exactly_the_int_one():
    for bad in (True, 1.0, "1", None, [1]):
        data = to_dict(empty_graph()); data["schema"] = bad
        with pytest.raises(StoryGraphFormatError) as e:
            from_dict(data)
        assert repr(bad) in str(e.value) and "1" in str(e.value)


def test_unknown_fields_on_links_and_groups_survive():
    data = to_dict(empty_graph())
    data["nodes"] = {"n0001": _node("n0001", "movement"), "n0002": _node("n0002", "movement")}
    data["links"] = [_link("l0001", "n0001", "n0002", illmater_edge="e1")]
    data["alternates"] = [_group("a0001", ["n0001", "n0002"], illmater_group="g1")]
    out = to_dict(from_dict(data))
    assert out == data
    assert out["links"][0]["illmater_edge"] == "e1"
    assert out["alternates"][0]["illmater_group"] == "g1"


def test_wiki_state_must_be_a_state_or_none():
    bad = _graph(_node("n0001", "movement", wiki_state="canon"))
    assert any("n0001" in p and "wiki_state" in p for p in validate(bad))
    assert validate(_graph(_node("n0001", "movement", wiki_state=None))) == []
    assert validate(_graph(_node("n0001", "movement", wiki_state="open"))) == []


def test_validate_reports_unknowns_dangling_and_selected_separators():
    g = _graph(_node("n0001", "movement", state="canon"), _node("n0002", "arc"),
               _node("n0003", "scene", parent="n9999", selected=["a/b.png"]),
               links=[_link("l0001", "n0001", "n8888", "weird")])
    text = "\n".join(validate(g))
    for needle in ("canon", "arc", "n9999", "a/b.png", "n8888", "weird"):
        assert needle in text


def test_validate_terminates_on_self_and_long_cycles():
    g = _graph(_node("n0001", "movement"), _node("n0002", "movement"), _node("n0003", "movement"),
               links=[_link("l0001", "n0001", "n0001", "audience"),
                      _link("l0002", "n0001", "n0002", "audience"),
                      _link("l0003", "n0002", "n0003", "audience"),
                      _link("l0004", "n0003", "n0001", "audience")])
    assert any("cycle" in p for p in validate(g))


def test_to_dict_is_deterministic_and_children_sorted():
    g = _graph(_node("n0001", "movement", zeta=1, alpha=2),
               _node("n0003", "scene", parent="n0001", order=2),
               _node("n0002", "scene", parent="n0001", order=1), zz=1, aa=2)
    a, b = to_dict(g), to_dict(g)
    assert json.dumps(a) == json.dumps(b)
    assert list(a) == ["schema", "revision", "next_id", "nodes", "links",
                       "alternates", "unplaced", "aa", "zz"]
    assert list(a["nodes"]["n0001"]) == ["id", "level", "title", "parent", "order", "state",
                                         "wiki_state", "folder", "lanes", "selected",
                                         "origins", "alpha", "zeta"]
    assert [n.id for n in children(g, "n0001")] == ["n0002", "n0003"]
    assert [n.id for n in children(g, None)] == ["n0001"]
    assert SCHEMA == 1


def test_to_dict_bytes_do_not_depend_on_node_insertion_order():
    nodes = [_node("n0001", "movement"), _node("n0002", "movement"), _node("n0003", "movement")]
    g1 = _graph(*nodes)
    g2 = _graph(*reversed(nodes))
    assert list(g2.nodes) != list(g1.nodes)
    assert json.dumps(to_dict(g1)) == json.dumps(to_dict(g2))
    assert list(to_dict(g2)["nodes"]) == ["n0001", "n0002", "n0003"]


def test_link_and_alternate_list_order_is_kept():
    g = _graph(_node("n0001", "movement"), _node("n0002", "movement"),
               links=[_link("l0002", "n0001", "n0002", "related"),
                      _link("l0001", "n0002", "n0001", "related")])
    assert [l["id"] for l in to_dict(g)["links"]] == ["l0002", "l0001"]


def _doc():
    data = to_dict(empty_graph())
    data["nodes"] = {"n0001": _node("n0001", "movement"), "n0002": _node("n0002", "movement")}
    data["links"] = [_link("l0001", "n0001", "n0002")]
    data["alternates"] = [_group("a0001", ["n0001", "n0002"])]
    data["nodes"]["n0001"]["origins"] = [{"file": "f", "path": "p", "anchor": "", "sha256": "h"}]
    return data


def _set(path, value):
    data = _doc()
    cur = data
    for k in path[:-1]:
        cur = cur[k][0] if k in ("links", "alternates", "origins") else cur[k]
    cur[path[-1]] = value
    return data


def test_from_dict_type_checks_every_field():
    cases = [
        (("nodes", "n0001", "parent"), ["x"], "n0001"),
        (("nodes", "n0001", "selected"), [5], "n0001"),
        (("nodes", "n0001", "selected"), "abc", "n0001"),
        (("nodes", "n0001", "id"), 5, "n0001"),
        (("nodes", "n0001", "level"), 3, "n0001"),
        (("nodes", "n0001", "title"), None, "n0001"),
        (("nodes", "n0001", "state"), ["proposed"], "n0001"),
        (("nodes", "n0001", "folder"), 7, "n0001"),
        (("nodes", "n0001", "wiki_state"), 4, "n0001"),
        (("nodes", "n0001", "order"), True, "n0001"),
        (("nodes", "n0001", "order"), "1", "n0001"),
        (("nodes", "n0001", "lanes"), {"causal": "x"}, "n0001"),
        (("nodes", "n0001", "lanes"), {"causal": True}, "n0001"),
        (("nodes", "n0001", "lanes"), [], "n0001"),
        (("nodes", "n0001", "origins"), ["x"], "n0001"),
        (("nodes", "n0001", "origins"), {}, "n0001"),
        (("nodes", "n0001", "origins", "sha256"), 5, "n0001"),
        (("nodes", "n0001", "origins", "file"), None, "n0001"),
        (("nodes", "n0001"), ["x"], "n0001"),
        (("nodes",), [], "nodes"),
        (("links", "source"), ["n0001"], "l0001"),
        (("links", "target"), 3, "l0001"),
        (("links", "kind"), None, "l0001"),
        (("links", "label"), 3, "l0001"),
        (("links", "id"), 3, "link"),
        (("links",), {}, "links"),
        (("links",), ["x"], "link"),
        (("alternates", "members"), [["n0001"], "n0001"], "a0001"),
        (("alternates", "members"), "n0001", "a0001"),
        (("alternates", "chosen"), 3, "a0001"),
        (("alternates", "id"), 3, "alternate"),
        (("alternates",), {}, "alternates"),
        (("revision",), True, "revision"),
        (("revision",), 1.5, "revision"),
        (("next_id",), "1", "next_id"),
        (("unplaced",), [3], "unplaced"),
        (("unplaced",), "n0001", "unplaced"),
    ]
    for path, value, name in cases:
        if path[0] == "nodes" and len(path) == 4:
            data = _doc(); data["nodes"]["n0001"]["origins"][0][path[3]] = value
        elif path[0] == "nodes" and len(path) == 3:
            data = _doc(); data["nodes"][path[1]][path[2]] = value
        elif path[0] == "nodes" and len(path) == 2:
            data = _doc(); data["nodes"][path[1]] = value
        elif path[0] in ("links", "alternates") and len(path) == 2:
            data = _doc(); data[path[0]][0][path[1]] = value
        elif path[0] in ("links", "alternates") and value == ["x"]:
            data = _doc(); data[path[0]] = value
        else:
            data = _doc(); data[path[0]] = value
        with pytest.raises(StoryGraphFormatError) as e:
            from_dict(data)
        assert name in str(e.value), (path, value, str(e.value))
    data = _doc(); data["nodes"]["n0001"]["lanes"] = {"causal": "x"}
    with pytest.raises(StoryGraphFormatError) as e:
        from_dict(data)
    assert "lanes" in str(e.value)


def test_from_dict_error_names_the_field():
    data = _doc(); data["nodes"]["n0001"]["parent"] = ["x"]
    with pytest.raises(StoryGraphFormatError) as e:
        from_dict(data)
    assert "n0001" in str(e.value) and "parent" in str(e.value)


def test_duplicate_alternate_members_are_reported():
    g = _graph(_node("n0001", "movement"), alternates=[_group("a0001", ["n0001", "n0001"])])
    assert any("a0001" in p and ("duplicate" in p or "distinct" in p) for p in validate(g))


def test_movement_with_parent_message():
    g = _graph(_node("n0001", "movement"), _node("n0002", "movement", parent="n0001"))
    msgs = [p for p in validate(g) if "n0002" in p]
    assert any("a movement must have no parent" in p for p in msgs)
    assert not any("must be a no parent" in p for p in msgs)


def test_from_dict_does_not_alias_the_input():
    data = _doc()
    data["illmater"] = {"project": "x"}
    data["nodes"]["n0001"]["illmater_id"] = {"a": [1]}
    data["links"][0]["meta"] = {"k": []}
    before = copy.deepcopy(data)
    g = from_dict(data)
    g.extra["illmater"]["project"] = "changed"
    g.nodes["n0001"].extra["illmater_id"]["a"].append(2)
    g.links[0].extra["meta"]["k"].append(1)
    g.nodes["n0001"].selected.append("z.png")
    g.nodes["n0001"].lanes["causal"] = 1
    assert data == before


def test_optional_keys_default_on_load():
    data = {"schema": 1, "revision": 0, "next_id": 3, "nodes": {
        "n0001": {"id": "n0001", "level": "movement", "title": "t", "parent": None,
                  "order": 0, "state": "proposed", "folder": "nodes/n0001-t"}}}
    g = from_dict(data)
    n = g.nodes["n0001"]
    assert (n.wiki_state, n.lanes, n.selected, n.origins) == (None, {}, [], [])
    assert (g.links, g.alternates, g.unplaced) == ([], [], [])
    out = to_dict(g)
    assert out["nodes"]["n0001"]["wiki_state"] is None
    assert out["nodes"]["n0001"]["lanes"] == {} and out["links"] == []
    d2 = _doc()
    del d2["links"][0]["label"]; del d2["alternates"][0]["chosen"]
    g2 = from_dict(d2)
    assert g2.links[0].label == "" and g2.alternates[0].chosen is None
    assert to_dict(g2)["links"][0]["label"] == ""


def test_required_keys_are_refused_when_missing():
    for key in ("schema", "revision", "next_id", "nodes"):
        d = _doc(); del d[key]
        with pytest.raises(StoryGraphFormatError):
            from_dict(d)
    for key in ("id", "level", "title", "parent", "order", "state", "folder"):
        d = _doc(); del d["nodes"]["n0001"][key]
        with pytest.raises(StoryGraphFormatError):
            from_dict(d)
    for key in ("id", "source", "target", "kind"):
        d = _doc(); del d["links"][0][key]
        with pytest.raises(StoryGraphFormatError):
            from_dict(d)
    for key in ("id", "members"):
        d = _doc(); del d["alternates"][0][key]
        with pytest.raises(StoryGraphFormatError):
            from_dict(d)
    for key in ("file", "path", "anchor", "sha256"):
        d = _doc(); del d["nodes"]["n0001"]["origins"][0][key]
        with pytest.raises(StoryGraphFormatError):
            from_dict(d)


def test_next_id_must_exceed_existing_id_suffixes():
    g = _graph(_node("n0005", "movement"), next_id=5)
    assert any("next_id" in p and "5" in p for p in validate(g))
    g = _graph(_node("n0001", "movement"), _node("n0002", "movement"),
               links=[_link("l0007", "n0001", "n0002", "related")], next_id=7)
    assert any("next_id" in p for p in validate(g))
    assert not any("next_id" in p for p in validate(_graph(_node("n0005", "movement"), next_id=6)))


def test_unplaced_is_checked():
    g = _graph(_node("n0001", "movement"), _node("n0002", "scene", parent="n0001"),
               _node("n0003", "scene"), _node("n0004", "scene"),
               unplaced=["n0001", "n0002", "n9999", "n0003"])
    text = validate(g)
    assert any("unplaced" in p and "n0001" in p and "movement" in p for p in text)
    assert any("unplaced" in p and "n0002" in p and "parent" in p for p in text)
    assert any("unplaced" in p and "n9999" in p for p in text)
    assert any("n0004" in p and "unplaced" in p for p in text)
    assert not any("n0003" in p for p in text)


def test_validate_never_raises_on_huge_id():
    huge = "n" + "9" * 5000
    g = _graph(_node(huge, "movement"))
    problems = validate(g)
    assert problems and all(len(p) < 400 for p in problems)
    assert not any("next_id" in p for p in problems)


def test_bad_id_format_is_reported():
    g = _graph(_node("n01", "movement"), _node("x0001", "movement"),
               _node("n0002", "movement"), _node("n0003", "movement"),
               links=[_link("n0004", "n0002", "n0003", "related")],
               alternates=[_group("a1", ["n0002", "n0003"])])
    text = "\n".join(validate(g))
    for needle in ("n01", "x0001", "n0004", "a1"):
        assert needle in text
    assert "id format" in text
    ok = _graph(_node("n" + "1" * 12, "movement"), next_id=10**12 + 1)
    assert not any("id format" in p for p in validate(ok))
    too_long = _graph(_node("n" + "1" * 13, "movement"))
    assert any("id format" in p for p in validate(too_long))


def _deep_list(depth):
    v = []
    for _ in range(depth):
        v = [v]
    return v


def test_deeply_nested_extra_is_a_format_error():
    data = to_dict(empty_graph()); data["illmater"] = _deep_list(900)
    with pytest.raises(StoryGraphFormatError) as e:
        from_dict(data)
    assert "nested too deeply" in str(e.value)


def test_nested_extra_and_lanes_are_byte_stable():
    a = _node("n0001", "movement", lanes={"causal": 1, "audience": 2},
              meta={"z": {"b": 1, "a": [{"y": 1, "x": 2}]}, "a": 0})
    b = _node("n0001", "movement", lanes={"audience": 2, "causal": 1},
              meta={"a": 0, "z": {"a": [{"x": 2, "y": 1}], "b": 1}})
    ga, gb = _graph(a), _graph(b)
    assert json.dumps(to_dict(ga)) == json.dumps(to_dict(gb))
    assert list(to_dict(ga)["nodes"]["n0001"]["lanes"]) == ["audience", "causal"]
    ga.nodes["n0001"].extra["meta"]["z"][1] = 1
    to_dict(ga)  # non-string key must not raise
    gl = _graph(_node("n0001", "movement", m=[3, 1, 2]))
    assert to_dict(gl)["nodes"]["n0001"]["m"] == [3, 1, 2]


def test_to_dict_output_does_not_alias_graph():
    g = _graph(_node("n0001", "movement", meta={"k": [1]}), zz={"q": [1]})
    g.links.append(Link("l0001", "n0001", "n0001", "related", "", {"e": {"f": [1]}}))
    out = to_dict(g)
    out["zz"]["q"].append(2)
    out["nodes"]["n0001"]["meta"]["k"].append(2)
    out["links"][0]["e"]["f"].append(2)
    out["nodes"]["n0001"]["selected"].append("x")
    assert g.extra["zz"]["q"] == [1]
    assert g.nodes["n0001"].extra["meta"]["k"] == [1]
    assert g.links[0].extra["e"]["f"] == [1]
    assert g.nodes["n0001"].selected == []


def test_bad_lane_key_is_reported():
    g = _graph(_node("n0001", "movement", lanes={"cut": 1}))
    assert any("n0001" in p and "lanes" in p and "cut" in p for p in validate(g))
    assert validate(_graph(_node("n0001", "movement", lanes={"causal": 1, "audience": 0}))) == []


def test_duplicate_and_colliding_ids_are_reported():
    g = _graph(_node("n0001", "movement"), _node("n0002", "movement"),
               links=[_link("l0001", "n0001", "n0002", "related"),
                      _link("l0001", "n0002", "n0001", "related"),
                      _link("n0002", "n0002", "n0001", "related")],
               alternates=[_group("a0001", ["n0001", "n0002"]),
                           _group("a0001", ["n0001", "n0002"]),
                           _group("l0001", ["n0001", "n0002"])])
    text = validate(g)
    assert any("duplicate link id" in p and "l0001" in p for p in text)
    assert any("duplicate alternate group id" in p and "a0001" in p for p in text)
    assert any("n0002" in p and "more than one" in p for p in text)
    assert any("l0001" in p and "more than one" in p for p in text)


def test_folder_must_be_nodes_slash_one_component():
    for bad in ("n0001", "nodes", "nodes/", "nodes/../x", "nodes/./x", "nodes/a/b", "/etc/x",
                "../nodes/x", "nodes\\x", ""):
        g = _graph(_node("n0001", "movement", folder=bad))
        assert any("n0001" in p and "folder" in p for p in validate(g)), bad
    assert validate(_graph(_node("n0001", "movement", folder="nodes/n0001-act one"))) == []


def test_two_nodes_may_not_share_a_folder():
    g = _graph(_node("n0001", "movement", folder="nodes/same"),
               _node("n0002", "movement", folder="nodes/same"))
    problems = validate(g)
    assert any("n0001" in p and "n0002" in p and "folder" in p for p in problems)


def test_from_dict_copy_true_does_not_alias_the_input():
    data = to_dict(_graph(_node("n1", "movement", lanes={"a": 1}, selected=["x"]),
                          extra_top={"k": [1, 2]}))
    g = from_dict(data)
    data["nodes"]["n1"]["lanes"]["a"] = 99
    data["nodes"]["n1"]["selected"].append("y")
    data["extra_top"]["k"].append(3)
    assert g.nodes["n1"].lanes == {"a": 1} and g.nodes["n1"].selected == ["x"]
    assert g.extra["extra_top"] == {"k": [1, 2]}


def test_from_dict_copy_false_gives_equal_output():
    data = to_dict(_graph(_node("n1", "movement", lanes={"a": 1}, selected=["x"]),
                          extra_top={"k": [1, 2]}))
    assert to_dict(from_dict(copy.deepcopy(data), copy=False)) == to_dict(from_dict(data))
    with pytest.raises(StoryGraphFormatError):
        from_dict({"schema": 99}, copy=False)
    with pytest.raises(TypeError):
        from_dict(data, False)  # copy is keyword-only

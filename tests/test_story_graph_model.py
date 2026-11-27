import pytest

from vizzer.story_graph_model import (
    SCHEMA, StoryGraphFormatError, empty_graph, from_dict, to_dict,
    validate, new_id, children,
)


def _node(nid, level, parent=None, order=0, **kw):
    d = {"id": nid, "level": level, "title": nid, "parent": parent, "order": order,
         "state": "proposed", "wiki_state": None, "folder": nid, "lanes": {},
         "selected": [], "origins": []}
    d.update(kw)
    return d


def _graph(*nodes, links=(), alternates=(), **top):
    data = to_dict(empty_graph())
    data["nodes"] = {n["id"]: n for n in nodes}
    data["links"] = list(links)
    data["alternates"] = list(alternates)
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
               links=[_link("l1", "n0001", "n0001", "audience"),
                      _link("l2", "n0001", "n0002", "audience"),
                      _link("l3", "n0002", "n0003", "audience"),
                      _link("l4", "n0003", "n0001", "audience")])
    assert any("cycle" in p for p in validate(g))


def test_to_dict_is_deterministic_and_children_sorted():
    g = _graph(_node("n0001", "movement"), _node("n0003", "scene", parent="n0001", order=2),
               _node("n0002", "scene", parent="n0001", order=1))
    assert list(to_dict(g)) == ["schema", "revision", "next_id", "nodes", "links",
                                "alternates", "unplaced"]
    assert [n.id for n in children(g, "n0001")] == ["n0002", "n0003"]
    assert [n.id for n in children(g, None)] == ["n0001"]
    assert SCHEMA == 1

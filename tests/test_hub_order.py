"""Owner project ordering is persisted and accepts only hub-origin requests."""
import json

from test_hub import ask, figures_project, work, write_headers
from test_hub_families import listed, served
from vizzer import hub, hub_registry


def post(port, project, after=None, headers=None):
    return ask(port, "/api/order", "POST", json.dumps({"project": project, "after": after}),
               write_headers(port) if headers is None else headers)


def shown_ids(made):
    return [row["id"] for row in made.payload()["projects"]]


def test_the_owners_order_survives_a_restart(tmp_path, served):
    for name in ("Alpha", "Beta", "Gamma"):
        figures_project(tmp_path, name, work("building"))
    made, port = served
    made.scan_facts()
    payload, rows = listed(port)
    assert not payload["ordered"]
    a, b, c = (rows[name]["id"] for name in ("Alpha", "Beta", "Gamma"))
    status, body = post(port, c)
    assert status == 200 and json.loads(body)["projects"] == [c, a, b]
    # The ones behind the last placed one still follow the order they had by themselves.
    assert {p.id: p.place for p in hub_registry.load()} == {c: 0, a: None, b: None}
    hub_registry.set_hidden(c, True)
    assert post(port, b)[0] == 200
    restarted = hub.Hub(made.supervisor, made.watcher)
    restarted.scan_facts()
    assert restarted.payload()["ordered"]
    assert shown_ids(restarted) == [b, c, a]


def test_a_move_keeps_every_other_move_and_hidden_places(tmp_path, served):
    for name in ("Alpha", "Beta", "Gamma", "Hidden"):
        figures_project(tmp_path, name, work("building"))
    made, port = served
    made.scan_facts()
    rows = listed(port)[1]
    a, b, c, h = (rows[name]["id"] for name in ("Alpha", "Beta", "Gamma", "Hidden"))
    for project, after in ((a, None), (h, a), (b, h), (c, b)):
        assert post(port, project, after)[0] == 200
    hub_registry.set_hidden(h, True)
    # A second page that still shows A, B, C moves B after C, once C went first elsewhere.
    assert post(port, c, None)[0] == 200
    assert post(port, b, c)[0] == 200
    hub_registry.set_hidden(h, False)
    made.scan_facts()
    assert shown_ids(made) == [c, b, a, h]


def test_only_the_hub_page_can_change_the_order(tmp_path, served):
    figures_project(tmp_path, "Alpha", work("building"))
    made, port = served
    made.scan_facts()
    project_id = hub_registry.load()[0].id
    before = hub_registry.registry_path().read_bytes()
    assert post(port, project_id, headers={})[0] == 403
    assert post(port, project_id, headers=write_headers(port, Origin="http://evil.example"))[0] == 403
    for project, after in ((project_id, project_id), ("unknown", None), (project_id, "unknown"),
                           (None, None), ([project_id], None), (project_id, 3)):
        assert post(port, project, after)[0] == 400
    assert hub_registry.registry_path().read_bytes() == before


def test_legacy_registry_and_invalid_place(tmp_path, served):
    import pytest
    figures_project(tmp_path, "Alpha", work("building"))
    path = hub_registry.registry_path()
    document = json.loads(path.read_text())
    document["projects"][0].pop("place")
    path.write_text(json.dumps(document))
    assert hub_registry.load()[0].place is None
    for invalid in (True, -1, 1.5, "first"):
        document["projects"][0]["place"] = invalid
        path.write_text(json.dumps(document))
        with pytest.raises(hub_registry.HubError):
            hub_registry.load()


def test_order_rejects_oversized_json_without_writing(tmp_path, served):
    figures_project(tmp_path, "Alpha", work("building"))
    made, port = served
    made.scan_facts()
    before = hub_registry.registry_path().read_bytes()
    body = json.dumps({"project": "x" * 65536, "after": None})
    assert ask(port, "/api/order", "POST", body, write_headers(port))[0] == 400
    assert hub_registry.registry_path().read_bytes() == before

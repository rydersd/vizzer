"""Owner project ordering is persisted and accepts only hub-origin requests."""
import json

from test_hub import ask, figures_project, work, write_headers
from test_hub_families import listed, served
from vizzer import hub, hub_registry


def post(port, ids, headers=None):
    return ask(port, "/api/order", "POST", json.dumps({"projects": ids}),
               write_headers(port) if headers is None else headers)


def test_the_owners_order_survives_a_restart(tmp_path, served):
    for name in ("Alpha", "Beta", "Gamma"):
        figures_project(tmp_path, name, work("building"))
    made, port = served
    made.scan_facts()
    payload, rows = listed(port)
    assert not payload["ordered"]
    a, b, c = (rows[name]["id"] for name in ("Alpha", "Beta", "Gamma"))
    assert post(port, [c, a])[0] == 200
    hub_registry.set_hidden(c, True)
    assert post(port, [b])[0] == 200
    restarted = hub.Hub(made.supervisor, made.watcher)
    restarted.scan_facts()
    payload = restarted.payload()
    assert payload["ordered"]
    assert [row["id"] for row in payload["projects"]] == [b, c, a]
    assert next(row for row in payload["projects"] if row["id"] == c)["hidden"]
    assert [p.place for p in sorted(hub_registry.load(), key=lambda p: p.place)] == [0, 1, 2]


def test_only_the_hub_page_can_change_the_order(tmp_path, served):
    figures_project(tmp_path, "Alpha", work("building"))
    made, port = served
    made.scan_facts()
    project_id = hub_registry.load()[0].id
    before = hub_registry.registry_path().read_bytes()
    assert post(port, [project_id], {})[0] == 403
    assert post(port, [project_id], write_headers(port, Origin="http://evil.example"))[0] == 403
    assert post(port, [project_id, project_id])[0] == 400
    assert post(port, ["unknown"])[0] == 400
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
    body = json.dumps({"projects": ["x" * 65536]})
    assert ask(port, "/api/order", "POST", body, write_headers(port))[0] == 400
    assert hub_registry.registry_path().read_bytes() == before

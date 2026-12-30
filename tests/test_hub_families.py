"""Hiding projects on the hub and grouping them. Story: hub-hide-and-group-projects.md."""
import json
import threading

import pytest

from test_hub import ask, figures_project, work, write_headers
from vizzer import hub, hub_registry, hub_servers, hub_watch
from vizzer.cli import main


@pytest.fixture
def served():
    supervisor = hub_servers.Supervisor(hub_registry.load)
    made = hub.Hub(supervisor, hub_watch.Watcher(hub_registry.load))
    server = hub.make_server(0, made, csrf_token="token")
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield made, server.server_address[1]
    server.shutdown()
    server.server_close()
    supervisor.close()


def listed(port):
    payload = json.loads(ask(port, "/api/projects")[1])
    return payload, {row["name"]: row for row in payload["projects"]}


def test_a_hidden_project_leaves_the_list_and_its_totals(tmp_path, served):
    made, port = served
    figures_project(tmp_path, "Busy", work("building"))
    figures_project(tmp_path, "Resting", work("building", "building"))
    made.scan_facts()
    payload, rows = listed(port)
    assert payload["summary"]["inProgress"]["value"] == 3
    root = next(p.root for p in hub_registry.load() if p.name == "Resting")
    before = {path: path.read_bytes() for path in root.rglob("*") if path.is_file()}

    # The answer that follows already has it, without waiting for the next scan.
    route = f"/api/projects/{rows['Resting']['id']}/"
    assert ask(port, route + "hide", "POST", "", write_headers(port))[0] == 200
    payload, rows = listed(port)
    assert rows["Resting"]["hidden"] and not rows["Busy"]["hidden"]
    assert payload["summary"]["inProgress"]["value"] == 1
    assert payload["summary"]["projects"] == 1
    assert rows["Resting"]["watch"]
    assert before == {path: path.read_bytes() for path in root.rglob("*") if path.is_file()}

    # Other changes to the list keep it hidden, and so does a restart, which reads the file.
    hub_registry.set_watch("Resting", False)
    assert {p.name: p.hidden for p in hub_registry.load()} == {"Busy": False, "Resting": True}
    assert ask(port, route + "show", "POST", "", write_headers(port))[0] == 200
    assert listed(port)[0]["summary"]["inProgress"]["value"] == 3


def test_only_the_hub_page_can_hide_a_project(tmp_path, served, monkeypatch):
    made, port = served
    figures_project(tmp_path, "Safe", work("building"))
    made.scan_facts()
    route = f"/api/projects/{listed(port)[1]['Safe']['id']}/hide"
    for headers in ({"Origin": f"http://127.0.0.1:{port}"},
                    write_headers(port, Origin="http://evil.example")):
        assert ask(port, route, "POST", "", headers)[0] == 403
    assert ask(port, "/api/projects/unknown/hide", "POST", "", write_headers(port))[0] == 404
    assert ask(port, route)[0] == 404
    assert not hub_registry.load()[0].hidden

    def refuse(*args):
        raise PermissionError("no write access")
    monkeypatch.setattr(hub_registry, "_write_projects", refuse)
    status, body = ask(port, route, "POST", "", write_headers(port))[:2]
    assert status == 500 and "could not be saved" in body
    assert not listed(port)[1]["Safe"]["hidden"]


def test_projects_are_ordered_by_family(tmp_path, served, capsys):
    made, port = served
    for name in ("Alone", "Zinc", "Tin", "Oak"):
        figures_project(tmp_path, name, work("building"))
    # A list written before families existed still loads.
    path = hub_registry.registry_path()
    document = json.loads(path.read_text())
    for entry in document["projects"]:
        entry.pop("family"), entry.pop("hidden")
    path.write_text(json.dumps(document))
    made.scan_facts()
    assert list(listed(port)[1]) == ["Alone", "Oak", "Tin", "Zinc"]

    for name, family in (("Zinc", "metal"), ("Tin", " metal "), ("Oak", "Wood")):
        assert main(["hub", "family", name, family]) == 0
    made.scan_facts()
    assert [(row["family"], name) for name, row in listed(port)[1].items()] == [
        ("metal", "Tin"), ("metal", "Zinc"), ("Wood", "Oak"), ("", "Alone")]
    assert main(["hub", "family", "Oak"]) == 0
    made.scan_facts()
    assert list(listed(port)[1]) == ["Tin", "Zinc", "Alone", "Oak"]
    capsys.readouterr()
    assert main(["hub", "family", "Nobody", "metal"]) == 2
    assert "unknown project" in capsys.readouterr().out

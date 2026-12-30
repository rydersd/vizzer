"""Hiding projects on the hub and grouping them. Story: hub-hide-and-group-projects.md."""
import json
import threading
import time

import pytest

from test_hub import ask, figures_project, work, write_headers
from vizzer import hub, hub_registry, hub_servers, hub_watch
from vizzer.cli import main
from vizzer.file_lock import exclusive_file_lock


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


def test_the_list_answers_while_a_change_waits_to_be_saved(tmp_path, served):
    made, port = served
    figures_project(tmp_path, "Slow", work("building"))
    # Another project's name never stands in for the id the page sends.
    wanted = hub_registry.load()[0].id
    path = hub_registry.registry_path()
    document = json.loads(path.read_text())
    document["projects"].insert(0, {**document["projects"][0], "id": "other", "name": wanted})
    path.write_text(json.dumps(document))
    made.scan_facts()
    answers = []
    change = threading.Thread(target=lambda: answers.append(
        ask(port, f"/api/projects/{wanted}/hide", "POST", "", write_headers(port))[0]))
    with exclusive_file_lock(path.with_name(".hub.lock")):
        change.start()
        time.sleep(0.3)
        started = time.monotonic()
        assert not listed(port)[1]["Slow"]["hidden"]
        assert time.monotonic() - started < 1
        assert not answers
    change.join(10)
    assert answers == [200]
    assert {p.id: p.hidden for p in hub_registry.load()} == {"other": False, wanted: True}


def test_a_list_read_before_a_change_never_replaces_it(tmp_path, served):
    made, port = served
    figures_project(tmp_path, "Busy", work("building"))
    made.scan_facts()
    project_id = hub_registry.load()[0].id
    real, changed = made._projects, []

    def read_then_change():
        projects = real()
        if not changed:
            changed.append(True)
            made.set_hidden(project_id, True)
        return projects
    made._projects = read_then_change
    made.scan_facts()
    assert listed(port)[1]["Busy"]["hidden"]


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

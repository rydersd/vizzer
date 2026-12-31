"""Next-step suggestions use the project's graph and planning state."""

from vizzer import hub_facts


VOCAB = {"statuses": [
    {"name": "broken", "role": "active"},
    {"name": "bug-gap", "role": "active"},
    {"name": "doing", "role": "active"},
    {"name": "available", "role": "ready"},
    {"name": "idea", "role": "ready"},
    {"name": "parked", "role": "hold"},
    {"name": "shipped", "done": True},
]}


def story(name, status, deps=()):
    return {"id": "story:" + name, "title": name, "status": status, "deps": list(deps)}


def test_suggested_order_and_reasons():
    graph = {"vocab": VOCAB, "items": [
        story("idea", "idea"), story("ready", "available"),
        story("foundation", "available"), story("blocked", "available", ["story:foundation"]),
        story("active", "doing"), story("bug", "bug-gap"),
    ]}
    result = hub_facts.next_steps(graph, {})
    assert [item["id"] for item in result] == [
        "story:bug", "story:active", "story:foundation", "story:ready", "story:idea"]
    assert result[2]["unblocks"] == 1
    assert "unblocks 1 story" in result[2]["reason"]
    assert all(item["reason"] for item in result)
    placed = hub_facts.next_steps(graph, {}, {"order": ["story:idea", "story:missing"]})
    assert [item["id"] for item in placed][:2] == ["story:idea", "story:bug"]


def test_waiting_and_parked_stories_are_left_out():
    graph = {"vocab": VOCAB, "items": [
        story("parked", "parked"), story("unknown", "unrecognized"),
        story("done", "shipped"), story("deferred", "available"),
        story("waiting", "available", ["story:parked"]),
        story("active", "doing", ["story:parked"]),
        story("bug", "bug-gap", ["story:missing"]),
        story("free", "available", ["story:done"]),
    ]}
    result = hub_facts.next_steps(graph, {}, {"defer": ["story:deferred"]})
    assert [item["id"] for item in result] == ["story:bug", "story:active", "story:free"]


def _project(tmp_path):
    import json
    from test_hub import figures_project
    root = figures_project(tmp_path, "Steps", [])
    graph = {"vocab": VOCAB, "items": [story("one", "available"),
             story("two", "available"), story("three", "available")]}
    (root / "vizzer/vizzer-graph.json").write_text(json.dumps(graph))
    return root


def _post(port, project_id, revision, order, headers=None):
    import json
    from test_hub import ask, write_headers
    return ask(port, f"/api/projects/{project_id}/next-steps", "POST",
               json.dumps({"revision": revision, "order": order}),
               write_headers(port) if headers is None else headers)


from test_hub_families import served, listed


def test_the_order_is_saved_in_the_projects_planning_file(tmp_path, served):
    import json
    from vizzer import hub_registry, planning
    from vizzer.config import Config
    root = _project(tmp_path)
    cfg = Config({})
    initial, _ = planning.read_overlay(cfg, root)
    initial["state"] = {"promote": ["story:one"], "defer": ["story:three"],
                        "order": ["story:missing", "story:one"]}
    planning._write_overlay(root / "vizzer/planning-overlay.json", initial)
    made, port = served
    made.scan_facts()
    project_id = hub_registry.load()[0].id
    status, body = _post(port, project_id, 0, ["story:two", "story:three"])
    assert status == 200
    steps = json.loads(body)["nextSteps"]
    assert [row["id"] for row in steps["lists"]["mine"]] == ["story:two", "story:one"]
    assert steps["revision"] == 1 and steps["total"] == 2
    saved, _ = planning.read_overlay(cfg, root)
    assert saved["state"] == {"promote": ["story:one"], "defer": ["story:three"],
                              "order": ["story:two", "story:three", "story:missing", "story:one"]}
    assert saved["history"][-1]["revision"] == 1
    assert listed(port)[1]["Steps"]["nextSteps"] == steps


def test_a_stale_or_unwritable_file_changes_nothing(tmp_path, served, monkeypatch):
    import json
    from vizzer import hub_registry, planning
    root = _project(tmp_path)
    made, port = served
    made.scan_facts()
    project_id = hub_registry.load()[0].id
    assert _post(port, project_id, 0, ["story:two"])[0] == 200
    path = root / "vizzer/planning-overlay.json"
    before = path.read_bytes()
    status, body = _post(port, project_id, 0, ["story:one"])
    assert status == 409
    assert json.loads(body)["nextSteps"]["lists"]["mine"][0]["id"] == "story:two"
    assert _post(port, project_id, 1, ["story:absent"])[0] == 400
    assert _post(port, project_id, 1, ["story:one"], {})[0] == 403
    def refuse(*args):
        raise PermissionError("read only")
    monkeypatch.setattr(planning, "_write_overlay", refuse)
    assert _post(port, project_id, 1, ["story:one"])[0] == 500
    assert path.read_bytes() == before
    assert listed(port)[1]["Steps"]["nextSteps"]["revision"] == 1


def test_next_prints_the_owners_order(tmp_path, served, capsys):
    import json
    from vizzer import hub_registry
    from vizzer.cli import main
    root = _project(tmp_path)
    made, port = served
    made.scan_facts()
    assert _post(port, hub_registry.load()[0].id, 0, ["story:two"])[0] == 200
    assert main(["next", "--root", str(root), "--json", "--limit", "2"]) == 0
    rows = json.loads(capsys.readouterr().out)
    assert [row["id"] for row in rows] == ["story:two", "story:one"]
    assert all(row["title"] and row["reason"] for row in rows)
    assert main(["next", "--root", str(tmp_path / "no-graph")]) == 1
    assert "no readable graph" in capsys.readouterr().out


def test_project_vocabulary_and_transitive_dependencies():
    graph = {"vocab": {"statuses": [
        {"name": "defect", "role": "regression"},
        {"name": "concept", "role": "ready", "emoji": "💡"},
        {"name": "prepared", "role": "ready"},
        {"name": "working", "role": "active"}]}, "items": [
            story("foundation", "prepared"), story("middle", "prepared", ["story:foundation"]),
            story("last", "prepared", ["story:middle"]), story("concept", "concept"),
            story("defect", "defect", ["story:missing"])]}
    rows = hub_facts.next_steps(graph, {})
    assert [row["id"] for row in rows] == ["story:defect", "story:foundation", "story:concept"]
    assert rows[1]["unblocks"] == 2


def test_lists_are_bounded_and_planning_changes_are_read_on_refresh(tmp_path, served):
    import json
    from vizzer import hub_registry, planning
    from vizzer.config import Config
    root = _project(tmp_path)
    graph_path = root / "vizzer/vizzer-graph.json"
    graph = json.loads(graph_path.read_text())
    graph["items"] = [story(f"step-{n:02}", "available") for n in range(20)]
    graph_path.write_text(json.dumps(graph))
    made, port = served
    made.scan_facts()
    steps = listed(port)[1]["Steps"]["nextSteps"]
    assert steps["total"] == 20
    assert all(len(rows) == 12 for rows in steps["lists"].values())
    cfg = Config({})
    planning.place_order(cfg, root, ["story:step-19"], {row["id"] for row in graph["items"]},
                         expected_revision=0)
    made.scan_facts()
    steps = listed(port)[1]["Steps"]["nextSteps"]
    assert steps["revision"] == 1
    assert steps["lists"]["mine"][0]["id"] == "story:step-19"
    assert steps["lists"]["mine"][0]["placed"]
    assert steps["lists"]["suggested"][0]["id"] == "story:step-00"
    assert hub_registry.load()


def test_symlinked_planning_path_is_refused(tmp_path, served):
    from vizzer import hub_registry
    root = _project(tmp_path)
    outside = tmp_path / "outside.json"
    outside.write_text("private")
    (root / "vizzer/planning-overlay.json").symlink_to(outside)
    made, port = served
    made.scan_facts()
    steps = listed(port)[1]["Steps"]["nextSteps"]
    assert steps["error"]
    assert _post(port, hub_registry.load()[0].id, 0, ["story:one"])[0] == 500
    assert outside.read_text() == "private"


def test_older_background_read_cannot_restore_a_previous_order(tmp_path, served, monkeypatch):
    import threading
    from vizzer import hub_registry
    _project(tmp_path)
    made, port = served
    made.scan_facts()
    project_id = hub_registry.load()[0].id
    read_done, finish = threading.Event(), threading.Event()
    original = made._figures
    def delayed(root):
        result = original(root)
        read_done.set()
        assert finish.wait(10)
        return result
    monkeypatch.setattr(made, "_figures", delayed)
    scan = threading.Thread(target=made.scan_facts)
    scan.start()
    try:
        assert read_done.wait(10)
        assert _post(port, project_id, 0, ["story:two"])[0] == 200
    finally:
        finish.set()
        scan.join(10)
    steps = listed(port)[1]["Steps"]["nextSteps"]
    assert steps["revision"] == 1
    assert steps["lists"]["mine"][0]["id"] == "story:two"


def test_large_graph_counts_transitive_waiters_without_recursion():
    items = [story("0", "available")]
    items.extend(story(str(i), "available", [f"story:{i - 1}"]) for i in range(1, 1500))
    rows = hub_facts.next_steps({"vocab": VOCAB, "items": items}, {})
    assert len(rows) == 1
    assert rows[0]["id"] == "story:0" and rows[0]["unblocks"] == 1499


def test_step_urls_require_a_running_project_and_story_route(tmp_path, served, monkeypatch):
    from types import SimpleNamespace
    root = _project(tmp_path)
    page = root / "vizzer/views/constellation.html"
    page.parent.mkdir(parents=True)
    page.write_text('<meta name="vizzer-story-route" content="#constellation?story=">')
    made, port = served
    made.scan_facts()
    assert listed(port)[1]["Steps"]["nextSteps"]["lists"]["mine"][0]["url"] is None
    monkeypatch.setattr(made.supervisor, "status", lambda project: SimpleNamespace(
        state="running", url="http://127.0.0.1:1234/", detail=""))
    url = listed(port)[1]["Steps"]["nextSteps"]["lists"]["mine"][0]["url"]
    assert url == "http://127.0.0.1:1234/#constellation?story=story%3Aone"


def test_the_status_words_decide_not_their_pictures():
    graph = {"vocab": {"statuses": [
        {"name": "bug-gap", "role": "active", "emoji": "🔥"},
        {"name": "building", "role": "active", "emoji": "🔨"},
        {"name": "ready", "role": "ready", "emoji": "🐛"},
        {"name": "idea", "role": "ready", "emoji": "✨"}]}, "items": [
            story("a", "idea"), story("b", "ready"), story("c", "building"), story("d", "bug-gap")]}
    assert [row["reason"] for row in hub_facts.next_steps(graph, {})] == [
        "Bug", "In progress", "Ready to build", "Idea"]


def test_a_placed_story_that_is_gone_breaks_nothing(tmp_path):
    import pytest
    from vizzer import planning
    from vizzer.config import Config
    from vizzer.model import Graph, Item
    cfg, known = Config({}), {"story:one", "story:gone"}
    planning.place_order(cfg, tmp_path, ["story:gone", "story:one"], known, expected_revision=0)
    graph = Graph(items=[Item(id="story:one", title="One", status="ready")])
    overlay, _ = planning.read_overlay(cfg, tmp_path, graph)
    assert overlay["state"]["order"] == ["story:one"]
    # What happened stays on record, and the map can save its next change.
    assert overlay["history"][-1]["state"]["order"] == ["story:gone", "story:one"]
    planning.place_order(cfg, tmp_path, ["story:one"], {"story:one"}, expected_revision=1)
    assert planning.read_overlay(cfg, tmp_path, graph)[0]["revision"] == 2
    # A list that is full gives up stories that are gone, and never one that is still there.
    many = [f"story:{n}" for n in range(planning.MAX_ITEMS)]
    planning.place_order(cfg, tmp_path, many, set(many), expected_revision=2)
    overlay = planning.place_order(cfg, tmp_path, ["story:one"], {"story:one", *many[:-1]}, expected_revision=3)
    assert overlay["state"]["order"] == ["story:one", *many[:-1]]
    with pytest.raises(planning.PlanningError, match="exceeds"):
        planning.place_order(cfg, tmp_path, ["story:new"], {"story:new", "story:one", *many}, expected_revision=4)
    with pytest.raises(planning.PlanningError, match="unknown"):
        planning.place_order(cfg, tmp_path, ["story:gone"], {"story:one"}, expected_revision=4)


def test_a_save_never_uses_settings_that_changed_meanwhile(tmp_path, served, monkeypatch):
    from vizzer import hub, hub_registry
    root = _project(tmp_path)
    config = root / "vizzer/vizzer.toml"
    made, port = served
    original = hub._parsed

    def changed_right_after(path, *args):
        result = original(path, *args)
        if path == config:
            config.write_text(config.read_text() + '\n[planning]\noverlay_path = "vizzer/elsewhere.json"\n')
        return result
    monkeypatch.setattr(hub, "_parsed", changed_right_after)
    made.scan_facts()
    monkeypatch.setattr(hub, "_parsed", original)
    project_id = hub_registry.load()[0].id
    assert _post(port, project_id, 0, ["story:two"])[0] == 500
    assert not (root / "vizzer/planning-overlay.json").exists()
    made.scan_facts()
    assert _post(port, project_id, 0, ["story:two"])[0] == 200
    assert (root / "vizzer/elsewhere.json").exists()
    # Settings that cannot be read do not send the order to the usual place either.
    config.write_text("not toml")
    made.scan_facts()
    assert _post(port, project_id, 1, ["story:one"])[0] == 500
    assert not (root / "vizzer/planning-overlay.json").exists()


def test_one_project_being_saved_does_not_hold_up_another(tmp_path):
    import threading
    from vizzer.cli import _mutation_guard
    first, second = tmp_path / "first", tmp_path / "second"
    first.mkdir(), second.mkdir()
    entered = threading.Event()

    def save(root):
        with _mutation_guard(root):
            entered.set()
    with _mutation_guard(first):
        other = threading.Thread(target=save, args=(second,), daemon=True)
        other.start()
        assert entered.wait(5)
        entered.clear()
        same = threading.Thread(target=save, args=(first,), daemon=True)
        same.start()
        assert not entered.wait(.2)
    assert entered.wait(5)

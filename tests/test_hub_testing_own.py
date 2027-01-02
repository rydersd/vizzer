"""The hub can supply a read-only testing page from the same count reading."""
import base64
from contextlib import closing
import hashlib
import http.client
import json
import re
import threading

from test_hub import ask, figures_project, snapshot
from test_hub_families import listed, served
from test_hub_testing import add_page, project_with_checks, scan, scan_testing, write_graph
from test_results_record import case, junit
from vizzer import hub_computers, hub_registry, hub_servers, hub_testing, test_results
from vizzer.render import testing as testing_render


def own_copy(root, **fields):
    project = next(p for p in hub_registry.load() if p.root == root)
    return hub_registry._set(project.id, engine="own", **fields)


def page_props(html):
    return json.loads(re.search(r'<script id="vizzer-props" type="application/json">(.*?)</script>', html, re.S)[1])


def test_the_hub_shows_the_page_of_a_project_with_its_own_copy(tmp_path, served, monkeypatch):
    made, port = served
    root, commit, _ = project_with_checks(tmp_path, manual=1)
    (root / "vizzer/views/testing.html").unlink()
    own_copy(root, id="project / one")
    real = hub_testing.collect
    calls = []

    def counted(*args, **kwargs):
        calls.append(kwargs.get("refresh", False))
        return real(*args, **kwargs)

    monkeypatch.setattr(hub_testing, "collect", counted)
    monkeypatch.setattr(testing_render, "collect", counted)
    before = snapshot(root)
    count = scan(made)
    address = "/testing/project%20%2F%20one"
    assert count == {"ready": 3, "held": 1, "minutes": 6, "error": "", "url": None, "page": address}
    assert listed(port)[1]["Checks"]["testing"] == count
    with closing(http.client.HTTPConnection("127.0.0.1", port)) as connection:
        connection.request("GET", address)
        response = connection.getresponse()
        assert response.status == 200
        html = response.read().decode()
        assert response.getheader("Cache-Control") == "no-store"
        assert response.getheader("X-Frame-Options") == "DENY"
        assert response.getheader("X-Content-Type-Options") == "nosniff"
        policy = response.getheader("Content-Security-Policy")
        assert "default-src 'none'" in policy and "'unsafe-inline'" not in policy
        for content in re.findall(r"<(?:script|style)>(.*?)</(?:script|style)>", html, re.S):
            digest = base64.b64encode(hashlib.sha256(content.encode()).digest()).decode()
            assert "'sha256-" + digest + "'" in policy
    props = page_props(html)
    assert props["fromHub"] and props["stories"]["story:draw"]["file"] == "draw.md"
    assert count["ready"] == sum(len(group["rows"]) + group["waiting"] for group in props["nextReview"]["lists"])
    assert "<title>viz-Checks · Testing</title>" in html and "--type-scale" in html
    assert calls == [False] and snapshot(root) == before
    assert ask(port, address, headers={"Host": "example.invalid"})[0] == 421
    assert ask(port, "/testing/unknown")[0] == 404

    failed = junit(tmp_path, "failed.xml", cases=case("test_save", "<failure/>", classname="tests.test_draw.TestDraw"),
                   stamp="2027-01-01T12:00:00Z")
    test_results.add(root, [failed], commit, "desktop")
    before = snapshot(root)
    count = scan(made)
    status, html = ask(port, address)
    assert status == 200 and count["ready"] == 2
    groups = page_props(html)["nextReview"]["lists"]
    assert count["ready"] == sum(len(group["rows"]) + group["waiting"] for group in groups)
    assert calls == [False, False] and snapshot(root) == before


def test_who_has_no_page_from_the_hub(tmp_path, served, monkeypatch):
    made, port = served
    enabled = "[reviews]\nenabled = true\n"
    shared = figures_project(tmp_path, "Project 1", config=enabled)
    disabled = figures_project(tmp_path, "Project 2")
    existing = figures_project(tmp_path, "Project 3", config=enabled)
    empty = figures_project(tmp_path, "Project 4", config=enabled)
    for root in (shared, disabled, existing, empty):
        write_graph(root)
    for root in (disabled, existing, empty):
        own_copy(root)
    add_page(existing)
    calls = []
    real = hub_testing.collect
    monkeypatch.setattr(hub_testing, "collect", lambda *a, **kw: calls.append(a[2]) or real(*a, **kw))
    made.scan_facts()
    scan_testing(made)
    payload, rows = listed(port)
    assert set(calls) == {existing, empty}
    assert rows["Project 1"]["testing"] is None and rows["Project 2"]["testing"] is None
    assert rows["Project 3"]["testing"]["ready"] == 0
    for name in ("Project 1", "Project 2", "Project 3"):
        row = rows[name]
        assert row["testing"] is None or row["testing"]["page"] is None
        assert ask(port, "/testing/" + row["id"])[0] == 404
    row = rows["Project 4"]
    address = row["testing"]["page"]
    assert row["testing"]["ready"] == 0 and ask(port, address)[0] == 200
    document = hub_computers.own_list(payload)
    wire = next(r for r in hub_computers.checked_list(document) if r["id"] == row["id"])
    assert "page" not in wire["testing"] and wire["testing"]["url"] is None
    next(r for r in document["projects"] if r["id"] == row["id"])["testing"]["page"] = None
    assert wire in hub_computers.checked_list(document)
    remote, = hub_computers.remote_rows({"peer": {"name": "Peer", "projects": [wire], "reason": "", "asOf": None}})
    assert remote["testing"]["page"] is None and ask(port, "/testing/" + remote["id"])[0] == 404
    monkeypatch.setattr(made.supervisor, "status", lambda _: hub_servers.ServerStatus(
        "running", "http://127.0.0.1:9000/constellation.html"))
    running = listed(port)[1]
    assert running["Project 3"]["testing"]["url"] == "http://127.0.0.1:9000/testing.html"
    assert running["Project 4"]["testing"]["url"] is None

    add_page(empty)
    scan_testing(made)
    assert listed(port)[1]["Project 4"]["testing"]["page"] is None and ask(port, address)[0] == 404
    (empty / "vizzer/views/testing.html").unlink()
    scan_testing(made)
    assert ask(port, address)[0] == 200
    hub_registry.remove(row["id"])
    scan_testing(made)
    assert made.testing.value(empty) is None and ask(port, address)[0] == 404


def test_a_slow_project_is_read_less_often(tmp_path, monkeypatch):
    slow = figures_project(tmp_path, "Project 1", config="[reviews]\nenabled = true\n")
    fast = figures_project(tmp_path, "Project 2", config="[reviews]\nenabled = true\n")
    add_page(slow)
    own_copy(fast)
    for root in (slow, fast):
        write_graph(root)
    now = [0.0]
    reader = hub_testing.Reader(clock=lambda: now[0])
    read = reader._read
    calls = []

    def reading(project):
        calls.append(project.root)
        value = read(project)
        if project.root == slow:
            now[0] += 4
        return value

    monkeypatch.setattr(reader, "_read", reading)
    projects = sorted(hub_registry.load(), key=lambda p: p.name)
    stop = threading.Event()
    reader.scan(projects, stop)
    previous = reader.value(slow)
    now[0] = 13
    reader.scan(projects, stop)
    assert calls == [slow, fast] and reader.value(slow) == previous
    now[0] = 14
    reader.scan(projects, stop)
    assert calls == [slow, fast, fast]
    now[0] = 43
    reader.scan(projects, stop)
    assert calls == [slow, fast, fast, fast] and reader.value(slow) == previous
    now[0] = 44
    reader.scan(projects, stop)
    assert calls == [slow, fast, fast, fast, slow]


def test_unreadable_records_take_the_page_away(tmp_path, served):
    made, port = served
    root = figures_project(tmp_path, "Project", config="[reviews]\nenabled = true\n")
    own_copy(root)
    write_graph(root)
    address = scan(made)["page"]
    assert ask(port, address)[0] == 200
    record = root / test_results.RECORD
    record.parent.mkdir(parents=True, exist_ok=True)
    record.write_text("broken")
    count = scan(made)
    assert count["error"] == hub_testing.ERROR and count["page"] is None
    assert ask(port, address) == (404, '{"error":"not found"}')
    record.unlink()
    assert scan(made)["page"] == address and ask(port, address)[0] == 200
    config = root / "vizzer/vizzer.toml"
    config.write_text(config.read_text().replace("enabled = true", "enabled = false"))
    assert scan(made) is None and ask(port, address)[0] == 404

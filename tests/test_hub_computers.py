"""The read-only hub protocol, with loopback HTTP and a fake Tailscale executable."""
from contextlib import contextmanager
from copy import deepcopy
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import http.client
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import threading
import time

import pytest

from test_hub import ask, figures_project, free_port, wait_for, work, write_headers
from vizzer import hub, hub_address, hub_computers, hub_facts, hub_registry, hub_servers, hub_share, hub_watch
from vizzer.cli import main


pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="Unix process groups and hub locks")
LOGIN = "owner@example.invalid"
MAIN = "main.example.invalid"
NORTH = "north.example.invalid"
SOUTH = "south.example.invalid"
NORTH_IP = "192.0.2.2"
SOUTH_IP = "192.0.2.3"


@pytest.fixture
def fake_tail(tmp_path, monkeypatch):
    def node(name, address, user=1, **extra):
        return {"ID": "node-" + name.split(".")[0], "DNSName": name + ".",
                "UserID": user, "TailscaleIPs": [address], **extra}

    folder = tmp_path / "fake-tail"
    folder.mkdir()
    status = {"BackendState": "Running", "Self": node(MAIN, "192.0.2.1"),
              "MagicDNSSuffix": "example.invalid",
              "User": {"1": {"LoginName": LOGIN}, "2": {"LoginName": "other@example.invalid"}},
              "Peer": {"north": node(NORTH, NORTH_IP), "south": node(SOUTH, SOUTH_IP),
                       "other": node("other.example.invalid", "192.0.2.4", 2),
                       "tagged": node("tagged.example.invalid", "192.0.2.5", Tags=["tag:device"])}}
    (folder / "status.json").write_text(json.dumps(status))
    executable = folder / "tailscale"
    executable.write_text(f"#!{sys.executable}\n" + r'''
import json, os, subprocess, sys
from pathlib import Path
folder = Path(__file__).parent
args = sys.argv[1:]
with (folder / "calls").open("a") as f:
    f.write(json.dumps(args) + "\n")
if args == ["status", "--json"]:
    print((folder / "status.json").read_text())
elif args == ["serve", "status", "--json"]:
    document = {}
    if (folder / "busy.json").exists():
        document = json.loads((folder / "busy.json").read_text())
    elif (folder / "publishing.json").exists() and not (folder / "unconfirmed").exists():
        published = json.loads((folder / "publishing.json").read_text())
        try:
            os.kill(published["wrapper"], 0)
        except ProcessLookupError:
            pass
        else:
            target = published["target"] if not (folder / "wrong-target").exists() else "http://127.0.0.1:1"
            document = {"Foreground": {"session": {"TCP": {"8471": {"HTTP": True}},
                "Web": {"main.example.invalid:8471": {"Handlers": {"/": {"Proxy": target}}}}}}}
    print(json.dumps(document))
elif len(args) == 3 and args[:2] == ["serve", "--http=8471"]:
    # Stand in for a shell wrapper and its real publishing program. The child
    # owns a listener so we can prove publication ended, even on a host that
    # does not promptly reap orphaned zombies.
    real = subprocess.Popen([sys.executable, "-c", """
import json, os, socket, sys, time
from pathlib import Path
folder = Path(sys.argv[1])
with socket.socket() as sock:
    sock.bind(('127.0.0.1', 0)); sock.listen()
    record = {'pid': os.getpid(), 'wrapper': os.getppid(), 'port': sock.getsockname()[1], 'target': sys.argv[2]}
    temporary = folder / 'publishing.tmp'
    temporary.write_text(json.dumps(record)); temporary.replace(folder / 'publishing.json')
    while True: time.sleep(.1)
""", str(folder), args[2]])
    sys.exit(real.wait())
else:
    sys.exit("unexpected Tailscale command")
''')
    executable.chmod(0o700)
    monkeypatch.setenv("PATH", str(folder) + os.pathsep + os.environ.get("PATH", ""))
    return folder


def make_hub(projects=hub_registry.load):
    made = hub.Hub(hub_servers.Supervisor(projects), hub_watch.Watcher(projects), projects)
    made.scan_facts()
    return made


@contextmanager
def worker(target, *args, **kwargs):
    stop = threading.Event()
    thread = threading.Thread(target=target, args=(stop, *args), kwargs=kwargs, daemon=True)
    thread.start()
    try:
        yield
    finally:
        stop.set()
        thread.join(5)
        assert not thread.is_alive()


@contextmanager
def serving(server):
    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": .02}, daemon=True)
    thread.start()
    try:
        yield server.server_address[1]
    finally:
        server.shutdown()
        server.server_close()
        thread.join(2)


def publication(folder):
    path = folder / "publishing.json"
    return wait_for(lambda: json.loads(path.read_text()) if path.exists() else None, 5)


def sharing_headers(**changes):
    return {"Host": MAIN + ":8471", "Tailscale-User-Login": LOGIN,
            "X-Forwarded-For": NORTH_IP, "X-Vizzer-Hub": "1", **changes}


def share_port(folder):
    return int(publication(folder)["target"].rsplit(":", 1)[1])


def test_nothing_is_published_without_the_command(fake_tail, capsys):
    made = make_hub()
    with worker(hub_share.run, made.payload, interval=.03, program=str(fake_tail / "tailscale")):
        time.sleep(.1)
        assert not (fake_tail / "publishing.json").exists()
        assert not (fake_tail / "calls").exists()
        assert main(["hub", "share", "unknown"]) == 2
        assert NORTH in capsys.readouterr().out
        assert hub_registry.computer_settings()["share"] is None
        assert main(["hub", "share", "tagged"]) == 2
        assert main(["hub", "share", "other"]) == 2
        # The running hub notices the command without a restart.
        assert main(["hub", "share", "north"]) == 0
        port = share_port(fake_tail)
        assert wait_for(lambda: ask(port, "/projects.json", headers=sharing_headers())[0] == 200, 3)
        # A signed-out identity must fail closed and give hub list a reason.
        status_file = fake_tail / "status.json"
        status = json.loads(status_file.read_text())
        status["BackendState"] = "NeedsLogin"
        with hub_address.recorded("http://127.0.0.1:8470/"):
            status_file.write_text(json.dumps(status))
            wait_for(lambda: "signed out" in hub_share.status_path().read_text(), 3)
            assert main(["hub", "list"]) == 0
            assert "signed out" in capsys.readouterr().out
        assert main(["hub", "share", "--off"]) == 0
        published = publication(fake_tail)["port"]
        wait_for(lambda: not listening(published), 3)


def test_only_the_named_computer_of_the_owner_gets_the_list(tmp_path, fake_tail):
    figures_project(tmp_path, "Local", work("shipped", "building"))
    made = make_hub()
    own = made.payload()["projects"][0]
    foreign = {**hub_computers.wire_row(own), "name": "Foreign"}
    assert main(["hub", "gather", "south"]) == 0
    made.refresh_computer_settings()
    made.set_computer_lists({"node-south": {"name": SOUTH, "projects": [foreign],
                                           "asOf": hub_computers.stamp(),
                                           "checkedAt": hub_computers.stamp(), "reason": ""}})
    assert len(made.payload()["projects"]) == 2
    assert main(["hub", "share", "north"]) == 0
    with worker(hub_share.run, made.payload, interval=.05, program=str(fake_tail / "tailscale")):
        port = share_port(fake_tail)
        for host in (MAIN, "main"):
            code, body = ask(port, "/projects.json", headers=sharing_headers(Host=host + ":8471"))
            assert code == 200
            [row] = json.loads(body)["projects"]
            assert row["name"] == "Local" and row["shipped"] == own["shipped"]
            assert "root" not in row and "url" not in body and "csrfToken" not in body
        for headers in (sharing_headers(**{"Tailscale-User-Login": "other@example.invalid"}),
                        sharing_headers(**{"X-Forwarded-For": SOUTH_IP}),
                        sharing_headers(**{"X-Forwarded-For": "192.0.2.5"}),
                        {"Host": MAIN + ":8471"}, {}):
            assert ask(port, "/projects.json", headers=headers) == (403, "")


def test_a_web_page_a_wrong_address_or_funnel_is_refused(fake_tail):
    assert main(["hub", "share", "north"]) == 0
    made = make_hub()
    with worker(hub_share.run, made.payload, interval=.05, program=str(fake_tail / "tailscale")):
        port = share_port(fake_tail)
        for header in ("Origin", "Sec-Fetch-Site", "Tailscale-Funnel-Request"):
            assert ask(port, "/projects.json", headers=sharing_headers(**{header: ""})) == (403, "")
        missing = sharing_headers()
        del missing["X-Vizzer-Hub"]
        assert ask(port, "/projects.json", headers=missing) == (403, "")
        assert ask(port, "/projects.json", headers=sharing_headers(**{"X-Vizzer-Hub": "0"})) == (403, "")
        for host in ("unknown.example.invalid:8471", MAIN, "127.0.0.1:8471", MAIN + ":8470"):
            assert ask(port, "/projects.json", headers=sharing_headers(Host=host)) == (403, "")
        for path in ("/", "/projects.json?", "//projects.json", "/api/projects"):
            assert ask(port, path, headers=sharing_headers()) == (404, "")
        for method in ("POST", "HEAD", "PUT", "OPTIONS"):
            assert ask(port, "/projects.json", method, headers=sharing_headers()) == (404, "")
        for duplicate in sharing_headers():
            with socket.create_connection(("127.0.0.1", port), timeout=2) as sock:
                pairs = list(sharing_headers().items()) + [(duplicate, sharing_headers()[duplicate])]
                request = "GET /projects.json HTTP/1.1\r\n" + "".join(f"{k}: {v}\r\n" for k, v in pairs) + "\r\n"
                sock.sendall(request.encode())
                with http.client.HTTPResponse(sock) as response:
                    response.begin()
                    assert response.status == 403 and response.read() == b""


def listening(port):
    with socket.socket() as sock:
        sock.settimeout(.1)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def test_publishing_ends_when_the_hub_is_killed(fake_tail):
    assert main(["hub", "share", "north"]) == 0
    # Exercise the actual hub startup and the helper's inherited pipe, not just
    # a graceful call to the sharing worker's finally block.
    # An occupied Serve port must be left alone.
    (fake_tail / "busy.json").write_text(json.dumps({"Foreground": {"other": {"TCP": {"8471": {}}}}}))
    made = make_hub()
    with worker(hub_share.run, made.payload, interval=.05, program=str(fake_tail / "tailscale")):
        wait_for(lambda: hub_share.status_path().exists() and "already published" in hub_share.status_path().read_text(), 3)
        assert not (fake_tail / "publishing.json").exists()
        (fake_tail / "busy.json").unlink()
        first = publication(fake_tail)
    wait_for(lambda: not listening(first["port"]), 3)
    (fake_tail / "publishing.json").unlink()
    source = str(Path(hub.__file__).resolve().parents[1])
    child = subprocess.Popen([sys.executable, "-m", "vizzer", "hub", "serve", "--port", str(free_port())],
                             env={**os.environ, "PYTHONPATH": source}, stdout=subprocess.DEVNULL)
    published = None
    try:
        published = publication(fake_tail)
        assert listening(published["port"])
        os.kill(published["wrapper"], 0)
        os.kill(published["pid"], 0)
        child.kill()
        child.wait(3)
        wait_for(lambda: not listening(published["port"]), 5)
    finally:
        if child.poll() is None:
            child.kill()
            child.wait(3)
        if published and listening(published["port"]):
            try:
                if os.getpgid(published["pid"]) == published["wrapper"]:
                    os.killpg(published["wrapper"], signal.SIGKILL)
            except ProcessLookupError:
                pass
    calls = [json.loads(line) for line in (fake_tail / "calls").read_text().splitlines()]
    assert all(call in (["status", "--json"], ["serve", "status", "--json"]) or
               call[:2] == ["serve", "--http=8471"] for call in calls)


@pytest.fixture
def gathering(tmp_path, fake_tail):
    figures_project(tmp_path, "Local", work("building"))
    local = hub_registry.load()[0]
    sources = {}
    for name, statuses in ((NORTH, ("building", "shipped")), (SOUTH, ("building", "building"))):
        project_name = name.split(".")[0].title()
        figures_project(tmp_path, project_name, work(*statuses))
        project = hub_registry.remove(project_name)
        # Same source id on three computers must still produce three cards.
        projects = lambda p=replace(project, id=local.id): [p]
        sources[name] = make_hub(projects)
    status_file = fake_tail / "status.json"
    status = json.loads(status_file.read_text())
    # One loopback listener stands in for both computers, dispatched by Host.
    for name in ("north", "south"):
        status["Peer"][name]["TailscaleIPs"] = ["127.0.0.1"]
    status_file.write_text(json.dumps(status))
    assert main(["hub", "gather", "north"]) == 0
    assert main(["hub", "gather", SOUTH]) == 0
    routes = {name: lambda source=source: hub_computers.own_list(source.payload()) for name, source in sources.items()}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            assert self.path == "/projects.json"
            assert self.headers["X-Vizzer-Hub"] == "1"
            route = routes[self.headers["Host"].rsplit(":", 1)[0]]
            reply = route()
            if reply is None:
                return  # lost connection
            if callable(reply):
                reply(self)
                return
            if isinstance(reply, tuple):
                status, body, headers = reply
            else:
                status, body, headers = 200, json.dumps(reply).encode(), {}
            self.send_response(status)
            for key, value in {"Content-Length": str(len(body)), **headers}.items():
                self.send_header(key, value)
            self.end_headers()
            try:
                self.wfile.write(body)
            except OSError:
                pass

    made = make_hub()
    with serving(ThreadingHTTPServer(("127.0.0.1", 0), Handler)) as remote_port:
        with serving(hub.make_server(0, made, csrf_token="token")) as port:
            yield made, port, sources, routes, remote_port, fake_tail


def gather_worker(made, remote_port, fake_tail, timeout=.25):
    return worker(hub_computers.run, made, interval=.08, timeout=timeout,
                  port=remote_port, program=str(fake_tail / "tailscale"))


def gathered(made):
    return {row["computer"]: row for row in made.payload()["projects"] if row.get("remote")}


def ready(made):
    return wait_for(lambda: gathered(made) if len(gathered(made)) == 2 and
                    all(not row["off"] for row in gathered(made).values()) else None, 4)


def test_the_list_equals_what_each_hub_reports(gathering):
    made, port, sources, _, remote_port, fake_tail = gathering
    with gather_worker(made, remote_port, fake_tail):
        rows = ready(made)
        payload = json.loads(ask(port, "/api/projects")[1])
        assert len({row["id"] for row in payload["projects"]}) == 3
        assert {row["computer"] for row in payload["projects"]} == {"main", "north", "south"}
        for name, source in sources.items():
            [expected] = source.payload()["projects"]
            row = rows[name.split(".")[0]]
            for key in (*hub_facts.FIGURES, "shippedRecently", "data", "name"):
                assert row[key] == expected[key]
            assert "root" not in row and "url" not in row
        assert payload["summary"]["inProgress"] == {"value": 4, "projects": 3}
        assert len(hub_computers.own_list(made.payload())["projects"]) == 1


def test_a_hanging_computer_never_delays_the_page(gathering):
    made, port, _, routes, remote_port, fake_tail = gathering
    entered, release, fine = threading.Event(), threading.Event(), threading.Event()
    south = routes[SOUTH]

    def hang():
        entered.set()
        release.wait(5)

    def other():
        fine.set()
        return south()

    routes[NORTH], routes[SOUTH] = hang, other
    try:
        with gather_worker(made, remote_port, fake_tail, timeout=.35):
            assert entered.wait(2) and fine.wait(.2), "requests must overlap"
            times = []
            for _ in range(9):
                start = time.perf_counter()
                assert ask(port, "/api/projects")[0] == 200
                times.append(time.perf_counter() - start)
            assert sorted(times)[len(times) // 2] < .06  # the usual request, on a machine that may be busy
            assert max(times) < 1  # none waits for the computer
            assert wait_for(lambda: gathered(made).get("south"), 2)["name"] == "South"
    finally:
        release.set()
    # A peer that keeps sending bytes just inside the socket timeout must still
    # lose its entire request at the total deadline.
    def trickle(handler):
        handler.send_response(200)
        handler.send_header("Content-Length", "30")
        handler.end_headers()
        try:
            for _ in range(30):
                handler.wfile.write(b" ")
                handler.wfile.flush()
                time.sleep(.04)
        except OSError:
            pass

    routes[NORTH] = lambda: trickle
    start = time.monotonic()
    with pytest.raises((OSError, ValueError, http.client.HTTPException)):
        hub_computers.fetch({"name": NORTH, "addresses": ["127.0.0.1"]},
                            timeout=.2, port=remote_port)
    assert time.monotonic() - start < .6


def test_a_computer_that_is_off_is_dated_and_left_out_of_the_totals(gathering):
    made, _, _, routes, remote_port, fake_tail = gathering
    with gather_worker(made, remote_port, fake_tail):
        before = ready(made)["north"]
        routes[NORTH] = lambda: None
        def offline():
            row = gathered(made).get("north")
            return row if row and row["off"] else None
        row = wait_for(offline, 3)
        assert row["asOf"] >= before["asOf"] and row["shipped"] == before["shipped"]
        time.sleep(.15)
        assert offline()["asOf"] == row["asOf"]
        summary = made.payload()["summary"]
        assert summary["offProjects"] == 1 and summary["projects"] == 3
        assert summary["inProgress"] == {"value": 3, "projects": 2}
        assert summary["openQuestions"]["projects"] == 2


def test_last_lists_survive_a_restart(gathering):
    made, _, _, routes, remote_port, fake_tail = gathering
    with gather_worker(made, remote_port, fake_tail):
        ready(made)
        wait_for(lambda: hub_computers.cache_path().exists(), 2)
    before = gathered(made)
    assert hub_computers.cache_path().stat().st_mode & 0o777 == 0o600
    routes[NORTH] = routes[SOUTH] = lambda: None
    restarted = make_hub()
    with gather_worker(restarted, remote_port, fake_tail):
        rows = wait_for(lambda: gathered(restarted) if len(gathered(restarted)) == 2 else None, 3)
        assert all(row["off"] and row["asOf"] == before[name]["asOf"] and
                   row["total"] == before[name]["total"] for name, row in rows.items())
        assert next(row for row in restarted.payload()["projects"] if not row.get("remote"))["computer"] == "main"


def test_hiding_and_moving_another_computers_project_stays_here(gathering):
    made, port, sources, _, remote_port, fake_tail = gathering
    registry = hub_registry.registry_path()
    with gather_worker(made, remote_port, fake_tail):
        row = ready(made)["north"]
        key = row["id"]
        headers = write_headers(port)
        assert ask(port, f"/api/projects/{key}/hide", "POST", "", headers)[0] == 200
        assert gathered(made)["north"]["hidden"]
        assert ask(port, f"/api/projects/{key}/show", "POST", "", headers)[0] == 200
        assert ask(port, "/api/order", "POST", json.dumps({"project": key, "after": None}), headers)[0] == 200
        assert made.payload()["projects"][0]["id"] == key
        for action, body in (("open", ""), ("next-steps", '{"revision":0,"order":[]}'), ("answer", "{}")):
            status, reply = ask(port, f"/api/projects/{key}/{action}", "POST", body, headers)
            assert status == 403 and "another computer" in json.loads(reply)["error"]
        assert not sources[NORTH].payload()["projects"][0]["hidden"]
        assert ask(port, f"/api/projects/{key}/hide", "POST", "", headers)[0] == 200
    restarted = make_hub()
    with gather_worker(restarted, remote_port, fake_tail):
        assert ready(restarted)["north"]["hidden"]
        assert restarted.payload()["projects"][0]["id"] == key
        assert main(["hub", "gather", "north", "--off"]) == 0
        wait_for(lambda: "north" not in gathered(restarted), 3)
        assert len(restarted.payload()["projects"]) == 2
    assert len(hub_registry.load()) == 1
    document = json.loads(registry.read_text())
    assert set(document) == {"schema", "projects"}
    assert hub_registry.computer_settings()["gather"] == [{"id": "node-south", "name": SOUTH}]


def test_a_malformed_list_leaves_the_others_correct(gathering):
    made, _, _, routes, remote_port, fake_tail = gathering
    north = routes[NORTH]
    with gather_worker(made, remote_port, fake_tail):
        before = ready(made)
        malformed = north()
        malformed["projects"][0]["total"] = "many"
        for invalid in (lambda: malformed, lambda: {"schema": 2, "projects": []},
                        lambda: (200, b"{}", {"Content-Length": str(hub_computers.MAX_ANSWER + 1)}),
                        lambda: (302, b"", {"Location": "http://127.0.0.1:1/"})):
            routes[NORTH] = invalid
            def bad():
                row = gathered(made).get("north")
                return row if row and "cannot be read" in row["computerError"] else None
            row = wait_for(bad, 3)
            assert row["off"] and row["total"] == before["north"]["total"]
            assert not gathered(made)["south"]["off"]
            assert gathered(made)["south"]["total"] == before["south"]["total"]
            routes[NORTH] = north
            ready(made)


def test_computer_identity_survives_a_rename_and_rejects_a_replacement(gathering):
    made, _, _, routes, remote_port, fake_tail = gathering
    assert main(["hub", "share", "north"]) == 0
    status_file = fake_tail / "status.json"
    renamed = "renamed.example.invalid"
    with gather_worker(made, remote_port, fake_tail), worker(
            hub_share.run, lambda: made.payload(own_only=True),
            interval=.05, program=str(fake_tail / "tailscale")):
        original = ready(made)["north"]
        published_port = share_port(fake_tail)
        assert wait_for(lambda: ask(published_port, "/projects.json",
                                    headers=sharing_headers(**{"X-Forwarded-For": "127.0.0.1"}))[0] == 200, 3)
        status = json.loads(status_file.read_text())
        status["Peer"]["renamed"] = {**status["Peer"]["north"], "DNSName": renamed + "."}
        status["Peer"]["north"] = {**status["Peer"]["north"], "ID": "node-new",
                                   "TailscaleIPs": ["127.0.0.2"]}
        routes[renamed] = routes[NORTH]
        status_file.write_text(json.dumps(status))
        renamed_row = wait_for(lambda: gathered(made).get("renamed"), 3)
        assert renamed_row["id"] == original["id"] and not renamed_row["off"]
        before = hub_registry.computer_settings()["gather"]
        north = next(c for c in before if c["id"] == "node-north")
        assert north["name"] == NORTH  # the settings still hold the earlier name
        assert hub_computers.configure("gather", "renamed", True) == "renamed"
        assert hub_registry.computer_settings()["gather"] == [c for c in before if c != north]
        hub_registry.configure_computer("gather", north["name"], False, north["id"])
        assert ask(published_port, "/projects.json",
                   headers=sharing_headers(**{"X-Forwarded-For": "127.0.0.2"}))[0] == 403
        assert ask(published_port, "/projects.json",
                   headers=sharing_headers(**{"X-Forwarded-For": "127.0.0.1"}))[0] == 200
        del status["Peer"]["renamed"]
        status_file.write_text(json.dumps(status))
        wait_for(lambda: "no longer in your Tailscale network" in hub_share.status_path().read_text(), 3)
        old = wait_for(lambda: gathered(made).get("renamed")
                       if "no longer" in gathered(made).get("renamed", {}).get("computerError", "") else None, 3)
        assert old["id"] == original["id"]
        assert NORTH + " is no longer in your Tailscale network" == old["computerError"]
        assert ask(published_port, "/projects.json",
                   headers=sharing_headers(**{"X-Forwarded-For": "127.0.0.2"}))[0] == 403


def test_computer_preferences_survive_an_older_registry_writer(gathering):
    made, port, _, _, remote_port, fake_tail = gathering
    assert main(["hub", "share", "north"]) == 0
    with gather_worker(made, remote_port, fake_tail):
        key = ready(made)["north"]["id"]
        local = hub_registry.load()[0]
        assert ask(port, "/api/order", "POST", json.dumps({"project": local.id, "after": key}),
                   write_headers(port))[0] == 200
        assert ask(port, f"/api/projects/{key}/hide", "POST", "", write_headers(port))[0] == 200
    settings = hub_registry.computer_settings()
    registry = hub_registry.registry_path()
    # The older writer reconstructs the schema from its known project fields.
    document = json.loads(registry.read_text())
    fields = ("id", "name", "root", "watch", "engine", "family", "hidden", "place")
    registry.write_text(json.dumps({"schema": 1, "projects": [
        {field: entry[field] for field in fields} for entry in document["projects"]]}))
    assert hub_registry.computer_settings() == settings
    assert hub_registry.computer_settings_path().stat().st_mode & 0o777 == 0o600
    assert settings["share"]["id"] == "node-north"
    restarted = make_hub()
    with gather_worker(restarted, remote_port, fake_tail):
        assert ready(restarted)["north"]["hidden"]
        order = [row["id"] for row in restarted.payload()["projects"]]
        assert order.index(local.id) == order.index(key) + 1


def question_for(index):
    return {"id": f"question:{index}", "storyId": "story:0", "owner": "Owner",
            "prompt": "Choose a direction", "raisedAt": "2027-01-01T12:00:00Z",
            "options": [{"id": "a", "label": "A", "tradeoff": "First"},
                        {"id": "b", "label": "B", "tradeoff": "Second"}],
            "recommendation": {"optionId": "a", "rationale": "A reason"},
            "default": "Wait", "evidence": ["evidence.md"], "falsifier": "The first fails"}


def write_questions(root, count):
    (root / "vizzer/active-work.json").write_text(json.dumps(
        {"schema": 1, "work": [], "questions": [question_for(i) for i in range(count)]}))


def test_real_questions_and_next_steps_round_trip(tmp_path, fake_tail):
    root = figures_project(tmp_path, "Source", work(*(["building"] * 14)))
    write_questions(root, 5)
    source = make_hub()
    assert main(["hub", "share", "north"]) == 0
    own, peers = hub_computers.network(str(fake_tail / "tailscale"))
    # Exercise the same authorized endpoint and reader. Loopback supplies the
    # verified headers that Serve normally injects for the named computer.
    with serving(hub_share.make_server(source.payload, lambda: (own, peers["node-north"]))) as port:
        class ServeRelay(BaseHTTPRequestHandler):
            def do_GET(self):
                assert self.headers["X-Vizzer-Hub"] == "1"
                code, body = ask(port, self.path, headers=sharing_headers())
                body = body.encode()
                self.send_response(code)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        status_path = fake_tail / "status.json"
        status = json.loads(status_path.read_text())
        status["Peer"]["north"]["TailscaleIPs"] = ["127.0.0.1"]
        status_path.write_text(json.dumps(status))
        assert main(["hub", "gather", "north"]) == 0
        receiver = make_hub(lambda: [])
        with serving(ThreadingHTTPServer(("127.0.0.1", 0), ServeRelay)) as relay:
            with gather_worker(receiver, relay, fake_tail):
                row = wait_for(lambda: gathered(receiver).get("north"), 3)
        [local] = source.payload()["projects"]
        assert row["questions"] == [hub_computers._question(q) for q in local["questions"]]
        assert row["openQuestions"] == 5 and row["moreQuestions"] == 2
        assert len(row["todos"]) == 3
        assert all(len(steps) == 12 for steps in row["nextSteps"]["lists"].values())


def compact(document):
    return json.dumps(document, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def largest_list(tmp_path):
    root = figures_project(tmp_path, "Large", work(*(["building"] * 13)))
    write_questions(root, hub_computers.MAX_QUESTIONS)
    source = make_hub()
    document = hub_computers.own_list(source.payload())
    [row] = document["projects"]
    assert len(row["questions"]) == hub_computers.MAX_QUESTIONS
    empty = {**row, "questions": [], "todos": [], "openQuestions": 0, "moreQuestions": 0,
             "nextSteps": hub_facts.step_lists([], None)}
    document["projects"].extend({**empty, "id": f"project:{i}", "name": f"Project {i}"}
                                for i in range(1, hub_computers.MAX_PROJECTS))
    document["summary"] = hub_facts.summary(document["projects"])
    # Fill the exact byte budget with text spread over real questions. The
    # other 199 projects have no proposed next steps.
    remaining = hub_computers.MAX_ANSWER - len(compact(document))
    assert remaining >= 0
    for question in row["questions"][3:]:
        add = min(remaining, 30000)
        question["prompt"] += "x" * add
        remaining -= add
        if not remaining:
            break
    assert len(compact(document)) == hub_computers.MAX_ANSWER
    return document


def test_list_limits_and_relationships_refuse_the_whole_answer(tmp_path):
    document = largest_list(tmp_path)
    assert len(hub_computers.checked_list(document)) == hub_computers.MAX_PROJECTS
    row = document["projects"][0]
    # Each semantic boundary is checked independently of the overall byte
    # ceiling, so a rejection cannot accidentally pass for the wrong reason.
    for key, bad in (("name", "x" * 301), ("total", -1), ("shipped", row["total"] + 1),
                     ("state", "unknown"), ("data", "unknown"),
                     ("lastRefreshed", "2027-02-30T12:00:00Z"),
                     ("lastRefreshed", "2027-01-01T12:00:00"),
                     ("questions", row["questions"] + [row["questions"][0]])):
        changed = deepcopy(document)
        changed["projects"][0][key] = bad
        with pytest.raises(ValueError):
            hub_computers.checked_list(changed)
    assert hub_computers.wire_row({**row, "name": "x" * 300})["name"] == "x" * 300
    question = deepcopy(row["questions"][0])
    question["prompt"] = ""
    question["prompt"] = "x" * (hub_computers.MAX_QUESTION_TEXT - hub_computers._text_bytes(question))
    assert hub_computers._question(question) == question
    with pytest.raises(ValueError):
        hub_computers._question({**question, "prompt": question["prompt"] + "x"})
    for change in (lambda q: q.update(prompt="x" * (64 * 1024 + 1)),
                   lambda q: q.update(openedAt="2027-02-30T12:00:00Z"),
                   lambda q: q.update(storyStatus="invented")):
        question = deepcopy(row["questions"][0])
        change(question)
        with pytest.raises(ValueError):
            hub_computers._question(question)
    changed = deepcopy(document)
    changed["projects"][0]["nextSteps"]["lists"]["suggested"].append(
        changed["projects"][0]["nextSteps"]["lists"]["suggested"][0])
    with pytest.raises(ValueError):
        hub_computers.checked_list(changed)
    changed = deepcopy(document)
    changed["projects"].append({**row, "id": "too-many"})
    with pytest.raises(ValueError):
        hub_computers.checked_list(changed)

    class Handler(BaseHTTPRequestHandler):
        body = compact(document)

        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Length", str(len(self.body)))
            self.end_headers()
            self.wfile.write(self.body)

    with serving(ThreadingHTTPServer(("127.0.0.1", 0), Handler)) as port:
        peer = {"name": NORTH, "addresses": ["127.0.0.1"]}
        assert len(hub_computers.fetch(peer, port=port)) == 200
        Handler.body += b" "
        with pytest.raises(ValueError):
            hub_computers.fetch(peer, port=port)


def test_page_answers_with_the_largest_allowed_list(tmp_path, fake_tail):
    document = largest_list(tmp_path)
    made = make_hub(lambda: [])
    assert main(["hub", "gather", "north"]) == 0
    made.refresh_computer_settings()
    made.set_computer_lists({"node-north": {"name": NORTH, "projects": hub_computers.checked_list(document),
                                          "asOf": hub_computers.stamp(), "checkedAt": hub_computers.stamp(),
                                          "reason": ""}})
    with serving(hub.make_server(0, made)) as port:
        times = []
        for _ in range(9):
            start = time.perf_counter()
            code, body = ask(port, "/api/projects")
            times.append(time.perf_counter() - start)
            assert code == 200
            assert sum(row.get("remote", False) for row in json.loads(body)["projects"]) == 200
        assert sorted(times)[4] < .06, "the usual request, on a machine that may be busy"


def test_publisher_group_ends_when_helper_is_killed_or_hangs(fake_tail):
    for signum in (signal.SIGKILL, signal.SIGSTOP):
        child = hub_share.publisher(str(fake_tail / "tailscale"), 12345)
        try:
            published = publication(fake_tail)
            wait_for(lambda: child.publication, 3)
            assert child.publication[0] == published["wrapper"] and listening(published["port"])
            os.kill(child.pid, signum)
            start = time.monotonic()
            hub_share.stop_publisher(child)
            assert time.monotonic() - start < 5
            wait_for(lambda: not listening(published["port"]), 3)
        finally:
            hub_share.stop_publisher(child)
        (fake_tail / "publishing.json").unlink()


def test_publisher_does_not_signal_a_reused_group(monkeypatch):
    killed = []
    monkeypatch.setattr(hub_share.subprocess, "check_output",
                        lambda *args, **kwargs: "Sat Jan  2 12:00:00 2027 unrelated program")
    monkeypatch.setattr(hub_share.os, "getpgid", lambda group: group)
    monkeypatch.setattr(hub_share.os, "killpg", lambda *args: killed.append(args))
    hub_share._end_group((321, "Fri Jan  1 12:00:00 2027",
                          "serve --http=8471 http://127.0.0.1:12345"))
    assert not killed


def test_status_timeout_ends_the_whole_process_group(tmp_path, monkeypatch):
    script = tmp_path / "fake-status"
    script.write_text(f"#!{sys.executable}\n" + r'''
import subprocess, sys, time
from pathlib import Path
subprocess.Popen([sys.executable, "-c", """
import socket, time, sys
from pathlib import Path
with socket.socket() as sock:
    sock.bind(('127.0.0.1', 0)); sock.listen()
    Path(sys.argv[1]).write_text(str(sock.getsockname()[1]))
    while True: time.sleep(.1)
""", str(Path(__file__).with_suffix(".port"))])
time.sleep(60)
''')
    script.chmod(0o700)
    monkeypatch.setattr(hub_computers, "TIMEOUT", 1)
    for args in (("status",), ("serve", "status")):
        with pytest.raises(hub_registry.HubError, match="status could not be read"):
            hub_computers.tailscale_json(str(script), *args)
        port = int(script.with_suffix(".port").read_text())
        wait_for(lambda: not listening(port), 3)
        script.with_suffix(".port").unlink()


def test_shared_in_and_tagged_computers_are_never_owner_computers(fake_tail):
    status_file = fake_tail / "status.json"
    status = json.loads(status_file.read_text())
    status["Peer"]["shared"] = {**status["Peer"]["north"], "ID": "node-shared",
                                "DNSName": "shared.example.invalid.", "ShareeNode": True}
    status["Peer"]["external"] = {**status["Peer"]["north"], "ID": "node-external",
                                  "DNSName": "external.other.invalid."}
    status["CurrentTailnet"] = {"MagicDNSSuffix": status.pop("MagicDNSSuffix")}
    status_file.write_text(json.dumps(status))
    _, peers = hub_computers.network(str(fake_tail / "tailscale"))
    assert set(peers) == {"node-north", "node-south"}
    for name in ("shared", "external.other.invalid", "tagged"):
        assert main(["hub", "share", name]) == 2
        assert main(["hub", "gather", name]) == 2


def test_new_list_is_saved_before_display_and_save_failure_is_reported(gathering, monkeypatch, capsys):
    made, port, _, _, remote_port, fake_tail = gathering
    write = hub_registry.atomic_write
    received = threading.Event()
    release = threading.Event()

    def blocked(path, data, **kwargs):
        if path == hub_computers.cache_path():
            received.set()
            assert release.wait(3)
            raise OSError("disk full")
        return write(path, data, **kwargs)

    monkeypatch.setattr(hub_registry, "atomic_write", blocked)
    with hub_address.recorded(f"http://127.0.0.1:{port}/"):
        with gather_worker(made, remote_port, fake_tail):
            try:
                assert received.wait(3)
                assert not gathered(made)
            finally:
                release.set()
            ready(made)
            assert main(["hub", "list"]) == 0
            assert "could not save gathered list: disk full" in capsys.readouterr().out


def test_local_id_wins_even_if_it_looks_gathered(tmp_path, fake_tail):
    figures_project(tmp_path, "Local", work("building"))
    original = hub_registry.load()[0]
    collision = hub_computers.remote_id("node-north", original.id)
    registry = hub_registry.registry_path()
    document = json.loads(registry.read_text())
    document["projects"][0]["id"] = collision
    registry.write_text(json.dumps(document))
    made = make_hub()
    row = hub_computers.wire_row(made.payload()["projects"][0])
    assert main(["hub", "gather", "north"]) == 0
    made.refresh_computer_settings()
    made.set_computer_lists({"node-north": {"name": NORTH, "projects": [{**row, "id": original.id}],
                                          "asOf": hub_computers.stamp(), "checkedAt": hub_computers.stamp(),
                                          "reason": ""}})
    assert not made.remote_project(collision)
    assert len(made.payload()["projects"]) == 1
    with serving(hub.make_server(0, made, csrf_token="token")) as port:
        assert ask(port, f"/api/projects/{collision}/hide", "POST", "", write_headers(port))[0] == 200
        assert hub_registry.load()[0].hidden
        assert ask(port, "/api/projects/remote:unknown/hide", "POST", "", write_headers(port))[0] == 404


def test_publication_waits_for_the_exact_serve_target_and_times_out(fake_tail, monkeypatch, capsys):
    assert main(["hub", "share", "north"]) == 0
    monkeypatch.setattr(hub_share, "START_TIMEOUT", 1.5)
    (fake_tail / "wrong-target").touch()
    made = make_hub()
    with hub_address.recorded("http://127.0.0.1:8470/"):
        with worker(hub_share.run, made.payload, interval=.06, program=str(fake_tail / "tailscale")):
            published = publication(fake_tail)
            wait_for(lambda: hub_share.status_path().exists() and
                     "starting" in hub_share.status_path().read_text(), 3)
            assert main(["hub", "list"]) == 0
            assert "starting" in capsys.readouterr().out
            wait_for(lambda: "within 30 seconds" in hub_share.status_path().read_text(), 3)
            wait_for(lambda: not listening(published["port"]), 3)
            (fake_tail / "wrong-target").unlink()
            wait_for(lambda: hub_share.status_path().exists() and
                     json.loads(hub_share.status_path().read_text())["reason"] == "", 5)
            assert main(["hub", "list"]) == 0
            assert "published" in capsys.readouterr().out


def test_the_sharing_hub_reports_its_own_list_limit(tmp_path, fake_tail, capsys):
    figures_project(tmp_path, "Local", work("building"))
    made = make_hub()
    payload = made.payload()
    [row] = payload["projects"]
    payload["projects"] = [{**row, "id": f"project:{i}"} for i in range(201)]
    assert main(["hub", "share", "north"]) == 0
    with hub_address.recorded("http://127.0.0.1:8470/"):
        with worker(hub_share.run, lambda: payload, interval=.05, program=str(fake_tail / "tailscale")):
            port = share_port(fake_tail)
            wait_for(lambda: "exceeds 200 projects" in hub_share.status_path().read_text(), 3)
            assert ask(port, "/projects.json", headers=sharing_headers())[0] == 404
            assert main(["hub", "list"]) == 0
            assert "project list exceeds 200 projects" in capsys.readouterr().out


def test_missing_tailscale_keeps_local_hub_available(tmp_path, fake_tail, monkeypatch, capsys):
    figures_project(tmp_path, "Local", work("building"))
    assert main(["hub", "share", "north"]) == 0
    assert main(["hub", "gather", "south"]) == 0
    monkeypatch.setattr(hub_computers, "tailscale_program", lambda: None)
    made = make_hub()
    with serving(hub.make_server(0, made)) as port, hub_address.recorded(f"http://127.0.0.1:{port}/"):
        with worker(hub_share.run, made.payload, interval=.05), worker(hub_computers.run, made, interval=.05):
            wait_for(lambda: hub_share.status_path().exists() and
                     "not installed" in hub_share.status_path().read_text(), 3)
            wait_for(lambda: any("not installed" in c["reason"] for c in made.computer_status()["computers"]), 3)
            assert main(["hub", "list"]) == 0
            assert capsys.readouterr().out.count("Tailscale is not installed") == 2
            assert json.loads(ask(port, "/api/projects")[1])["projects"][0]["name"] == "Local"

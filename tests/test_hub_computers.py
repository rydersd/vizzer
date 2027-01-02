"""The read-only hub protocol, with loopback HTTP and a fake Tailscale executable."""
from contextlib import contextmanager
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
        return {"DNSName": name + ".", "UserID": user, "TailscaleIPs": [address], **extra}

    folder = tmp_path / "fake-tail"
    folder.mkdir()
    status = {"BackendState": "Running", "Self": node(MAIN, "192.0.2.1"),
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
    print((folder / "busy.json").read_text() if (folder / "busy.json").exists() else "{}")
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
            "X-Forwarded-For": NORTH_IP, **changes}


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
    made.set_computer_lists({SOUTH: {"projects": [foreign], "asOf": hub_computers.stamp(),
                                     "checkedAt": hub_computers.stamp(), "reason": ""}})
    assert main(["hub", "gather", "south"]) == 0
    made.refresh_computer_settings()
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
            assert max(times) < .06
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
    document = json.loads(registry.read_text())
    document["futureField"] = {"keep": True}
    document["projects"][0]["futureProjectField"] = "keep"
    registry.write_text(json.dumps(document))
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
    assert document["futureField"] == {"keep": True}
    assert document["projects"][0]["futureProjectField"] == "keep"
    assert document["gather"] == [SOUTH]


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

"""The hub: one local page that opens every registered project.

Projects here carry a small fake engine, started as a real process, so discovery,
ports, ownership and shutdown are exercised for real.
"""
import http.client
import json
import os
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from vizzer import hub, hub_refresh, hub_registry, hub_servers, hub_watch
from vizzer.cli import main

pytestmark = pytest.mark.skipif(
    sys.platform == "win32" or not shutil.which("lsof"), reason="needs ps and lsof")

ENGINE = '''
import argparse, http.server, json, os, sys, time
from pathlib import Path
p = argparse.ArgumentParser(); p.add_argument("verb"); p.add_argument("--root", default=".")
p.add_argument("--port", type=int, default=0); a = p.parse_args(); root = Path(a.root).resolve()
if a.verb == "refresh":
    with open(root / "refreshes.log", "a") as f: f.write("x")
    if (root / "fail").exists(): sys.exit("refresh: broken on purpose")
    if (root / "stall").exists():
        if (root / "stubborn").exists(): __import__("signal").signal(15, 1)  # SIG_IGN
        (root / "stalled").write_text(str(os.getpid())); time.sleep(60)
    (root / "vizzer/views").mkdir(exist_ok=True)
    (root / "vizzer/views/constellation.html").write_text(str(time.time()))
    question = {"id":"question:q","storyId":"story:q","owner":"Ryder","prompt":"Choose?",
      "options":[{"id":"a","label":"A","tradeoff":"A tradeoff"},{"id":"b","label":"B","tradeoff":"B tradeoff"}],
      "recommendation":{"optionId":"a","rationale":"A reason"},"default":"A",
      "falsifier":"A fails","evidence":["evidence.md"]}
    (root / "vizzer/active-work.json").write_text(json.dumps({"schema":1,"work":[],"questions":[question]}))
    (root / "vizzer/vizzer-graph.json").write_text(json.dumps({"items": [{"id":"story:q","status":"building"}]}))
    sys.exit(0)
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_GET(self):
        if (root / "hang").exists(): time.sleep(30)
        self.send_response(200); self.end_headers(); self.wfile.write(str(root).encode())
    def do_POST(self):
        with open(root / "vizzer/question-answers.json", "ab") as f:
            f.write(self.rfile.read(int(self.headers["Content-Length"])))
        self.send_response(200); self.end_headers()
print("serve", flush=True)
http.server.ThreadingHTTPServer(("127.0.0.1", a.port), H).serve_forever()
'''


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_for(check, seconds=20):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        value = check()
        if value:
            return value
        time.sleep(0.05)
    raise AssertionError("timed out")


@pytest.fixture
def make_project(tmp_path):
    def make(name, port=0, folder=None):
        root = tmp_path / (folder or f"{name} folder")  # spaces are normal in paths
        (root / "vizzer/engine/vizzer").mkdir(parents=True)
        (root / "vizzer/engine/__main__.py").write_text(ENGINE)
        (root / "vizzer/engine/vizzer/__init__.py").write_text('__version__ = "0.8.7"\n')
        (root / "vizzer/vizzer.toml").write_text(
            f'[project]\nname = "{name}"\n\n[server]\nport = {port}\n\n'
            '[sources.todos]\nenabled = true\nglobs = ["TODO.md", "notes/*.md"]\n')
        (root / "vizzer/active-work.json").write_text(
            '{"schema":1,"work":[],"questions":[]}\n')
        (root / "TODO.md").write_text("- [ ] one\n")
        (root / "notes").mkdir()
        return root
    return make


@pytest.fixture
def supervisor():
    made = hub_servers.Supervisor(hub_registry.load, start_timeout=20)
    yield made
    made.close()


@pytest.fixture
def outside():
    """Servers the hub did not start."""
    running = []

    def start(root, *args, **kwargs):
        child = subprocess.Popen(
            [sys.executable, str(root / "vizzer/engine"), "serve", *args],
            stdout=subprocess.PIPE, stdin=subprocess.DEVNULL, **kwargs)
        running.append(child)
        assert child.stdout.readline()
        return child
    yield start
    for child in running:
        child.kill()
        child.wait()


def opened(supervisor, project):
    supervisor.open(project)
    status = wait_for(lambda: (lambda s: s if s.state in ("running", "failed") else None)(
        supervisor.status(project)), 30)
    assert status.state == "running", status.detail
    return status


def ask(port, path="/", method="GET", body=None, headers=None):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
    connection.request(method, path, body=body, headers=headers or {})
    response = connection.getresponse()
    return response.status, response.read().decode()


def snapshot(root):
    return {str(p.relative_to(root)): (p.read_bytes(), p.stat().st_mtime_ns)
            for p in sorted(root.rglob("*")) if p.is_file()}


# ---------------------------------------------------------------- registry


def test_register_and_remove_leave_the_project_unchanged(make_project, capsys):
    root = make_project("One")
    before = snapshot(root)
    assert main(["hub", "add", str(root)]) == 0
    [project] = hub_registry.load()
    assert (project.name, project.root, project.watch) == ("One", root.resolve(), True)
    path = hub_registry.registry_path()
    assert path.parent == Path(os.environ["VIZZER_HOME"]) and path.stat().st_mode & 0o77 == 0
    assert main(["hub", "add", str(root)]) == 2, "registered twice"
    assert main(["hub", "list"]) == 0 and "One" in capsys.readouterr().out
    assert main(["hub", "remove", "One"]) == 0
    assert hub_registry.load() == [] and snapshot(root) == before


def test_a_taken_name_asks_for_another(make_project):
    hub_registry.add(make_project("Same", folder="a"))
    second = make_project("Same", folder="b")
    with pytest.raises(hub_registry.HubError, match="--name"):
        hub_registry.add(second)
    assert hub_registry.add(second, name="Other").name == "Other"


def test_a_worktree_is_refused_unless_named(make_project, tmp_path):
    root = make_project("Repo")
    git = ["git", "-C", str(root), "-c", "user.name=t", "-c", "user.email=t@example.invalid"]
    subprocess.run([*git, "init", "-q"], check=True)
    subprocess.run([*git, "add", "-A"], check=True)
    subprocess.run([*git, "commit", "-qm", "x"], check=True)
    tree = tmp_path / "tree"
    subprocess.run([*git, "worktree", "add", "-q", "-b", "other", str(tree)], check=True)
    hub_registry.add(root)
    with pytest.raises(hub_registry.HubError, match="worktree"):
        hub_registry.add(tree, name="Tree")
    assert main(["hub", "add", str(tree), "--name", "Tree", "--worktree"]) == 0


# ----------------------------------------------------------------- servers


def test_a_running_server_is_reused_and_a_stopped_one_is_started(
        make_project, supervisor, outside):
    port = free_port()
    running = hub_registry.add(make_project("Running"))
    relative = hub_registry.add(make_project("Relative"))
    stopped = hub_registry.add(make_project("Stopped"))
    outside(running.root, "--root", str(running.root), "--port", str(port))
    # As project_vizzer starts: no --root, so only the working folder names it.
    other = free_port()
    outside(relative.root, "--port", str(other), cwd=relative.root)
    supervisor.rescan()
    assert supervisor.status(running).port == port
    assert not supervisor.status(running).started_by_hub
    assert opened(supervisor, relative).port == other
    assert supervisor.status(stopped).state == "stopped"
    for _ in range(3):  # impatient clicks start one server
        supervisor.open(stopped)
    status = opened(supervisor, stopped)
    assert status.started_by_hub and ask(status.port)[1] == str(stopped.root)
    assert (stopped.root / "refreshes.log").read_text() == "x", "views were missing"
    assert list(hub_servers.discover([stopped]).values()) == [status.port]


def test_two_projects_with_the_same_port_both_open(make_project, supervisor):
    port = free_port()
    first, second = (hub_registry.add(make_project(n, port)) for n in ("First", "Second"))
    a, b = opened(supervisor, first), opened(supervisor, second)
    assert a.port == port and b.port != port
    assert ask(a.port)[1] == str(first.root) and ask(b.port)[1] == str(second.root)


def test_a_server_for_another_folder_is_never_opened(make_project, supervisor, outside):
    port = free_port()
    mine = hub_registry.add(make_project("Mine", port))
    stranger = make_project("Stranger", port)
    outside(stranger, "--root", str(stranger), "--port", str(port))
    # Mine's engine serving a different folder is not Mine either.
    outside(mine.root, "--root", str(stranger), "--port", str(free_port()))
    supervisor.rescan()
    assert supervisor.status(mine).state == "stopped"
    status = opened(supervisor, mine)
    assert status.port != port and ask(status.port)[1] == str(mine.root)


def test_a_process_that_only_mentions_the_engine_is_not_its_server(
        make_project, supervisor, tmp_path):
    project = hub_registry.add(make_project("Named", folder="named"))
    other = tmp_path / "other.py"
    other.write_text("import http.server, sys\n"
                     "s = http.server.HTTPServer(('127.0.0.1', 0), http.server.BaseHTTPRequestHandler)\n"
                     "print('up', flush=True); s.serve_forever()\n")
    engine = str(project.root / "vizzer/engine")
    child = subprocess.Popen(
        [sys.executable, str(other), sys.executable, engine, "serve", "--root", str(project.root)],
        stdout=subprocess.PIPE)
    try:
        assert child.stdout.readline()
        assert hub_servers.discover([project]) == {}
    finally:
        child.kill()
        child.wait()


def test_an_older_check_never_hides_a_server_that_just_started(
        make_project, supervisor, monkeypatch):
    project = hub_registry.add(make_project("Fresh"))
    opened(supervisor, project)
    monkeypatch.setattr(hub_servers, "_discover", lambda projects: {})
    supervisor.rescan()
    assert supervisor.status(project).state == "running"


def test_every_check_looks_for_itself(make_project, supervisor, monkeypatch):
    """Sharing one answer could miss a server started since, and start a second."""
    hub_registry.add(make_project("Any"))
    looks = []
    monkeypatch.setattr(hub_servers, "_discover", lambda projects: looks.append(1) or {})
    with supervisor._scan_lock:
        askers = [threading.Thread(target=supervisor.rescan) for _ in range(2)]
        for asker in askers:
            asker.start()
        time.sleep(0.3)
    for asker in askers:
        asker.join(20)
    assert looks == [1, 1]


def test_a_very_long_command_is_ignored(tmp_path):
    root = tmp_path.resolve()
    command = f"/usr/bin/python3 {root}/vizzer/engine serve --root {root}"
    assert hub_servers._runs_project_engine(command, root, lambda: None)
    assert not hub_servers._runs_project_engine(command + " x" * 9000, root, lambda: None)


def test_a_log_swapped_for_a_link_or_pipe_is_not_read(tmp_path):
    secret = tmp_path / "secret"
    secret.write_text("private line")
    (tmp_path / "link").symlink_to(secret)
    os.mkfifo(tmp_path / "pipe")
    assert hub_servers._last_log_line(secret) == "private line"
    assert hub_servers._last_log_line(tmp_path / "link") == ""
    reader = threading.Thread(
        target=hub_servers._last_log_line, args=(tmp_path / "pipe",), daemon=True)
    reader.start()
    reader.join(10)
    assert not reader.is_alive()


def test_a_log_link_is_never_followed(make_project, supervisor, tmp_path):
    project = hub_registry.add(make_project("Linked"))
    precious = tmp_path / "precious.txt"
    precious.write_text("keep me")
    log = hub_registry.registry_path().parent / "hub-logs" / f"{project.id}.log"
    log.parent.mkdir(parents=True)
    log.symlink_to(precious)
    supervisor.open(project)
    wait_for(lambda: supervisor.status(project).state == "failed")
    assert "log" in supervisor.status(project).detail
    assert precious.read_text() == "keep me"


@pytest.mark.parametrize("says, answer", [
    ("exit 1", {}),
    ("echo 'lsof: no pwd entry' >&2; exit 1", None),
])
def test_nothing_listening_is_an_answer_and_a_complaint_is_not(tmp_path, monkeypatch, says, answer):
    # lsof exits 1 both when it found nothing and when it could not look.
    tool = tmp_path / "lsof"
    tool.write_text("#!/bin/sh\n" + says + "\n")
    tool.chmod(0o755)
    monkeypatch.setenv("PATH", str(tmp_path) + os.pathsep + os.environ["PATH"])
    assert hub_servers._listening_ports() == answer


def test_a_failed_check_never_starts_a_second_server(
        make_project, supervisor, outside, monkeypatch):
    project, port = hub_registry.add(make_project("Busy")), free_port()
    outside(project.root, "--root", str(project.root), "--port", str(port))
    supervisor.rescan()
    monkeypatch.setattr(hub_servers, "_tool_output", lambda argv: None)
    supervisor.rescan()
    assert supervisor.status(project).state == "running", "not knowing is not stopped"
    supervisor.open(project)
    wait_for(lambda: supervisor.status(project).state == "failed")
    assert "could not check" in supervisor.status(project).detail
    monkeypatch.undo()
    assert list(hub_servers.discover([project]).values()) == [port]


def test_the_hub_stops_only_servers_it_started(make_project, outside):
    supervisor = hub_servers.Supervisor(hub_registry.load, start_timeout=20)
    theirs, ours = (hub_registry.add(make_project(n)) for n in ("Theirs", "Ours"))
    port = free_port()
    child = outside(theirs.root, "--root", str(theirs.root), "--port", str(port))
    assert opened(supervisor, theirs).port == port
    started = opened(supervisor, ours).port
    supervisor.close()
    assert child.poll() is None and ask(port)[0] == 200
    with pytest.raises(OSError):
        ask(started)


def test_a_server_that_dies_is_not_shown_as_running(make_project, supervisor):
    project = hub_registry.add(make_project("Dies"))
    port = opened(supervisor, project).port
    pid = subprocess.run(["lsof", "-nP", "-t", f"-iTCP:{port}", "-sTCP:LISTEN"],
                         capture_output=True, text=True).stdout.split()[0]
    os.kill(int(pid), signal.SIGKILL)
    wait_for(lambda: supervisor.rescan() or supervisor.status(project).state != "running")
    broken = project.root / "vizzer/engine/__main__.py"
    broken.write_text("raise SystemExit('cannot start on purpose')")
    supervisor.open(project)
    wait_for(lambda: supervisor.status(project).state == "failed")
    assert "cannot start on purpose" in supervisor.status(project).detail


# ------------------------------------------------------------------- watch


class Clock:
    now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture
def watching(make_project):
    root = make_project("Watched")
    assert hub_watch.run_refresh(root) == ""
    (root / "refreshes.log").unlink()
    project, clock, calls = hub_registry.add(root), Clock(), []

    def refresh(path):
        calls.append(path)
        return hub_watch.run_refresh(path)
    watcher = hub_watch.Watcher(hub_registry.load, refresh=refresh, clock=clock)

    def settle(seconds=20.0, step=1.0):
        for _ in range(int(seconds / step)):
            clock.now += step
            watcher.tick()
        done, calls[:] = len(calls), []
        return done
    watcher.tick()
    assert calls == []
    return root, project, watcher, settle, clock, calls


def test_added_changed_renamed_and_deleted_sources_each_refresh_once(watching):
    root, project, watcher, settle, _, _ = watching
    assert settle() == 0
    (root / "notes/new.md").write_text("- [ ] new\n")
    assert settle() == 1
    (root / "TODO.md").write_text("- [x] one, done\n")
    assert settle() == 1
    (root / "notes/new.md").rename(root / "notes/renamed.md")
    assert settle() == 1
    (root / "notes/renamed.md").unlink()
    assert settle() == 1
    (root / "vizzer/question-answers.json").write_text("{}")
    assert settle() == 1
    (root / "unrelated.txt").write_text("not a source")
    assert settle() == 0
    hub_registry.set_watch("Watched", False)
    (root / "TODO.md").write_text("- [ ] ignored while off\n")
    assert settle() == 0


def test_a_burst_of_saves_waits_until_the_files_are_quiet(watching):
    root, _, watcher, settle, clock, calls = watching
    for n in range(8):
        (root / "TODO.md").write_text(f"- [ ] save {n} {'x' * n}\n")
        clock.now += 1
        watcher.tick()
    assert calls == []
    assert settle() == 1


def test_a_refresh_never_triggers_itself(watching):
    root, _, _, settle, _, _ = watching
    (root / "TODO.md").write_text("- [ ] changed\n")
    assert settle(120) == 1
    assert (root / "refreshes.log").read_text() == "x"


def test_a_change_during_a_refresh_causes_one_more(make_project):
    root, clock, runs = make_project("Busy"), Clock(), []
    hub_watch.run_refresh(root)
    hub_registry.add(root)

    def refresh(path):
        runs.append(1)  # every run changes a source, the worst case
        (path / "TODO.md").write_text(f"- [ ] {'x' * len(runs)}\n")
        return ""
    watcher = hub_watch.Watcher(hub_registry.load, refresh=refresh, clock=clock)
    watcher.tick()
    (root / "TODO.md").write_text("- [ ] the owner's change\n")
    for _ in range(60):
        clock.now += 1
        watcher.tick()
    assert len(runs) == 2


def test_a_failed_refresh_keeps_the_last_good_views_and_retries(watching):
    root, project, watcher, settle, clock, calls = watching
    page = (root / "vizzer/views/constellation.html").read_text()
    (root / "fail").touch()
    (root / "TODO.md").write_text("- [ ] changed\n")
    assert settle(8) == 1
    status = watcher.status(project.id)
    assert "broken on purpose" in status.error and status.error_at and status.retry_at
    assert (root / "vizzer/views/constellation.html").read_text() == page
    assert settle(600, step=10) in range(3, 8), "retries back off"
    (root / "fail").unlink()
    assert settle(601, step=10) == 1
    assert watcher.status(project.id).error == "" and watcher.status(project.id).last_refreshed


def test_one_broken_project_does_not_stop_the_others(watching, make_project):
    root, project, watcher, settle, _, _ = watching
    gone = hub_registry.add(make_project("Gone"))
    shutil.rmtree(gone.root)
    (root / "TODO.md").write_text("- [ ] still watched\n")
    assert settle() == 1
    assert "not found" in watcher.status(gone.id).error


def test_every_folder_a_refresh_reads_is_watched(make_project):
    root = make_project("Areas")
    toml = root / "vizzer/vizzer.toml"
    for folder in ("spec", "code"):
        (root / folder).mkdir()
    toml.write_text(toml.read_text() + "".join(
        f'\n[[source_area]]\nid = "{i}"\ntitle = "{i}"\nrole = "delivery"\npath = "{i}"\n'
        f'adapter = "{adapter}"\n' for i, adapter in (("spec", "spec_tree"), ("code", "none"))))
    before = hub_watch.source_signature(root)
    (root / "code/main.py").write_text("nothing reads this")
    assert hub_watch.source_signature(root) == before
    (root / "spec/story.md").write_text("# Story\n")
    assert hub_watch.source_signature(root) != before


def test_a_source_list_written_as_text_is_reported(make_project):
    root = make_project("Typo")
    toml = root / "vizzer/vizzer.toml"
    toml.write_text(toml.read_text().replace('["TODO.md", "notes/*.md"]', '"TODO.md"'))
    project = hub_registry.add(root)
    watcher = hub_watch.Watcher(hub_registry.load)
    watcher.tick()
    assert "sources.todos.globs must be a list" in watcher.status(project.id).error


def test_a_change_during_a_failed_refresh_is_tried_once_quiet(watching):
    root, project, _, _, clock, _ = watching
    runs = []

    def refresh(path):
        runs.append(clock.now)
        if len(runs) == 1:
            (path / "TODO.md").write_text("- [ ] saved while it was failing\n")
        return "" if len(runs) > 1 else "broken"
    watcher = hub_watch.Watcher(hub_registry.load, refresh=refresh, clock=clock)
    watcher.tick()
    (root / "TODO.md").write_text("- [ ] changed\n")
    for _ in range(12):
        clock.now += 1
        watcher.tick()
    assert len(runs) == 2 and watcher.status(project.id).error == ""


def test_a_slow_failure_still_waits_before_retrying(watching):
    root, _, _, _, clock, _ = watching
    runs = []

    def refresh(path):
        runs.append(1)
        clock.now += 40  # longer than the first retry delay
        return "broken"
    watcher = hub_watch.Watcher(hub_registry.load, refresh=refresh, clock=clock)
    watcher.tick()
    (root / "TODO.md").write_text("- [ ] changed\n")
    for _ in range(14):
        clock.now += 1
        watcher.tick()
    assert len(runs) == 1


def test_a_failing_refresh_that_edits_sources_still_backs_off(watching):
    root, _, _, _, clock, _ = watching
    runs = []

    def refresh(path):
        runs.append(1)
        (path / "TODO.md").write_text("x" * len(runs))
        return "broken"
    watcher = hub_watch.Watcher(hub_registry.load, refresh=refresh, clock=clock)
    watcher.tick()
    (root / "TODO.md").write_text("- [ ] changed\n")
    for _ in range(100):
        clock.now += 1
        watcher.tick()
    assert len(runs) in range(3, 6)


def test_a_stuck_refresh_does_not_hold_up_other_projects(make_project):
    stuck, fine = (hub_registry.add(make_project(n)) for n in ("A stuck", "B fine"))
    hub_watch.run_refresh(fine.root)
    release, done, clock = threading.Event(), [], Clock()

    def refresh(path):
        if path == stuck.root:
            release.wait(60)
        done.append(path)
        return ""
    watcher = hub_watch.Watcher(hub_registry.load, refresh=refresh, clock=clock, interval=0.02)
    stop = threading.Event()
    thread = threading.Thread(target=watcher.run, args=(stop,))
    thread.start()

    def due():
        clock.now += 0.1  # far less than the minute that makes a refresh stuck
        return fine.id in watcher._due
    try:
        wait_for(lambda: watcher.status(stuck.id).refreshing)
        (fine.root / "TODO.md").write_text("- [ ] changed\n")
        wait_for(due)
        time.sleep(0.2)
        assert done == [], "one at a time while the first is not stuck"
        clock.now += 60
        wait_for(lambda: fine.root in done)
        assert watcher.status(stuck.id).refreshing
    finally:
        release.set()
        stop.set()
        thread.join(20)
    assert not thread.is_alive()


def test_opening_and_watching_never_refresh_one_project_twice_at_once(
        make_project, monkeypatch):
    root = make_project("Shared")
    refresher = hub_refresh.Refresher()
    (root / "stall").touch()
    (root / "stubborn").touch()
    monkeypatch.setattr(hub_refresh, "GRACE", 0.3)
    results = {}
    first = threading.Thread(target=lambda: results.update(watch=refresher.run(root)))
    first.start()
    wait_for(lambda: (root / "stalled").exists())
    second = threading.Thread(
        target=lambda: results.update(open=refresher.run(root, join=True)))
    current, waiting = refresher._active[root.resolve()], threading.Event()
    real_wait = current.done.wait
    current.done.wait = lambda timeout=None: (waiting.set(), real_wait(timeout))[1]
    second.start()
    assert waiting.wait(20), "the second caller waits for the first"
    assert (root / "refreshes.log").read_text() == "x"
    pid = int((root / "stalled").read_text())
    refresher.close()
    first.join(20)
    second.join(20)
    assert set(results) == {"watch", "open"} and all(results.values())
    with pytest.raises(ProcessLookupError):
        os.kill(pid, 0)
    assert refresher.run(root), "nothing starts after closing"
    assert (root / "refreshes.log").read_text() == "x"


# -------------------------------------------------------------------- page


@pytest.fixture
def served(supervisor):
    watcher = hub_watch.Watcher(hub_registry.load)
    made = hub.Hub(supervisor, watcher)
    server = hub.make_server(0, made, csrf_token="token")
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield made, server.server_address[1]
    server.shutdown()
    server.server_close()


def write_headers(port, **changes):
    return {"Origin": f"http://127.0.0.1:{port}", "X-Vizzer-CSRF": "token", **changes}


def test_an_answer_is_written_only_to_its_own_project(make_project, served):
    made, port = served
    one, two = (hub_registry.add(make_project(n)) for n in ("One", "Two"))
    made.scan_facts()
    urls = {}
    for project in (one, two):
        status, _ = ask(port, f"/api/projects/{project.id}/open", "POST", "",
                        write_headers(port))
        assert status == 202
    for project in (one, two):
        def running():
            rows = {r["id"]: r for r in json.loads(ask(port, "/api/projects")[1])["projects"]}
            return rows[project.id]["state"] == "running" and rows[project.id]["url"]
        urls[project.id] = wait_for(running, 30)
    assert urls[one.id] != urls[two.id], "each project keeps its own address"
    ask(int(urls[one.id].split(":")[2].split("/")[0]), "/answer", "POST", "mine")
    assert (one.root / "vizzer/question-answers.json").read_text() == "mine"
    assert not (two.root / "vizzer/question-answers.json").exists()


def test_a_hung_project_does_not_delay_the_list(make_project, served, outside, monkeypatch):
    made, port = served
    hung = hub_registry.add(make_project("Hung"))
    fine = hub_registry.add(make_project("Fine"))
    gone = hub_registry.add(make_project("Gone"))
    hub_watch.run_refresh(fine.root)
    (fine.root / "vizzer/engine/vizzer/__init__.py").write_text('__version__ = "1.2.3"\n')
    outside(hung.root, "--root", str(hung.root), "--port", str(free_port()))
    (hung.root / "hang").touch()
    shutil.rmtree(gone.root)
    made.supervisor.rescan()
    made.scan_facts()
    reading, release, times = threading.Event(), threading.Event(), []
    monkeypatch.setattr(hub, "_engine_version", lambda root: (reading.set(), release.wait(60))[1])
    scan = threading.Thread(target=made.scan_facts)
    scan.start()
    try:
        assert reading.wait(20)
        for _ in range(9):
            start = time.perf_counter()
            status, body = ask(port, "/api/projects")
            times.append(time.perf_counter() - start)
    finally:
        release.set()
        scan.join(20)
    rows = {r["name"]: r for r in json.loads(body)["projects"]}
    assert rows["Hung"]["state"] == "running" and rows["Gone"]["state"] == "missing"
    assert (rows["Fine"]["engineVersion"], rows["Fine"]["openQuestions"]) == ("1.2.3", 1)
    assert rows["Fine"]["lastRefreshed"] and rows["Hung"]["openQuestions"] == 0
    assert sorted(times)[4] < 0.06, "the usual request, on a machine that may be busy"


def test_a_removed_project_cannot_be_opened(make_project, served):
    made, port = served
    project = hub_registry.add(make_project("Removed"))
    made.scan_facts()
    hub_registry.remove("Removed")
    assert ask(port, f"/api/projects/{project.id}/open", "POST", "", write_headers(port))[0] == 404


def test_one_slow_project_does_not_hide_the_others(make_project, served, monkeypatch):
    made, _ = served
    slow, fine = (hub_registry.add(make_project(n)) for n in ("A slow", "B fine"))
    release, reading = threading.Event(), threading.Event()
    real = hub._engine_version
    monkeypatch.setattr(hub, "_engine_version", lambda root: real(root) if root == fine.root
                        else (reading.set(), release.wait(60), None)[2])
    scan = threading.Thread(target=made.scan_facts)
    scan.start()
    try:
        assert reading.wait(20)
        wait_for(lambda: {r["name"]: r["engineVersion"] for r in made.payload()["projects"]}
                 == {"A slow": None, "B fine": "0.8.7"})
    finally:
        release.set()
        scan.join(20)


def test_a_graph_that_is_not_a_file_never_blocks(make_project, served):
    made, port = served
    pipe, fine = (hub_registry.add(make_project(n)) for n in ("A pipe", "B fine"))
    os.mkfifo(pipe.root / "vizzer/vizzer-graph.json")
    hub_watch.run_refresh(fine.root)
    scan = threading.Thread(target=made.scan_facts, daemon=True)
    scan.start()
    scan.join(10)
    assert not scan.is_alive()
    rows = {r["name"]: r for r in made.payload()["projects"]}
    assert (rows["A pipe"]["openQuestions"], rows["B fine"]["openQuestions"]) == (0, 1)


def test_the_version_is_read_from_both_kinds_of_engine(make_project):
    root = make_project("Series")
    package = root / "vizzer/engine/vizzer/__init__.py"
    package.write_text('VERSION_SERIES = "0.12"\n')
    assert hub._engine_version(root) == "0.12"
    package.write_text('VERSION_SERIES = "0.12"\n__version__ = "0.8.7"\n')
    assert hub._engine_version(root) == "0.8.7"
    package.write_text("# nothing recorded\n")
    assert hub._engine_version(root) is None


def test_hub_refuses_other_hosts_and_web_registration(make_project, served):
    made, port = served
    project = hub_registry.add(make_project("Safe"))
    route = f"/api/projects/{project.id}/open"
    assert ask(port, "/")[0] == 200
    for path in ("/", "/api/projects"):
        assert ask(port, path, headers={"Host": "evil.example"})[0] == 421
    assert ask(port, route, "POST", "", {**write_headers(port), "Host": "evil.example"})[0] == 421
    assert ask(port, route, "POST", "", write_headers(port, Origin="http://evil.example"))[0] == 403
    assert ask(port, route, "POST", "", {"Origin": f"http://127.0.0.1:{port}"})[0] == 403
    other = make_project("Other")
    body = json.dumps({"folder": str(other), "root": str(other)})
    for path in ("/api/projects", "/api/projects/add", f"/api/projects/{'0' * 12}/open"):
        assert ask(port, path, "POST", body, write_headers(port))[0] == 404
    assert ask(port, "/../../vizzer/vizzer.toml")[0] == 404
    assert [p.name for p in hub_registry.load()] == ["Safe"]
    assert made.supervisor.status(project).state == "stopped"


def test_the_page_never_runs_project_text(make_project, served):
    made, port = served
    hub_registry.add(make_project("Evil"), name="</script><img src=x onerror=alert(1)>")
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
    connection.request("GET", "/")
    response = connection.getresponse()
    page = response.read().decode()
    assert "onerror" not in page and "innerHTML" not in page
    policy = response.getheader("Content-Security-Policy")
    assert "default-src 'none'" in policy and "unsafe-inline" not in policy
    assert response.getheader("X-Frame-Options") == "DENY"


# --------------------------------------------------------------- dashboard


# A vocabulary unlike the default one: in-flight is a regression, not active.
DASHBOARD_CONFIG = """[project]
name = "Mixed"

[sources.spec_tree]
enabled = true
glob = "spec/*/epics/*/stories/*.md"
levels = ["capability", "epic"]

[sources.loose_docs]
enabled = true
globs = ["docs/*.md"]

[render]
releases = ["R0", "R1"]

[priority]
enabled = true
target_releases = ["R0"]

[progress]
history_path = "vizzer/progress-history.json"
writer_branch = "nobody"

[[gates]]
item = "story:gated"
reason = "waiting on the owner"
""" + "".join(
    f'\n[[status]]\nname = "{name}"\ndone = {done}\nrole = "{role}"\n'
    for name, done, role in (
        ("idea", "false", "ready"), ("specced", "false", "ready"),
        ("building", "false", "active"), ("in-flight", "false", "regression"),
        ("bug-gap", "false", "regression"), ("shipped", "true", "done"),
        ("verified", "true", "done"), ("parked", "false", "hold"),
        ("unknown", "false", "ready")))

STORIES = {  # id: (status, release)
    "one": ("shipped", "R0"), "two": ("verified", "R0"), "three": ("building", "R0"),
    "gated": ("specced", "R0"), "five": ("parked", "R0"), "six": ("in-flight", "R1"),
    "seven": ("bug-gap", "R1"), "eight": ("implementing", "R1"),
    "nine": ("building", "R1"), "ten": ("shipped", "R1"), "eleven": ("idea", "R1"),
}


def days_ago(days):
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


def ledger(root, updated, *shipped):
    items = {item: {"events": [{"at": days_ago(days), "kind": "lifecycle",
                                "detail": "building \u2192 shipped"} for days in ages]}
             for item, ages in shipped}
    (root / "vizzer/progress-history.json").write_text(json.dumps(
        {"schema": 1, "updatedAt": days_ago(updated), "items": items}))


def figures_project(tmp_path, name, items=None, age=0, config=""):
    """A project that is only its configuration and, unless items is None, a graph."""
    root = tmp_path / name
    (root / "vizzer").mkdir(parents=True)
    (root / "vizzer/vizzer.toml").write_text(f'[project]\nname = "{name}"\n' + config)
    (root / "vizzer/active-work.json").write_text(
        '{"schema":1,"work":[],"questions":[]}\n')
    if items is not None:
        graph = root / "vizzer/vizzer-graph.json"
        graph.write_text(json.dumps({
            "items": items,
            "vocab": {"statuses": [
                {"name": "building", "done": False, "role": "active"},
                {"name": "shipped", "done": True, "role": "done"}]}}))
        then = time.time() - age * 86400
        os.utime(graph, (then, then))
    hub_registry.add(root)
    return root


def work(*statuses):
    return [{"id": f"story:{n}", "status": status, "release": "R0"}
            for n, status in enumerate(statuses)]


def rows_of(made):
    made.scan_facts()
    payload = made.payload()
    return {row["name"]: row for row in payload["projects"]}, payload["summary"]


def test_hub_figures_match_the_project_dashboard(tmp_path, served):
    made, _ = served
    root = tmp_path / "mixed"
    stories = root / "spec/draw/epics/tools/stories"
    stories.mkdir(parents=True)
    (root / "vizzer").mkdir()
    (root / "docs").mkdir()
    (root / "docs/notes.md").write_text("# Notes\n")
    (root / "vizzer/vizzer.toml").write_text(DASHBOARD_CONFIG)
    for story, (status, release) in STORIES.items():
        (stories / f"{story}.md").write_text(
            f"# Story: {story}\n\n> Status: {status} \u00b7 Release: {release}\n")
    assert main(["sync", "--root", str(root)]) == 0
    assert main(["render", "--root", str(root)]) == 0
    ledger(root, 0, ("story:one", [2]), ("story:ten", [30, 1]))
    hub_registry.add(root)
    rows, summary = rows_of(made)
    row = rows["Mixed"]

    dashboard = (root / "vizzer/views/dashboard.md").read_text()

    def section(title):
        return dashboard.split(f"\n{title}\n", 1)[1].split("\n## ", 1)[0]

    def listed(title):
        return sum(line.startswith("- ") for line in section(title).splitlines())

    progress = {line.split()[0]: tuple(map(int, line.split()[-1].split("/")))
                for line in section("## Progress").splitlines() if line.startswith("R")}
    assert (row["release"]["label"], row["release"]["shipped"], row["release"]["total"]) \
        == ("R0", *progress["R0"]) == ("R0", 2, 5)
    assert row["inProgress"] == listed("## In progress") == 2
    assert row["blocked"] == listed("## Blocked on decisions") == 1
    assert row["bugs"] == 1 and "bug-gap" in section("## Regression queue")
    # Parked, ideas and unknown statuses count; the loose document does not.
    assert (row["shipped"], row["total"]) == (3, 11)
    assert row["shippedRecently"] == 1, "an item first shipped a month ago is not new"
    assert summary["inProgress"] == {"value": 2, "projects": 1}

    # Releases are the target only when the engine would use them: a manifest (even a
    # broken one), then named items, then milestones, all come first.
    for above, bar in (('target_manifest = "vizzer/missing.json"', False),
                       ('target_items = ["story:one"]', False),
                       ('target_milestones = ["first"]', False),
                       ('target_manifest = ""\ntarget_items = []\ntarget_milestones = []', True)):
        (root / "vizzer/vizzer.toml").write_text(DASHBOARD_CONFIG.replace(
            'target_releases = ["R0"]', 'target_releases = ["R0"]\n' + above))
        rows, _ = rows_of(made)
        assert (rows["Mixed"]["release"] is not None) is bar, above


def test_old_or_missing_data_is_marked_and_never_zero(tmp_path, served, monkeypatch):
    made, _ = served
    figures_project(tmp_path, "Fresh", work("building", "shipped"))
    old = figures_project(tmp_path, "Old one", work("building"), age=49)
    ledger(old, 49)
    figures_project(tmp_path, "None")
    rows_of(made)
    assert made.payload()["watchCommand"] is None, "no project has refresh off"
    hub_registry.set_watch("Old one", False)
    rows, summary = rows_of(made)
    assert (rows["Fresh"]["data"], rows["Fresh"]["watch"]) == ("fresh", True)
    assert (rows["Old one"]["data"], rows["Old one"]["ageDays"]) == ("old", 49)
    command = made.payload()["watchCommand"]
    assert command.endswith(" hub watch '<project name>' on")
    command = command.replace("<project name>", "Old one")
    assert rows["Old one"]["shippedRecently"] is None
    assert rows["None"]["data"] == "none"
    for key in ("shipped", "total", "inProgress", "blocked", "bugs",
                "release", "shippedRecently"):
        assert rows["None"][key] is None, key
    assert rows["None"]["openQuestions"] == 0
    # The hub's own refresh and the graph file: whichever is later dates the data.
    read_status = made.watcher.status

    def refreshed(at):
        monkeypatch.setattr(made.watcher, "status",
                            lambda project_id: hub_watch.WatchStatus(last_refreshed=at))
        return {row["name"]: (row["data"], row["ageDays"]) for row in made.payload()["projects"]}

    zoned = datetime.now(timezone(timedelta(hours=14))) - timedelta(days=9)
    for stale in (days_ago(9).replace("+00:00", "Z"), zoned.isoformat(), "not a time",
                  "0001-01-01T00:00:00+14:00"):
        ages = refreshed(stale)
        assert (ages["Fresh"], ages["Old one"]) == (("fresh", 0), ("old", 9 if "0001" not in stale
                and stale != "not a time" else 49)), stale
    assert refreshed(days_ago(0))["Old one"] == ("fresh", 0), "a later refresh still counts"
    monkeypatch.setattr(made.watcher, "status", read_status)
    # Only current data is added up, and no ledger is not "0 shipped".
    assert summary["inProgress"] == {"value": 1, "projects": 1}
    assert summary["shippedRecently"] == {"value": None, "projects": 0}
    assert (summary["oldOrNoData"], summary["projects"]) == (2, 3)
    # Pasted into a shell from anywhere, with no vizzer on PATH, both commands run.
    bare = {"PATH": "/usr/bin:/bin", "HOME": str(tmp_path)}
    add = made.payload()["addCommand"]
    assert add.endswith(" hub add <folder>")
    for pasted in (command, add.replace(" hub add <folder>", " hub list")):
        done = subprocess.run(pasted, shell=True, cwd=tmp_path, env=bare,
                              capture_output=True, text=True, timeout=30)
        assert done.returncode == 0, done.stderr
    assert {p.name: p.watch for p in hub_registry.load()}["Old one"] is True
    # Run from an engine folder, as the owner's hub is, the command names that folder.
    engine = tmp_path / "with space" / "engine"
    engine.mkdir(parents=True)
    (engine / "__main__.py").write_text("")
    monkeypatch.setattr(sys.modules["__main__"], "__file__", str(engine / "__main__.py"),
                        raising=False)
    assert shlex.split(hub.command("hub", "list"))[-3:] == [str(engine), "hub", "list"]


def test_a_malformed_project_leaves_the_others_correct(tmp_path, served):
    made, _ = served
    good = figures_project(tmp_path, "Good", work("building", "shipped"))
    torn = figures_project(tmp_path, "Torn", work("building"))
    (torn / "vizzer/vizzer-graph.json").write_text('{"items": [')
    odd = figures_project(tmp_path, "Odd item", [*work("shipped"), "not an item"])
    bad = figures_project(tmp_path, "Bad files", work("building", "shipped"),
                          config='[progress]\nhistory_path = "vizzer/progress-history.json"\n')
    (bad / "vizzer/progress-history.json").write_text("[1]")
    far = figures_project(tmp_path, "Far date", work("building", "shipped"),
                          config='[progress]\nhistory_path = "vizzer/progress-history.json"\n')
    (far / "vizzer/progress-history.json").write_text(
        '{"schema": 1, "updatedAt": "0001-01-01T00:00:00+14:00", "items": {}}')
    broken = figures_project(tmp_path, "Bad config", work("building"))
    (broken / "vizzer/vizzer.toml").write_text("not toml")
    rows, _ = rows_of(made)
    assert [rows["Good"][k] for k in ("shipped", "total", "inProgress")] == [1, 2, 1]
    assert [rows["Far date"][k] for k in ("data", "total", "shipped", "shippedRecently")] \
        == ["fresh", 2, 1, None]
    assert rows["Torn"]["data"] == "unreadable" and rows["Torn"]["total"] is None
    assert rows["Odd item"]["total"] is None and rows["Odd item"]["openQuestions"] == 0
    assert rows["Bad files"]["shippedRecently"] is None
    assert [rows["Bad files"][k] for k in ("shipped", "inProgress")] == [1, 1]
    assert rows["Bad config"]["blocked"] is None and rows["Bad config"]["inProgress"] == 1
    # Settings that cannot be read hide the questions, so the card has to say why.
    assert rows["Bad config"]["openQuestions"] is None
    assert "vizzer.toml" in rows["Bad config"]["questionError"]
    assert good.is_dir() and odd.is_dir()


# Enough of a browser to run the page's script and read back what it drew.
FAKE_DOM = r"""
global.window = globalThis;
const make = tag => ({tag, children: [], dataset: {}, attrs: {}, className: "", own: "",
  append(...all) { this.children.push(...all); },
  replaceChildren(...all) { this.children = all; this.own = ""; },
  set textContent(text) { this.own = String(text); this.children = []; },
  get textContent() { return this.own + this.children.map(c => typeof c === "string" ? c : c.textContent).join(""); },
  setAttribute(name, value) { this.attrs[name] = String(value); },
  removeAttribute(name) { delete this.attrs[name]; },
  addEventListener() {}, querySelector() { return null; }, focus() {}});
const byId = {};
global.document = {hidden: false, activeElement: null, createElement: make, documentElement: make("html"),
  getElementById: id => byId[id] || (byId[id] = make(id)), addEventListener() {}};
global.CSS = {escape: text => text};
global.addEventListener = () => {};
global.setInterval = () => 0;
global.fetch = async () => ({ok: true, json: async () => JSON.parse(process.argv[2])});
"""


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_the_page_shows_the_figures_as_text(tmp_path, served):
    made, port = served
    evil = "<img src=x onerror=alert(1)>"
    figures_project(tmp_path, "Fresh", work("building", "shipped", "shipped"))
    figures_project(tmp_path, "Old", work("building"), age=49)
    figures_project(tmp_path, "None")
    hub_registry.set_watch("Old", False)
    rows_of(made)
    payload = made.payload()
    payload["projects"][0]["name"] = evil
    page = ask(port, "/")[1]
    # The reader's text size is the one style set from the script.
    plain = page.replace("document.documentElement.style?.setProperty(`--type-scale`", "")
    assert plain != page
    assert "innerHTML" not in page and ".style" not in plain and "style=" not in page
    script = page.rsplit("<script", 1)[1].split(">", 1)[1].split("</script>")[0]
    program = tmp_path / "page.js"
    program.write_text(FAKE_DOM + script + """
setTimeout(() => {
  const all = node => typeof node === "string" ? [] : [node, ...node.children.flatMap(all)];
  const nodes = Object.values(byId).flatMap(all);
  console.log(JSON.stringify({text: Object.values(byId).map(n => n.textContent).join("\\n"),
    tags: nodes.map(n => n.tag),
    bars: nodes.filter(n => n.tag === "progress").map(n => [n.value, n.max, n.attrs["aria-label"]])}));
}, 20);
""")
    drawn = json.loads(subprocess.run(["node", str(program), json.dumps(payload)], check=True,
                                      capture_output=True, text=True, timeout=30).stdout)
    text = drawn["text"]
    assert evil in text and "img" not in drawn["tags"]
    assert text.count("hub watch '<project name>' on") == 1
    for expected in ("2 of 3 shipped", "66%", "Data from 49 days ago",
                     "Off for: Old", "no work graph",
                     "Automatic refresh is off for 1 project. To turn it on for one:",
                     "2 of 3 projects have old or no data"):
        assert expected in text, expected
    assert [2, 3, "All items: 2 of 3 shipped, 66%"] in drawn["bars"]


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_the_page_shows_gathered_and_off_computers_as_read_only_text(tmp_path, served):
    from vizzer import hub_computers

    made, port = served
    figures_project(tmp_path, "Local", work("building", "shipped"))
    rows_of(made)
    payload = made.payload()
    local = payload["projects"][0]
    local["computer"] = "main"
    evil = "<img src=x onerror=alert(1)>"
    question = {"id": "question:one", "storyId": "story:one", "prompt": evil,
                "options": [{"id": "a", "label": "Option A", "tradeoff": "Read this"}],
                "recommendation": {"optionId": "a", "rationale": "A reason"}, "default": "Wait"}
    remote = {**hub_computers.wire_row(local), "id": "remote:one", "name": evil,
              "remote": True, "computer": "north", "off": False,
              "asOf": "2027-01-01T12:00:00Z", "openQuestions": 1,
              "questions": [question], "todos": [{"id": question["id"], "prompt": evil}]}
    off = {**remote, "id": "remote:two", "name": "Sleeping project", "computer": "south", "off": True}
    payload["projects"] += [remote, off]
    payload["summary"] = hub.hub_facts.summary(payload["projects"])
    payload["computers"] = [{"name": "south", "reason": "computer is off or did not answer"}]
    page = ask(port, "/")[1]
    script = page.rsplit("<script", 1)[1].split(">", 1)[1].split("</script>")[0]
    fake = FAKE_DOM.replace("addEventListener() {}, querySelector()", "addEventListener(name, fn) { (this.listeners ||= {})[name] = fn; }, querySelector()")
    program = tmp_path / "gathered.js"
    program.write_text(fake + "\ndocument.querySelector = () => null;\n" + script + """
setTimeout(() => {
  const all = node => typeof node === "string" ? [] : [node, ...node.children.flatMap(all)];
  const cards = byId.projects.children;
  const north = cards.find(card => card.dataset.id === "remote:one");
  const south = cards.find(card => card.dataset.id === "remote:two");
  north.listeners.click({target: {closest: () => null}});
  const detail = byId.side, questions = byId["question-groups"];
  const nodes = [...all(north), ...all(south), ...all(detail), ...all(questions)];
  console.log(JSON.stringify({north: north.textContent, south: south.textContent,
    off: south.className, details: detail.textContent, questions: questions.textContent,
    summary: byId.summary.textContent, tags: nodes.map(n => n.tag),
    controls: all(detail).filter(n => ["a", "button", "select"].includes(n.tag)).map(n => n.textContent),
    answers: all(questions).filter(n => ["a", "button"].includes(n.tag)).map(n => n.textContent)}));
}, 20);
""")
    drawn = json.loads(subprocess.run(["node", str(program), json.dumps(payload)], check=True,
                                      capture_output=True, text=True, timeout=30).stdout)
    assert evil in drawn["north"] and evil in drawn["questions"] and "img" not in drawn["tags"]
    assert "open it on north" in drawn["north"] and "open it on north" in drawn["details"]
    assert "south is off, as of 2027-01-01T12:00:00Z" in drawn["south"]
    assert "off" in drawn["off"].split()
    assert "1 of 3 projects are on computers that are off, not counted" in drawn["summary"]
    assert "Option A: Read this" in drawn["questions"]
    assert "Open project" not in drawn["controls"] and "Sort next steps" not in drawn["controls"]
    assert "Hide" in drawn["controls"] and "Earlier" in drawn["controls"]
    assert not drawn["answers"] and "select" not in drawn["tags"]


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_the_page_forgets_cards_and_sort_choices_when_projects_disappear(tmp_path, served):
    made, port = served
    figures_project(tmp_path, "Local", work("building"))
    rows_of(made)
    payload = made.payload()
    script = ask(port, "/")[1].rsplit("<script", 1)[1].split(">", 1)[1].split("</script>")[0]
    program = tmp_path / "forget.js"
    program.write_text(FAKE_DOM + """
const initial = JSON.parse(process.argv[2]), id = initial.projects[0].id;
let current = initial, poll;
const key = "vizzer-hub-sort:" + id, storage = new Map([[key, "name"]]);
Object.defineProperty(globalThis, "localStorage", {value: {
  getItem: key => storage.get(key) || null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key)
}});
global.fetch = async () => ({ok: true, json: async () => JSON.parse(JSON.stringify(current))});
global.setInterval = fn => { poll = fn; return 0; };
""" + script + """
setTimeout(async () => {
  const first = byId.projects.children[0];
  current = {...initial, projects: []};
  await poll();
  const forgotten = !storage.has(key);
  current = initial;
  await poll();
  console.log(JSON.stringify({forgotten, newCard: first !== byId.projects.children[0]}));
}, 20);
""")
    drawn = json.loads(subprocess.run(["node", str(program), json.dumps(payload)], check=True,
                                      capture_output=True, text=True, timeout=30).stdout)
    assert drawn == {"forgotten": True, "newCard": True}


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_offline_questions_are_dated_and_excluded_from_all_page_counts(tmp_path, served):
    from vizzer import hub_computers

    made, port = served
    figures_project(tmp_path, "Local", work("building"))
    rows_of(made)
    payload = made.payload()
    local = hub_computers.wire_row(payload["projects"][0])
    question = {"id": "question:one", "storyId": "story:0", "prompt": "Choose?",
                "options": [], "recommendation": {}, "default": "Wait"}
    for name, off, hidden in (("Online", False, False), ("Offline", True, False),
                              ("Hidden online", False, True), ("Hidden offline", True, True)):
        payload["projects"].append({**local, "remote": True, "id": "id-" + name, "name": name,
                                    "computer": "north", "off": off, "hidden": hidden,
                                    "asOf": "2027-01-01T12:00:00Z", "openQuestions": 1,
                                    "questions": [question], "todos": [question]})
    payload["summary"] = hub.hub_facts.summary([row for row in payload["projects"] if not row["hidden"]])
    script = ask(port, "/")[1].rsplit("<script", 1)[1].split(">", 1)[1].split("</script>")[0]
    program = tmp_path / "counts.js"
    program.write_text(FAKE_DOM + script + """
setTimeout(() => console.log(JSON.stringify({
  headline: byId.summary.textContent, questions: byId["question-summary"].textContent,
  groups: byId["question-groups"].textContent, hidden: byId.hidden.children[0].textContent,
  hiddenRows: byId.hidden.textContent
})), 20);
""")
    drawn = json.loads(subprocess.run(["node", str(program), json.dumps(payload)], check=True,
                                      capture_output=True, text=True, timeout=30).stdout)
    assert drawn["headline"].startswith("1 open question ·")
    assert drawn["questions"].startswith("1 open question ·")
    assert "Offline · 1 question" in drawn["groups"] and "as of 2027-01-01T12:00:00Z" in drawn["groups"]
    assert drawn["hidden"] == "2 hidden projects · 1 open question"
    assert "as of 2027-01-01T12:00:00Z" in drawn["hiddenRows"]


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_the_hub_offers_built_in_and_private_themes(tmp_path, served):
    made, port = served
    home = Path(os.environ["VIZZER_HOME"])
    theme = home / "themes/paper/theme.css"
    theme.parent.mkdir(parents=True)
    theme.write_text(':root[data-theme="paper"]{--ink:#111111;--font-text:"Invented Sans"}')
    for family in ("Invented Sans", "Unused Serif"):
        (home / "fonts" / family).mkdir(parents=True)
        (home / "fonts" / family / "face.woff2").write_bytes(b"wOF2 invented")
        (home / "fonts" / family / "faces.json").write_text(
            '[{"file": "face.woff2", "weight": "400", "style": "normal"}]')
    (home / "fonts/Invented Sans/Loud.WOFF2").write_bytes(b"wOF2 loud")
    (home / "fonts/Invented Sans/faces.json").write_text(json.dumps(
        [{"file": name, "weight": "400", "style": "normal"}
         for name in ("face.woff2", "Loud.WOFF2")]))
    made.scan_themes()

    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
    connection.request("GET", "/local/fonts/Invented%20Sans/face.woff2")
    response = connection.getresponse()
    assert (response.status, response.read()) == (200, b"wOF2 invented")
    assert response.getheader("Cross-Origin-Resource-Policy") == "same-origin"
    connection.request("GET", "/local/fonts/Invented%20Sans/Loud.WOFF2")
    response = connection.getresponse()
    assert (response.read(), response.getheader("Content-Type")) == (b"wOF2 loud", "font/woff2")
    for path in ("/local/fonts/Unused%20Serif/face.woff2", "/local/themes/paper/theme.css",
                 "/local/fonts/Invented%20Sans/faces.json", "/local/fonts/../hub.json"):
        assert ask(port, path)[0] == 404, path
    assert ask(port, "/local/themes.js", headers={"Host": "evil.example"})[0] == 421

    connection.request("GET", "/")
    response = connection.getresponse()
    page, policy = response.read().decode(), response.getheader("Content-Security-Policy")
    assert "font-src 'self'" in policy and "unsafe-inline" not in policy
    built_in = ["system", "cyber", "rez", "orange", "slate"]

    script = page.rsplit("<script", 1)[1].split(">", 1)[1].split("</script>")[0]
    program = tmp_path / "themes.js"
    program.write_text(FAKE_DOM + """
global.window = globalThis;
document.head = make("head");
global.localStorage = {getItem: () => "paper", setItem() {}};
""" + ask(port, "/local/themes.js")[1] + script + """
setTimeout(() => console.log(JSON.stringify({chosen: document.documentElement.attrs["data-theme"],
  offered: byId.themechoice.children.map(o => [o.value, o.textContent]),
  css: document.head.textContent})), 20);
""")
    drawn = json.loads(subprocess.run(
        ["node", str(program), '{"projects": []}'], check=True, capture_output=True,
        text=True, timeout=30).stdout)
    assert drawn["chosen"] == "paper" and ["paper", "Paper"] in drawn["offered"]
    assert all(any(option[0] == name for option in drawn["offered"]) for name in built_in)
    assert "local/fonts/Invented Sans/face.woff2" in drawn["css"]
    assert "Unused Serif" not in drawn["css"]

    answers = iter([b"once"])  # the theme thread replaces the files after one lookup
    real = made.theme_file
    made.theme_file = lambda name: next(answers, None)
    assert ask(port, "/local/themes.js") == (200, "once")
    assert ask(port, "/local/themes.js")[0] == 404
    made.theme_file = real

    theme.write_text(':root[data-theme="paper"]{--ink:#222222}')
    made.scan_themes()
    assert "#222222" in ask(port, "/local/themes.js")[1]


@pytest.mark.parametrize("how", ["watch", "open"])
def test_a_stop_signal_ends_a_refresh_under_way(make_project, how):
    project = hub_registry.add(make_project("Midway"))
    if how == "open":
        hub_registry.set_watch("Midway", False)
    (project.root / "stall").touch()
    port = free_port()
    source = str(Path(hub.__file__).resolve().parents[1])
    child = subprocess.Popen(
        [sys.executable, "-m", "vizzer", "hub", "serve", "--port", str(port)],
        env={**os.environ, "PYTHONPATH": source}, stdout=subprocess.PIPE, text=True)
    try:
        assert str(port) in child.stdout.readline()
        if how == "open":
            token = json.loads(ask(port, "/api/projects")[1])["csrfToken"]
            assert ask(port, f"/api/projects/{project.id}/open", "POST", "",
                       write_headers(port, **{"X-Vizzer-CSRF": token}))[0] == 202
        stalled = project.root / "stalled"
        pid = int(wait_for(lambda: stalled.exists() and stalled.read_text(), 30))
        child.send_signal(signal.SIGTERM)
        assert child.wait(30) == 0
        with pytest.raises(ProcessLookupError):
            os.kill(pid, 0)
    finally:
        child.kill()
        child.wait()


def test_a_stop_signal_ends_the_hub_and_its_servers(make_project, tmp_path):
    project = hub_registry.add(make_project("Stopping"))
    port = free_port()
    source = str(Path(hub.__file__).resolve().parents[1])
    child = subprocess.Popen(
        [sys.executable, "-m", "vizzer", "hub", "serve", "--port", str(port)],
        env={**os.environ, "PYTHONPATH": source}, stdout=subprocess.PIPE, text=True)
    try:
        assert str(port) in child.stdout.readline()
        token = json.loads(ask(port, "/api/projects")[1])["csrfToken"]
        assert ask(port, f"/api/projects/{project.id}/open", "POST", "",
                   write_headers(port, **{"X-Vizzer-CSRF": token}))[0] == 202

        def url():
            [row] = json.loads(ask(port, "/api/projects")[1])["projects"]
            return row["url"]
        opened_port = int(wait_for(url, 30).split(":")[2].split("/")[0])
        child.send_signal(signal.SIGTERM)
        assert child.wait(20) == 0
        with pytest.raises(OSError):
            ask(opened_port)
    finally:
        child.kill()
        child.wait()

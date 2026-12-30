"""A project page links back to the hub. Story: back-to-all-projects.md"""
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import urllib.request

import pytest

from vizzer import cli, hub, hub_address, local_themes
from vizzer.cli import main


@pytest.fixture
def project(make_repo, tmp_path):
    """A served project that the hub did not start."""
    root = make_repo(tmp_path, "mixed_proj")
    for verb in ("sync", "render"):
        assert main([verb, "--root", str(root)]) == 0
    cfg = cli._load_config(root, "test")
    server = cli._make_serve_server(
        root, cli._read_graph(root), cli._output_dir(cfg, root, "test"), 0, cfg)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def linked():
        with urllib.request.urlopen(f"http://127.0.0.1:{server.server_port}/api/project-hub") as reply:
            return json.load(reply)["url"]

    yield linked
    server.shutdown()
    server.server_close()


def test_a_project_finds_the_running_hub(project, monkeypatch):
    monkeypatch.setattr(hub.Hub, "scan_themes", lambda self: None)
    monkeypatch.setattr(hub.Hub, "scan_facts", lambda self: None)
    seen = []

    def serve_forever(server):  # the hub's address is bound: look, then let it end
        seen.append((project(), f"http://127.0.0.1:{server.server_port}/"))

    monkeypatch.setattr(hub.ThreadingHTTPServer, "serve_forever", serve_forever)
    assert hub._serve_alone(0, False) == 0
    assert len(seen) == 1 and seen[0][0] == seen[0][1]
    assert project() == ""


def test_a_stopped_or_foreign_hub_is_never_linked(project, monkeypatch):
    assert project() == ""
    crash = "import os, sys; from vizzer import hub_address as h\n" \
            "with h.recorded(sys.argv[1]): print('up', flush=True); sys.stdin.read(1); os._exit(9)"
    source = str(Path(hub_address.__file__).parents[1])
    hub_process = subprocess.Popen(
        [sys.executable, "-c", crash, "http://127.0.0.1:8123/"], stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, env={**os.environ, "PYTHONPATH": source})
    assert hub_process.stdout.readline() == b"up\n"
    assert project() == "http://127.0.0.1:8123/"
    hub_process.communicate(b"x")  # ends without tidying up, as a crash does
    assert (local_themes.home() / "hub-address").read_text() == "http://127.0.0.1:8123/\n"
    assert project() == ""
    for url in ("https://127.0.0.1:8470/", "http://elsewhere.example:8470/",
                "http://localhost:8470@elsewhere.example/", "javascript:alert(1)", ""):
        with hub_address.recorded(url):
            assert project() == ""
    with hub_address.recorded("http://localhost:8123/"):  # a shorter address replaces the last
        assert project() == "http://localhost:8123/"
    # A hub that is starting never vouches for the address an earlier one left.
    seen, lock = [], hub_address.fcntl.flock

    def flock(number, how):
        lock(number, how)
        if how == hub_address.fcntl.LOCK_EX:
            seen.append(project())

    monkeypatch.setattr(hub_address.fcntl, "flock", flock)
    with hub_address.recorded("http://localhost:8124/"):
        assert seen == [""] and project() == "http://localhost:8124/"

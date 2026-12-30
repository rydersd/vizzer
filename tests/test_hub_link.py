"""A project page links back to the hub. Story: back-to-all-projects.md"""
import json
import threading
import urllib.request

import pytest

from vizzer import cli, hub, hub_address
from vizzer.cli import main


@pytest.fixture
def project(make_repo, tmp_path, monkeypatch):
    """A served project that the hub did not start."""
    monkeypatch.delenv("VIZZER_HUB_URL", raising=False)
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


def test_a_stopped_or_foreign_hub_is_never_linked(project, monkeypatch, _closed_loopback_port):
    assert project() == ""
    hub_address.record(f"http://127.0.0.1:{_closed_loopback_port}/")  # a hub that crashed
    assert project() == ""
    monkeypatch.setattr(hub_address, "_answers", lambda port: True)
    assert project() == f"http://127.0.0.1:{_closed_loopback_port}/"
    for url in ("https://127.0.0.1:8470/", "http://elsewhere.example:8470/",
                "http://localhost:8470@elsewhere.example/", "javascript:alert(1)", ""):
        hub_address.record(url)
        assert project() == ""
        monkeypatch.setenv("VIZZER_HUB_URL", url or "http://elsewhere.example:1/")
        assert project() == ""
        monkeypatch.delenv("VIZZER_HUB_URL")
    monkeypatch.setenv("VIZZER_HUB_URL", "http://localhost:8123/")
    assert project() == "http://localhost:8123/"

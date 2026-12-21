"""LocalCluster load strip: served data remains local and display-only."""
from __future__ import annotations

import http.client
import json
import shutil
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from vizzer.cli import _make_serve_server, _read_graph, main


NOW = 1_800_000_000_000


def _machine(name, **extra):
    machine = {
        "name": name, "os": "macOS", "local": False, "online": True,
        "observedAt": NOW, "cpuPercent": 37.5,
        "memory": {"usedBytes": 4_000_000_000, "totalBytes": 8_000_000_000},
        "gpus": [{"name": "GPU", "utilizationPercent": 12.0,
                  "usedBytes": 1_000_000_000, "totalBytes": 2_000_000_000}],
    }
    machine.update(extra)
    return machine


class _FeedHandler(BaseHTTPRequestHandler):
    payload = {}
    status = 200

    def do_GET(self):
        self.send_response(self.status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(self.payload).encode("utf-8"))

    def log_message(self, _format, *_args):
        return


@pytest.fixture
def feed_server():
    server = ThreadingHTTPServer(("127.0.0.1", 0), _FeedHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def _served(repo, feed_url):
    config = repo / "vizzer/vizzer.toml"
    # A top-level key must come before the first [table], or TOML files it under that table.
    config.write_text(f'cluster_load_url = "{feed_url}"\n'
                      + config.read_text(encoding="utf-8"), encoding="utf-8")
    assert main(["refresh", "--root", str(repo)]) == 0
    server = _make_serve_server(repo, _read_graph(repo), repo / "vizzer/views", 0,
                                csrf_token="test-token")
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, thread


def _get(server, path="/api/cluster-load"):
    host, port = server.server_address[:2]
    connection = http.client.HTTPConnection(host, port, timeout=3)
    try:
        connection.request("GET", path)
        response = connection.getresponse()
        return response.status, json.loads(response.read())
    finally:
        connection.close()


def _status(server, path):
    host, port = server.server_address[:2]
    connection = http.client.HTTPConnection(host, port, timeout=3)
    try:
        connection.request("GET", path)
        response = connection.getresponse()
        response.read()
        return response.status
    finally:
        connection.close()


def _stop(server, thread):
    server.shutdown()
    server.server_close()
    thread.join(timeout=2)


def _markup(payload):
    node = shutil.which("node")
    assert node, "Node is required for the constellation page harness"
    source = ("src/vizzer/render/constellation/cluster_load.js")
    script = """
const fs=require('fs'),vm=require('vm');
const sandbox={console,JSON,Number,Math,String,Date,Set,Map,
  esc:value=>String(value).replace(/[&<>\"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),sandbox);
process.stdout.write(sandbox.clusterLoadMarkup(JSON.parse(fs.readFileSync(0,'utf8'))));
"""
    result = subprocess.run([node, "-e", script, source], input=json.dumps(payload),
                            text=True, capture_output=True, check=True, timeout=5)
    return result.stdout


def test_strip_lists_every_cluster_machine(tmp_path, make_repo, feed_server):
    _FeedHandler.payload = {"version": 1, "observedAt": NOW, "error": None,
                            "machines": [_machine(name) for name in
                                         ("rezmac", "rezbox", "doombook", "rez4090", "rez23")]}
    url = f"http://127.0.0.1:{feed_server.server_port}/_llm-switcher/machines"
    server, thread = _served(make_repo(tmp_path, "mixed_proj"), url)
    try:
        status, body = _get(server)
    finally:
        _stop(server, thread)
    assert status == 200 and body["source"] == "ok", body
    assert [machine["name"] for machine in body["machines"]] == [
        "rezmac", "rezbox", "doombook", "rez4090", "rez23"]
    markup = _markup(body)
    for name in ("rezmac", "rezbox", "doombook", "rez4090", "rez23"):
        assert name in markup


def test_unreported_values_read_unknown_not_zero(tmp_path, make_repo, feed_server):
    _FeedHandler.payload = {"version": 1, "observedAt": NOW, "error": None,
                            "machines": [_machine("rezbox", cpuPercent=None,
                                memory=None, gpus=[{"name": "GPU", "utilizationPercent": None,
                                                    "usedBytes": None, "totalBytes": None}])]}
    server, thread = _served(make_repo(tmp_path, "mixed_proj"),
                             f"http://127.0.0.1:{feed_server.server_port}/machines")
    try:
        _status, body = _get(server)
    finally:
        _stop(server, thread)
    markup = _markup(body)
    assert markup.count("unknown") >= 3
    assert "CPU 0%" not in markup and "GPU 0%" not in markup


def test_offline_and_stale_machines_are_marked(tmp_path, make_repo, feed_server, monkeypatch):
    _FeedHandler.payload = {"version": 1, "observedAt": NOW, "error": None,
                            "machines": [_machine("offline", online=False),
                                         _machine("stale", observedAt=NOW - 15_001)]}
    monkeypatch.setattr("vizzer.serve_extensions.time.time", lambda: NOW / 1000)
    server, thread = _served(make_repo(tmp_path, "mixed_proj"),
                             f"http://127.0.0.1:{feed_server.server_port}/machines")
    try:
        _status, body = _get(server)
    finally:
        _stop(server, thread)
    markup = _markup(body)
    assert "offline" in markup and "stale" in markup
    stale = next(machine for machine in body["machines"] if machine["name"] == "stale")
    assert stale["cpuPercent"] is None and stale["memory"] is None


def test_missing_source_shows_one_line_and_vizzer_still_works(tmp_path, make_repo):
    server, thread = _served(make_repo(tmp_path, "mixed_proj"),
                             "http://127.0.0.1:1/_llm-switcher/machines")
    try:
        status, body = _get(server)
        page_status = _status(server, "/constellation.html")
    finally:
        _stop(server, thread)
    assert status == 200 and body["source"] == "unavailable"
    assert page_status == 200
    assert "LocalCluster isn't running" in _markup(body)


def test_strip_stays_one_line_and_overflows_to_more_button():
    node = shutil.which("node")
    assert node, "Node is required for the constellation page harness"
    source = "src/vizzer/render/constellation/cluster_load.js"
    script = """
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const sandbox={console,JSON,Number,Math,String,Date,Set,Map};vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),sandbox);
const machines=['a','b','c','d','e'].map(name=>({name}));
const out=sandbox.partitionClusterMachines(machines,120,()=>40);
assert.equal(JSON.stringify(out.visible.map(machine=>machine.name)),JSON.stringify(['a','b']));
assert.equal(JSON.stringify(out.hidden.map(machine=>machine.name)),JSON.stringify(['c','d','e']));
"""
    subprocess.run([node, "-e", script, source], check=True, timeout=5)

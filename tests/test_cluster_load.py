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
from constellation_scripts import script_file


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
    redirect_to = None

    def do_GET(self):
        self.send_response(self.status)
        if self.redirect_to:
            self.send_header("Location", self.redirect_to)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        if not self.redirect_to:
            self.wfile.write(json.dumps(self.payload).encode("utf-8"))

    def log_message(self, _format, *_args):
        return


@pytest.fixture
def feed_server():
    _FeedHandler.payload = {}
    _FeedHandler.status = 200
    _FeedHandler.redirect_to = None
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
    connection = http.client.HTTPConnection(host, port, timeout=20)
    try:
        connection.request("GET", path)
        response = connection.getresponse()
        return response.status, json.loads(response.read())
    finally:
        connection.close()


def _status(server, path):
    host, port = server.server_address[:2]
    connection = http.client.HTTPConnection(host, port, timeout=20)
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


def _model(payload):
    node = shutil.which("node")
    assert node, "Node is required for the constellation page harness"
    source = str(script_file("cluster_load.js"))
    script = """
const fs=require('fs'),vm=require('vm');
const sandbox={console,JSON,Number,Math,String,Date,Set,Map,
  esc:value=>String(value).replace(/[&<>\"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),sandbox);
process.stdout.write(JSON.stringify(sandbox.clusterLoadModel(JSON.parse(fs.readFileSync(0,'utf8')))));
"""
    result = subprocess.run([node, "-e", script, source], input=json.dumps(payload),
                            text=True, capture_output=True, check=True, timeout=5)
    return json.loads(result.stdout)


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
    model = _model(body)
    assert [machine["name"] for machine in model["visible"]] == [
        "rezmac", "rezbox", "doombook", "rez4090", "rez23"]


def test_unreported_values_read_unknown_not_zero(tmp_path, make_repo, feed_server):
    _FeedHandler.payload = {"version": 1, "observedAt": NOW, "error": None,
                            "machines": [_machine("rezbox", cpuPercent=False,
                                memory={"usedBytes": False, "totalBytes": False},
                                gpus=[{"name": "GPU", "utilizationPercent": False,
                                       "usedBytes": False, "totalBytes": False}])]}
    server, thread = _served(make_repo(tmp_path, "mixed_proj"),
                             f"http://127.0.0.1:{feed_server.server_port}/machines")
    try:
        _status, body = _get(server)
    finally:
        _stop(server, thread)
    rendered = _model(body)["visible"][0]
    assert rendered["cpu"] == rendered["gpu"] == "unknown"
    assert rendered["memory"] == "unknown/unknown"
    machine = body["machines"][0]
    assert machine["cpuPercent"] is None
    assert machine["memory"] == {"usedBytes": None, "totalBytes": None}
    assert machine["gpus"][0]["utilizationPercent"] is None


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
    rendered = {machine["name"]: machine for machine in _model(body)["visible"]}
    assert rendered["offline"]["state"] == "offline"
    assert rendered["stale"]["state"] == "stale"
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
    assert _model(body)["message"] == (
        "LocalCluster isn't running — open the LocalCluster app from Applications "
        "to show machine load."
    )


def test_redirected_source_is_unavailable_and_target_is_never_requested(
    tmp_path, make_repo, feed_server
):
    hits = []

    class TargetHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            hits.append(self.path)
            self.send_response(200)
            self.end_headers()

        def log_message(self, _format, *_args):
            return

    target = ThreadingHTTPServer(("127.0.0.1", 0), TargetHandler)
    target_thread = threading.Thread(target=target.serve_forever, daemon=True)
    target_thread.start()
    _FeedHandler.status = 302
    _FeedHandler.redirect_to = f"http://127.0.0.1:{target.server_port}/redirect-target"
    server, thread = _served(
        make_repo(tmp_path, "mixed_proj"),
        f"http://127.0.0.1:{feed_server.server_port}/machines",
    )
    try:
        status, body = _get(server)
    finally:
        _stop(server, thread)
        target.shutdown()
        target.server_close()
        target_thread.join(timeout=2)
    assert status == 200
    assert body["source"] == "unavailable"
    assert hits == []


@pytest.mark.parametrize("feed_url", [
    "http://localhost:1/machines",
    "http://192.0.2.1:1/machines",
])
def test_nonliteral_loopback_source_is_unavailable(tmp_path, make_repo, feed_url):
    server, thread = _served(make_repo(tmp_path, "mixed_proj"), feed_url)
    try:
        status, body = _get(server)
    finally:
        _stop(server, thread)
    assert status == 200
    assert body["source"] == "unavailable"


def test_strip_stays_one_line_and_overflows_to_more_button():
    node = shutil.which("node")
    assert node, "Node is required for the constellation page harness"
    source = str(script_file("cluster_load.js"))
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


def test_feed_request_ignores_proxy_environment(tmp_path, make_repo, feed_server, monkeypatch):
    proxied = []

    class ProxyHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            proxied.append(self.path)
            self.send_response(502)
            self.end_headers()

        def log_message(self, _format, *_args):
            return

    proxy = ThreadingHTTPServer(("127.0.0.1", 0), ProxyHandler)
    proxy_thread = threading.Thread(target=proxy.serve_forever, daemon=True)
    proxy_thread.start()
    for name in ("HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"):
        monkeypatch.setenv(name, f"http://127.0.0.1:{proxy.server_port}")
    for name in ("NO_PROXY", "no_proxy"):
        monkeypatch.delenv(name, raising=False)
    _FeedHandler.payload = {"version": 1, "observedAt": NOW, "error": None, "machines": [_machine("rezmac")]}
    server, thread = _served(make_repo(tmp_path, "mixed_proj"),
                             f"http://127.0.0.1:{feed_server.server_port}/_llm-switcher/machines")
    try:
        status, body = _get(server)
    finally:
        _stop(server, thread)
        proxy.shutdown()
        proxy.server_close()
        proxy_thread.join(timeout=2)
    assert proxied == []
    assert status == 200 and body["source"] == "ok", body


def test_percentages_are_whole_numbers():
    machine = _machine("doombook")
    machine.update({"cpuPercent": 60.2589641434263, "stale": False,
                    "gpus": [{"name": "RTX 4090", "utilizationPercent": 12.55}]})
    rendered = _model({"source": "ok", "message": None, "machines": [machine]})["visible"][0]
    assert rendered["cpu"] == "60%" and rendered["gpu"] == "13%"


def test_strip_renders_without_layout_when_chips_cannot_be_measured():
    """A page harness (or any DOM without layout) must still render every machine, never throw."""
    node = shutil.which("node")
    assert node, "Node is required for the constellation page harness"
    script = r"""
const fs=require('fs'),vm=require('vm');
let rendered=null;
const host={hidden:true,clientWidth:0,querySelectorAll:()=>[],querySelector:()=>null,
  getBoundingClientRect:()=>({height:0,width:0,right:0})};
const sandbox={console,JSON,Number,Math,String,Date,Set,Map,parseFloat,
  window:{VizzerReact:{renderRegion:(_name,model)=>{rendered=model}}},
  getComputedStyle:()=>({columnGap:'0px',paddingLeft:'0px',paddingRight:'0px'}),
  document:{getElementById:()=>host,documentElement:{style:{setProperty(){}}}},
  esc:value=>String(value)};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),sandbox);
vm.runInContext(`clusterLoadPayload=${process.argv[2]};renderClusterLoad();`,sandbox);
process.stdout.write(JSON.stringify(rendered));
"""
    payload = json.dumps({"source": "ok", "message": None,
                          "machines": [_machine(name) for name in ("rezmac", "rezbox", "doombook")]})
    result = subprocess.run([node, "-e", script, str(script_file("cluster_load.js")), payload],
                            text=True, capture_output=True, timeout=5)
    assert result.returncode == 0, result.stderr
    for name in ("rezmac", "rezbox", "doombook"):
        assert name in result.stdout
    assert "cluster-more" not in result.stdout


def test_tests_never_read_the_machines_live_local_cluster(tmp_path, make_repo):
    # A project that leaves cluster_load_url at its default must not see
    # whatever LocalCluster happens to run on the test machine.
    from test_question_http import _prepare_repo, _request, _start, _stop

    repo = _prepare_repo(tmp_path, make_repo)
    server, thread, connection, _guarded = _start(repo)
    try:
        status, data = _request(connection, "GET", "/api/cluster-load")
    finally:
        _stop(server, thread, connection)
    assert status == 200
    assert data["source"] == "unavailable", data
    assert data["machines"] == []


def test_default_feed_is_localclusters_local_only_port():
    # LocalCluster serves the machines feed only on its 127.0.0.1 control
    # listener (8089); its model port (8090) answers 421 for that route.
    # Read the default in a child process: the autouse isolation fixture
    # patches it in this one.
    import os
    import sys
    from pathlib import Path
    import vizzer
    # The child does not inherit pytest's pythonpath setting.
    src = str(Path(vizzer.__file__).resolve().parents[1])
    shipped = subprocess.run(
        [sys.executable, "-c",
         "from vizzer import config; print(config.DEFAULTS['cluster_load_url'])"],
        capture_output=True, text=True, check=True,
        env={**os.environ, "PYTHONPATH": src}).stdout.strip()
    assert shipped == "http://127.0.0.1:8089/_llm-switcher/machines"

import binascii
import hashlib
import http.client
import json
import os
import shutil
import struct
import threading
import zlib
from pathlib import Path

import pytest

from vizzer import story_graph_http as http_routes
from vizzer import story_graph_seed as seeder
from vizzer import story_graph_store as store
from vizzer import story_graph_summaries as summaries
from vizzer.cli import _make_serve_server, _read_graph, main
from vizzer.config import Config

STORE = "Lantern Road - viz"
TOKEN = "test-token"
FIXTURE_WIKI = Path(__file__).parent / "fixtures" / "story_project" / "wiki"
SEED = (
    '\n[story_graph.seed]\n'
    'movements = "wiki/story/outline.md#Causal chronology — what happens in the world"\n'
    'scenes = ["wiki/story/opening-scene.md", "wiki/story/sections/*/README.md"]\n'
    'beats = ["wiki/story/opening-scene.md#Beats", "wiki/story/sections/crossing/README.md#Beats"]\n'
    'shots = ["wiki/story/prompts/*"]\n'
)


def _chunk(kind, data):
    body = kind + data
    return (struct.pack(">I", len(data)) + body
            + struct.pack(">I", binascii.crc32(body) & 0xFFFFFFFF))


def make_png(width=4, height=4):
    raw = (b"\x00" + b"\x20\x80\xc0" * width) * height
    return (b"\x89PNG\r\n\x1a\n"
            + _chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + _chunk(b"IDAT", zlib.compress(raw))
            + _chunk(b"IEND", b""))


def site_path(site, node, folder):
    return store.node_dir(site.repo, site.cfg, node) / folder


class Site:
    def __init__(self, repo, server, thread):
        self.repo, self.server, self.thread = repo, server, thread
        host, port = server.server_address[:2]
        self.host, self.port = host, port
        self.origin = f"http://{host}:{port}"
        self.cfg = Config(data={"story_graph": {"store": STORE}})

    def raw(self, method, path, body=None, headers=None, content_type=None):
        conn = http.client.HTTPConnection(self.host, self.port, timeout=5)
        hdrs = dict(headers or {})
        if body is not None:
            hdrs["Content-Length"] = str(len(body))
            if content_type:
                hdrs["Content-Type"] = content_type
        try:
            conn.request(method, path, body=body, headers=hdrs)
            resp = conn.getresponse()
            return resp.status, dict(resp.getheaders()), resp.read()
        finally:
            conn.close()

    def get(self, path):
        status, headers, data = self.raw("GET", path)
        return status, headers, data

    def get_json(self, path):
        status, _, data = self.get(path)
        return status, json.loads(data) if data else None

    def guarded(self):
        return {"Origin": self.origin, "X-Vizzer-CSRF": TOKEN}

    def post(self, path, body, guarded=True):
        status, _, data = self.raw(
            "POST", path, json.dumps(body).encode(),
            self.guarded() if guarded else {}, "application/json")
        return status, json.loads(data) if data else None

    def upload(self, path, data, guarded=True):
        status, _, out = self.raw(
            "POST", path, data, self.guarded() if guarded else {},
            "application/octet-stream")
        return status, json.loads(out) if out else None

    def add(self, level, title, parent=None):
        store.apply(self.repo, self.cfg,
                    [{"op": "add_node", "level": level, "title": title, "parent": parent}],
                    actor="agent")
        graph = store.load(self.repo, self.cfg)
        return [n for n in graph.nodes.values() if n.title == title][0]

    def folder(self, node, name):
        path = store.node_dir(self.repo, self.cfg, node) / name
        path.mkdir(parents=True, exist_ok=True)
        return path


@pytest.fixture
def site_factory(tmp_path, make_repo):
    started = []

    def build(enabled=True, seed=False):
        repo = make_repo(tmp_path, "mixed_proj")
        toml = repo / "vizzer/vizzer.toml"
        extra = f'\n[story_graph]\nstore = "{STORE}"\nthumb_px = 80\n' if enabled else ""
        if enabled and seed:
            extra += SEED
            shutil.copytree(FIXTURE_WIKI, repo / "wiki")
        toml.write_text(toml.read_text() + extra, encoding="utf-8")
        assert main(["refresh", "--root", str(repo)]) == 0
        server = _make_serve_server(
            repo, _read_graph(repo), repo / "vizzer/views", 0, csrf_token=TOKEN)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        site = Site(repo, server, thread)
        started.append(site)
        return site

    yield build
    for site in started:
        site.server.shutdown()
        site.server.server_close()
        site.thread.join(timeout=2)


def test_get_graph_disabled_is_404(site_factory):
    site = site_factory(enabled=False)
    status, body = site.get_json("/api/story-graph")
    assert status == 404 and "error" in body


def test_get_graph_includes_csrf_token(site_factory):
    site = site_factory()
    site.add("movement", "Act One")
    status, body = site.get_json("/api/story-graph")
    assert status == 200 and body["csrfToken"] == TOKEN


def test_get_graph_returns_graph_summaries_changed_and_thumb_px(site_factory):
    site = site_factory()
    node = site.add("movement", "Act One")
    status, body = site.get_json("/api/story-graph")
    assert status == 200
    assert node.id in body["graph"]["nodes"] or any(
        n["id"] == node.id for n in body["graph"]["nodes"])
    assert body["summaries"] == {} and body["changed"] == [] and body["thumb_px"] == 80


def test_owner_apply_sets_state(site_factory):
    site = site_factory()
    node = site.add("movement", "Act One")
    revision = store.load(site.repo, site.cfg).revision
    status, body = site.post("/api/story-graph/apply", {
        "expected_revision": revision,
        "ops": [{"op": "set_state", "id": node.id, "state": "owner-established"}]})
    assert status == 200, body
    assert store.load(site.repo, site.cfg).nodes[node.id].state == "owner-established"


def test_apply_conflict_is_409(site_factory):
    site = site_factory()
    node = site.add("movement", "Act One")
    stale = store.load(site.repo, site.cfg).revision - 1
    before = store.load(site.repo, site.cfg).revision
    status, body = site.post("/api/story-graph/apply", {
        "expected_revision": stale,
        "ops": [{"op": "rename_node", "id": node.id, "title": "Renamed"}]})
    assert status == 409 and "revision" in body["error"]
    assert store.load(site.repo, site.cfg).revision == before


def test_apply_refusal_is_400_with_problems(site_factory):
    site = site_factory()
    node = site.add("movement", "Act One")
    status, body = site.post("/api/story-graph/apply", {
        "expected_revision": store.load(site.repo, site.cfg).revision,
        "ops": [{"op": "move_node", "id": node.id, "parent": node.id, "order": 1}]})
    assert status == 400 and body["error"] and isinstance(body["problems"], list)
    assert body["problems"]


def test_apply_and_undo_require_an_integer_revision(site_factory):
    site = site_factory()
    node = site.add("movement", "Act One")
    ops = [{"op": "rename_node", "id": node.id, "title": "Renamed"}]
    for bad in (None, "1", True, 1.5):
        assert site.post("/api/story-graph/apply", {"expected_revision": bad, "ops": ops})[0] == 400
        assert site.post("/api/story-graph/undo", {"expected_revision": bad})[0] == 400
    assert site.post("/api/story-graph/undo", {})[0] == 400
    assert store.load(site.repo, site.cfg).nodes[node.id].title == "Act One"


def test_undo_route_restores_previous_revision(site_factory):
    site = site_factory()
    node = site.add("movement", "Act One")
    site.post("/api/story-graph/apply", {
        "expected_revision": store.load(site.repo, site.cfg).revision,
        "ops": [{"op": "rename_node", "id": node.id, "title": "Renamed"}]})
    status, body = site.post("/api/story-graph/undo", {"expected_revision": store.load(site.repo, site.cfg).revision})
    assert status == 200, body
    assert store.load(site.repo, site.cfg).nodes[node.id].title == "Act One"


def test_post_without_csrf_is_refused(site_factory):
    site = site_factory()
    node = site.add("movement", "Act One")
    revision = store.load(site.repo, site.cfg).revision
    body = {"expected_revision": revision,
            "ops": [{"op": "set_state", "id": node.id, "state": "owner-established"}]}
    status, out = site.post("/api/story-graph/apply", body, guarded=False)
    assert status == 403 and "CSRF" in out["error"]
    assert store.load(site.repo, site.cfg).revision == revision
    for path in ("undo", "pin-summary", "pull-original"):
        assert site.post("/api/story-graph/" + path, {}, guarded=False)[0] == 403
    assert site.upload(f"/api/story-graph/upload?id={node.id}&name=a.png",
                       make_png(), guarded=False)[0] == 403


def test_file_name_traversal_is_refused(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    (site.repo / STORE / "secret.txt").write_text("secret")
    site.folder(node, "images")
    for query in (
        f"id={node.id}&folder=images&name=..%2F..%2Fgraph.json",
        f"id={node.id}&folder=images&name=a%2Fb",
        f"id={node.id}&folder=images&name=..",
        f"id={node.id}&folder=images&name=%2Fetc%2Fpasswd",
        f"id={node.id}&folder=images&name=a%5Cb",
        f"id={node.id}&folder=..&name=graph.json",
        f"id={node.id}&folder=..%2F..&name=graph.json",
        f"id={node.id}&folder=nodes&name=graph.json",
    ):
        status, _, data = site.get("/api/story-graph/file?" + query)
        assert status in (400, 404), query
        assert b"secret" not in data and b'"schema"' not in data


def test_file_symlink_escaping_the_node_folder_is_refused(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    images = site.folder(node, "images")
    outside = site.repo / STORE / "secret.txt"
    outside.write_text("secret")
    (images / "link.txt").symlink_to(outside)
    status, _, data = site.get(f"/api/story-graph/file?id={node.id}&folder=images&name=link.txt")
    assert status in (400, 403, 404) and b"secret" not in data
    status, body = site.get_json(f"/api/story-graph/node?id={node.id}")
    assert status == 200
    entry = [e for e in body["folders"]["images"] if e["name"] == "link.txt"]
    assert not entry or "text" not in entry[0]


def test_vo_sounds_folder_is_reachable(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    (site.folder(node, "vo+sounds") / "line.wav").write_bytes(b"RIFFdata")
    status, headers, data = site.get(
        f"/api/story-graph/file?id={node.id}&folder=vo%2Bsounds&name=line.wav")
    assert status == 200 and data == b"RIFFdata"
    assert headers["Content-Type"] == "audio/wav"
    status, body = site.get_json(f"/api/story-graph/node?id={node.id}")
    assert status == 200 and body["folders"]["vo+sounds"][0] == {
        "name": "line.wav", "kind": "audio", "size": 8,
        "mtime": int((site_path(site, node, "vo+sounds") / "line.wav").lstat().st_mtime)}


def test_node_listing_has_every_content_folder_and_inlines_small_text(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    (site.folder(node, "story") / "a.md").write_text("héllo", encoding="utf-8")
    (site.folder(node, "images") / "p.png").write_bytes(make_png())
    (site.folder(node, "notes") / "bin.txt").write_bytes(b"\xff\xfe\x00bad")
    status, body = site.get_json(f"/api/story-graph/node?id={node.id}")
    assert status == 200 and body["id"] == node.id
    assert set(body["folders"]) == {"story", "script", "images", "vo+sounds", "notes"}
    assert body["folders"]["story"] == [
        {"name": "a.md", "kind": "text", "size": 6, "text": "héllo",
         "mtime": int((site_path(site, node, "story") / "a.md").lstat().st_mtime)}]
    assert body["folders"]["images"][0]["kind"] == "image"
    assert "text" not in body["folders"]["notes"][0]
    assert site.get_json("/api/story-graph/node?id=n9999")[0] == 404


def test_large_text_file_is_listed_not_inlined(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    folder = site.folder(node, "story")
    (folder / "big.txt").write_bytes(b"a" * 262145)
    (folder / "edge.txt").write_bytes(b"b" * 262144)
    status, body = site.get_json(f"/api/story-graph/node?id={node.id}")
    entries = {e["name"]: e for e in body["folders"]["story"]}
    assert entries["big.txt"]["too_large"] is True and "text" not in entries["big.txt"]
    assert entries["big.txt"]["size"] == 262145
    assert len(entries["edge.txt"]["text"]) == 262144 and "too_large" not in entries["edge.txt"]


def test_upload_saves_a_valid_image_atomically(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    status, body = site.upload(f"/api/story-graph/upload?id={node.id}&name=frame%20%F0%9F%8C%99.png",
                               make_png())
    assert status == 200 and body["name"] == "frame 🌙.png"
    images = store.node_dir(site.repo, site.cfg, node) / "images"
    assert (images / "frame 🌙.png").read_bytes() == make_png()
    assert [p.name for p in images.iterdir()] == ["frame 🌙.png"]


def test_upload_of_non_image_is_refused_and_writes_nothing(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    images = site.folder(node, "images")
    status, body = site.upload(f"/api/story-graph/upload?id={node.id}&name=fake.png",
                               b"this is not a png")
    assert status == 400 and body["error"]
    status, _ = site.upload(f"/api/story-graph/upload?id={node.id}&name=fake.png", b"")
    assert status == 400
    assert list(images.iterdir()) == []


def test_upload_name_collision_gets_suffix(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    names = []
    for _ in range(3):
        status, body = site.upload(f"/api/story-graph/upload?id={node.id}&name=a.png", make_png())
        assert status == 200
        names.append(body["name"])
    assert names == ["a.png", "a-2.png", "a-3.png"]
    images = store.node_dir(site.repo, site.cfg, node) / "images"
    assert sorted(p.name for p in images.iterdir()) == sorted(names)


def test_upload_refuses_bad_names_and_oversize(site_factory, monkeypatch):
    site = site_factory()
    node = site.add("scene", "Arrival")
    images = site.folder(node, "images")
    for name in ("..%2Fx.png", "a%2Fb.png", "..", "", "x.exe"):
        status, _ = site.upload(f"/api/story-graph/upload?id={node.id}&name={name}", make_png())
        assert status in (400, 404), name
    monkeypatch.setattr(http_routes, "MAX_UPLOAD_BYTES", 10)
    status, _ = site.upload(f"/api/story-graph/upload?id={node.id}&name=big.png", make_png())
    assert status == 413
    assert list(images.iterdir()) == []


def test_corrupt_graph_returns_500_with_message(site_factory):
    site = site_factory()
    site.add("movement", "Act One")
    path = site.repo / STORE / "graph.json"
    path.write_text("{ not json", encoding="utf-8")
    status, body = site.get_json("/api/story-graph")
    assert status == 500 and "damaged" in body["error"]
    assert path.read_text(encoding="utf-8") == "{ not json"


def test_uncached_thumb_returns_202_and_queues(site_factory, monkeypatch):
    site = site_factory()
    node = site.add("scene", "Arrival")
    data = make_png()
    (site.folder(node, "images") / "p.png").write_bytes(data)
    calls, started, release = [], threading.Event(), threading.Event()

    def fake(image, cache):
        calls.append((Path(image).name, threading.current_thread().name))
        started.set()
        assert release.wait(5)
        cache = Path(cache)
        cache.mkdir(parents=True, exist_ok=True)
        target = cache / f"{hashlib.sha256(data).hexdigest()}-256.png"
        target.write_bytes(b"THUMB")
        return target

    monkeypatch.setattr(http_routes.story_graph_thumbs, "thumbnail", fake)
    url = f"/api/story-graph/thumb?id={node.id}&name=p.png"
    status, _, body = site.get(url)
    assert status == 202 and body == b""
    assert started.wait(5)
    assert site.get(url)[0] == 202  # still running: deduplicated, not queued again
    release.set()
    for _ in range(100):
        status, headers, body = site.get(url)
        if status == 200:
            break
        threading.Event().wait(0.05)
    assert status == 200 and body == b"THUMB" and headers["Content-Type"] == "image/png"
    assert len(calls) == 1 and calls[0][0] == "p.png"
    assert calls[0][1] == http_routes.THUMB_WORKER_NAME
    assert threading.current_thread().name != http_routes.THUMB_WORKER_NAME


def test_thumb_that_cannot_be_made_is_404_not_endless_202(site_factory, monkeypatch):
    site = site_factory()
    node = site.add("scene", "Arrival")
    (site.folder(node, "images") / "p.png").write_bytes(make_png())
    done = threading.Event()
    monkeypatch.setattr(http_routes.shutil, "which", lambda name: None)  # no sips: permanent

    def fake(image, cache):
        done.set()
        return None

    monkeypatch.setattr(http_routes.story_graph_thumbs, "thumbnail", fake)
    url = f"/api/story-graph/thumb?id={node.id}&name=p.png"
    assert site.get(url)[0] == 202
    assert done.wait(5)
    for _ in range(100):
        status = site.get(url)[0]
        if status != 202:
            break
        threading.Event().wait(0.05)
    assert status == 404


def test_thumb_of_non_image_is_404_and_never_queued(site_factory, monkeypatch):
    site = site_factory()
    node = site.add("scene", "Arrival")
    (site.folder(node, "images") / "p.png").write_bytes(b"not an image")

    def boom(image, cache):
        raise AssertionError("queued")

    monkeypatch.setattr(http_routes.story_graph_thumbs, "thumbnail", boom)
    assert site.get(f"/api/story-graph/thumb?id={node.id}&name=p.png")[0] == 404


def test_owner_select_image_persists(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    (site.folder(node, "images") / "p.png").write_bytes(make_png())
    status, body = site.post("/api/story-graph/apply", {
        "expected_revision": store.load(site.repo, site.cfg).revision,
        "ops": [{"op": "select_image", "id": node.id, "name": "p.png"}]})
    assert status == 200, body
    assert store.load(site.repo, site.cfg).nodes[node.id].selected == ["p.png"]
    status, body = site.get_json("/api/story-graph")
    assert status == 200
    listed = body["graph"]["nodes"]
    entry = listed[node.id] if isinstance(listed, dict) else [n for n in listed if n["id"] == node.id][0]
    assert entry["selected"] == ["p.png"]


def test_pin_summary_route(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    status, body = site.post("/api/story-graph/pin-summary",
                             {"id": node.id, "summary": "A ferry arrives at dusk."})
    assert status == 200, body
    view = summaries.summaries_view(site.repo, site.cfg)
    assert view[node.id]["text"] == "A ferry arrives at dusk." and view[node.id]["pinned"] is True
    status, body = site.get_json("/api/story-graph")
    assert body["summaries"][node.id]["pinned"] is True
    status, body = site.post("/api/story-graph/pin-summary", {"id": node.id, "summary": "  "})
    assert status == 400 and body["error"]
    status, body = site.post("/api/story-graph/pin-summary", {"id": "n9999", "summary": "x"})
    assert status == 400


def test_pull_original_adds_file(site_factory):
    site = site_factory(seed=True)
    cfg = _seed_cfg()
    seeder.seed(site.repo, cfg)
    graph = store.load(site.repo, cfg)
    harbour = [n for n in graph.nodes.values() if n.title == "Harbour"][0]
    target = site.repo / "wiki/story/sections/harbour/README.md"
    target.write_text(target.read_text() + "\nA gull lands on the rail.\n")
    status, body = site.get_json("/api/story-graph")
    assert status == 200 and body["changed"] == [
        {"node": harbour.id, "file": "story/README.md",
         "path": "wiki/story/sections/harbour/README.md"}]
    status, out = site.post("/api/story-graph/pull-original",
                            {"id": harbour.id, "file": "story/README.md"})
    assert status == 200, out
    story = store.node_dir(site.repo, cfg, harbour) / "story"
    pulled = [p for p in story.iterdir() if p.name.startswith("README.updated-")]
    assert len(pulled) == 1 and "gull" in pulled[0].read_text()
    status, out = site.post("/api/story-graph/pull-original",
                            {"id": harbour.id, "file": "story/nope.md"})
    assert status == 400 and out["error"]


def _seed_cfg():
    return Config(data={"story_graph": {"store": STORE, "seed": {
        "movements": "wiki/story/outline.md#Causal chronology — what happens in the world",
        "scenes": ["wiki/story/opening-scene.md", "wiki/story/sections/*/README.md"],
        "beats": ["wiki/story/opening-scene.md#Beats",
                  "wiki/story/sections/crossing/README.md#Beats"],
        "shots": ["wiki/story/prompts/*"]}}})


def test_unknown_story_graph_paths_fall_through(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    assert site.get("/api/story-graph/nope")[0] == 404
    assert site.get(f"/api/story-graph/file?id={node.id}&folder=images")[0] == 400
    assert site.get("/api/story-graph/apply")[0] == 405


def test_upload_with_missing_or_bad_content_length_is_refused(site_factory):
    import socket
    site = site_factory()
    node = site.add("scene", "Arrival")
    images = site.folder(node, "images")
    for length in (None, "abc", "-5", "0"):
        lines = [f"POST /api/story-graph/upload?id={node.id}&name=a.png HTTP/1.1",
                 f"Host: {site.host}:{site.port}", f"Origin: {site.origin}",
                 f"X-Vizzer-CSRF: {TOKEN}", "Content-Type: application/octet-stream",
                 "Connection: close"]
        if length is not None:
            lines.append(f"Content-Length: {length}")
        with socket.create_connection((site.host, site.port), timeout=5) as sock:
            sock.sendall(("\r\n".join(lines) + "\r\n\r\n").encode() + make_png())
            sock.shutdown(socket.SHUT_WR)
            reply = b""
            while True:
                chunk = sock.recv(4096)
                if not chunk:
                    break
                reply += chunk
        assert reply.split(b" ", 2)[1] == b"400", (length, reply[:60])
    assert list(images.iterdir()) == []


def test_symlink_loop_is_listed_as_other_and_refused(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    images = site.folder(node, "images")
    (images / "l1").symlink_to("l2")
    (images / "l2").symlink_to("l1")
    status, body = site.get_json(f"/api/story-graph/node?id={node.id}")
    assert status == 200
    assert {"name": "l1", "kind": "other", "size": 0,
            "mtime": int((images / "l1").lstat().st_mtime)} in body["folders"]["images"]
    for route in ("file", "thumb"):
        url = f"/api/story-graph/{route}?id={node.id}&name=l1"
        if route == "file":
            url += "&folder=images"
        assert site.get(url)[0] in (403, 404)


def test_runtime_error_in_a_handler_is_a_500_json(site_factory, monkeypatch):
    site = site_factory()
    monkeypatch.setattr(http_routes, "_get_graph", lambda c, p: (_ for _ in ()).throw(RuntimeError("loop")))
    monkeypatch.setitem(http_routes._GET_ROUTES, "/api/story-graph", http_routes._get_graph)
    status, body = site.get_json("/api/story-graph")
    assert status == 500 and "loop" in body["error"]


def test_thumb_refuses_a_symlinked_cache(site_factory, monkeypatch):
    site = site_factory()
    node = site.add("scene", "Arrival")
    (site.folder(node, "images") / "p.png").write_bytes(make_png())
    elsewhere = site.repo / "elsewhere"
    elsewhere.mkdir()
    (site.repo / STORE / ".thumbs").symlink_to(elsewhere)
    monkeypatch.setattr(http_routes.story_graph_thumbs, "thumbnail",
                        lambda i, c: (_ for _ in ()).throw(AssertionError("queued")))
    assert site.get(f"/api/story-graph/thumb?id={node.id}&name=p.png")[0] == 403


def test_transient_thumb_failure_retries_three_times_with_cooldown(site_factory, monkeypatch):
    site = site_factory()
    node = site.add("scene", "Arrival")
    (site.folder(node, "images") / "p.png").write_bytes(make_png())
    monkeypatch.setattr(http_routes.shutil, "which", lambda name: "/usr/bin/sips")
    monkeypatch.setattr(http_routes, "THUMB_COOLDOWN_SECONDS", 30.0)
    calls = []
    monkeypatch.setattr(http_routes.story_graph_thumbs, "thumbnail",
                        lambda i, c: calls.append(1))  # None: timeout-like
    url = f"/api/story-graph/thumb?id={node.id}&name=p.png"
    assert site.get(url)[0] == 202
    for _ in range(100):
        if calls:
            break
        threading.Event().wait(0.05)
    threading.Event().wait(0.2)
    assert site.get(url)[0] == 202 and len(calls) == 1  # cooling down: not retried
    monkeypatch.setattr(http_routes, "THUMB_COOLDOWN_SECONDS", 0.0)
    worker = http_routes._WORKER
    for key in list(worker._retry):
        worker._retry[key] = (worker._retry[key][0], 0.0)
    for _ in range(40):
        status = site.get(url)[0]
        for key in list(worker._retry):
            worker._retry[key] = (worker._retry[key][0], 0.0)
        if status == 404:
            break
        threading.Event().wait(0.05)
    assert status == 404 and len(calls) == 3


def test_node_text_budget_is_two_megabytes_per_response(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    folder = site.folder(node, "story")
    for index in range(10):
        (folder / f"f{index}.txt").write_bytes(b"x" * 250000)
    status, body = site.get_json(f"/api/story-graph/node?id={node.id}")
    entries = body["folders"]["story"]
    inlined = [e for e in entries if "text" in e]
    assert sum(len(e["text"]) for e in inlined) <= 2 * 1024 * 1024
    assert len(inlined) == 8
    assert all(e["too_large"] is True for e in entries if "text" not in e)


def test_error_bodies_show_relative_paths(site_factory):
    site = site_factory()
    site.add("movement", "Act One")
    (site.repo / STORE / "graph.json").write_text("{ not json", encoding="utf-8")
    status, body = site.get_json("/api/story-graph")
    assert status == 500 and str(site.repo.resolve()) not in body["error"]
    assert str(site.repo) not in body["error"] and STORE in body["error"]
    status, body = site.post("/api/story-graph/apply", {"expected_revision": 0, "ops": []})
    assert str(site.repo.resolve()) not in body["error"] and str(site.repo) not in body["error"]


def test_upload_type_must_match_extension(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    images = site.folder(node, "images")
    status, body = site.upload(f"/api/story-graph/upload?id={node.id}&name=a.jpg", make_png())
    assert status == 400 and list(images.iterdir()) == []


def test_upload_survives_node_folder_moved_mid_upload(site_factory, monkeypatch):
    site = site_factory()
    node = site.add("scene", "Arrival")
    images = site.folder(node, "images")

    def gone(src, dst):
        raise FileNotFoundError(dst)

    monkeypatch.setattr(http_routes.os, "link", gone)
    status, body = site.upload(f"/api/story-graph/upload?id={node.id}&name=a.png", make_png())
    assert status == 409 and list(images.iterdir()) == []


def test_file_route_never_serves_temp_names(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    (site.folder(node, "images") / ".tmp-abc").write_bytes(b"partial")
    status, _, data = site.get(f"/api/story-graph/file?id={node.id}&folder=images&name=.tmp-abc")
    assert status == 404 and b"partial" not in data


def test_missing_body_reader_answers_500_json():
    from vizzer.serve_extensions import ServeRequestContext
    sent = []
    ctx = ServeRequestContext(
        root=Path("."), cfg=None, graph=None, csrf_token="t", current_engine=lambda: True,
        same_origin=lambda: True, read_json=lambda *a: {}, mutation_guard=lambda: None,
        send_json=lambda status, body: sent.append((status, body)),
        send_bytes=lambda *a: None)
    assert ctx.read_body(10) is None
    assert sent == [(500, {"error": "no body reader"})]


def test_pull_original_of_unchanged_unit_reports_unchanged(site_factory):
    site = site_factory(seed=True)
    cfg = _seed_cfg()
    seeder.seed(site.repo, cfg)
    harbour = [n for n in store.load(site.repo, cfg).nodes.values() if n.title == "Harbour"][0]
    story = store.node_dir(site.repo, cfg, harbour) / "story"
    before = sorted(p.name for p in story.iterdir())
    status, out = site.post("/api/story-graph/pull-original",
                            {"id": harbour.id, "file": "story/README.md"})
    assert status == 200, out
    assert out == {"file": None, "unchanged": True}
    assert sorted(p.name for p in story.iterdir()) == before


def test_node_listing_includes_mtime_and_can_skip_text(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    path = site.folder(node, "story") / "a.md"
    path.write_text("hello", encoding="utf-8")
    os.utime(path, (1700000000, 1700000123))
    (site.folder(node, "images") / "p.png").write_bytes(make_png())
    status, body = site.get_json(f"/api/story-graph/node?id={node.id}")
    assert body["folders"]["story"][0]["mtime"] == 1700000123 and body["folders"]["story"][0]["text"] == "hello"
    assert isinstance(body["folders"]["images"][0]["mtime"], int)
    status, body = site.get_json(f"/api/story-graph/node?id={node.id}&text=0")
    assert status == 200
    entry = body["folders"]["story"][0]
    assert entry["name"] == "a.md" and entry["size"] == 5 and "text" not in entry
    assert entry["mtime"] == 1700000123 and "too_large" not in entry
    for bad in ("1", "", "yes", "00"):
        assert site.get_json(f"/api/story-graph/node?id={node.id}&text={bad}")[0] == 400


# --------------------------------------------------------------------------- read cache

def _count_parses(monkeypatch):
    calls = []
    real = store._parse

    def counting(raw, label):
        calls.append(label)
        return real(raw, label)

    monkeypatch.setattr(store, "_parse", counting)
    return calls


def test_repeated_gets_parse_the_graph_once(site_factory, monkeypatch):
    site = site_factory()
    site.add("movement", "Act One")
    calls = _count_parses(monkeypatch)
    first = site.get_json("/api/story-graph")
    second = site.get_json("/api/story-graph")
    assert first[0] == second[0] == 200 and first[1] == second[1]
    assert len(calls) == 1


def test_node_route_needs_no_graph_load_once_cached(site_factory, monkeypatch):
    site = site_factory()
    node = site.add("scene", "Arrival")
    assert site.get_json("/api/story-graph")[0] == 200
    calls = _count_parses(monkeypatch)
    monkeypatch.setattr(store, "load", lambda *a, **k: (_ for _ in ()).throw(AssertionError("load")))
    status, body = site.get_json(f"/api/story-graph/node?id={node.id}&text=0")
    assert status == 200 and body["id"] == node.id
    assert site.get_json("/api/story-graph/node?id=n9999&text=0")[0] == 404
    assert calls == []


def test_outside_apply_is_seen_by_the_next_get_and_node(site_factory):
    site = site_factory()
    node = site.add("scene", "Arrival")
    before = site.get_json("/api/story-graph")[1]["graph"]
    site.get_json(f"/api/story-graph/node?id={node.id}&text=0")
    other = site.add("scene", "Departure")  # another process (the CLI) writes graph.json
    after = site.get_json("/api/story-graph")[1]["graph"]
    assert after["revision"] == before["revision"] + 1
    assert other.id in json.dumps(after)
    assert site.get_json(f"/api/story-graph/node?id={other.id}&text=0")[0] == 200
    store.undo(site.repo, site.cfg, actor="agent")
    assert site.get_json("/api/story-graph")[1]["graph"]["revision"] == after["revision"] + 1
    assert site.get_json(f"/api/story-graph/node?id={other.id}&text=0")[0] == 404


def test_http_apply_is_seen_by_the_next_get(site_factory):
    site = site_factory()
    node = site.add("movement", "Act One")
    revision = site.get_json("/api/story-graph")[1]["graph"]["revision"]
    status, _ = site.post("/api/story-graph/apply", {
        "expected_revision": revision,
        "ops": [{"op": "rename_node", "id": node.id, "title": "Renamed"}]})
    assert status == 200
    graph = site.get_json("/api/story-graph")[1]["graph"]
    assert graph["revision"] == revision + 1 and "Renamed" in json.dumps(graph)


def test_cached_get_equals_fresh_load(site_factory):
    site = site_factory()
    site.add("movement", "Act One")
    site.get_json("/api/story-graph")
    cached = site.get_json("/api/story-graph")[1]["graph"]
    assert cached == json.loads(json.dumps(http_routes.to_dict(store.load(site.repo, site.cfg))))


def test_concurrent_gets_share_one_load(site_factory, monkeypatch):
    site = site_factory()
    node = site.add("scene", "Arrival")
    calls = _count_parses(monkeypatch)
    results = []

    def get():
        results.append(site.get_json(f"/api/story-graph/node?id={node.id}&text=0")[0])

    threads = [threading.Thread(target=get) for _ in range(12)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert results == [200] * 12 and len(calls) == 1


def test_changed_originals_is_cached_by_source_stats(site_factory, monkeypatch):
    site = site_factory(seed=True)
    cfg = _seed_cfg()
    seeder.seed(site.repo, cfg)
    plans = []
    real = seeder._plan_units
    monkeypatch.setattr(seeder, "_plan_units", lambda *a, **k: (plans.append(1), real(*a, **k))[1])
    first = site.get_json("/api/story-graph")[1]["changed"]
    second = site.get_json("/api/story-graph")[1]["changed"]
    assert first == second == [] and len(plans) == 1
    opening = site.repo / "wiki/story/opening-scene.md"
    opening.write_text(opening.read_text(encoding="utf-8") + "\nAn edit.\n", encoding="utf-8")
    changed = site.get_json("/api/story-graph")[1]["changed"]
    assert len(plans) == 2 and changed and changed != first


def test_thumb_accepts_a_digits_only_cache_buster_and_nothing_else(site_factory, monkeypatch):
    site = site_factory()
    node = site.add("scene", "Arrival")
    data = make_png()
    (site.folder(node, "images") / "p.png").write_bytes(data)
    cache = site.repo / STORE / ".thumbs"
    cache.mkdir(parents=True, exist_ok=True)
    (cache / f"{hashlib.sha256(data).hexdigest()}-256.png").write_bytes(b"THUMB")
    base = f"/api/story-graph/thumb?id={node.id}&name=p.png"
    status, _, body = site.get(base + "&v=1764201600")
    assert status == 200 and body == b"THUMB"
    assert site.get(base)[0] == 200
    for bad in ("&v=", "&v=abc", "&v=12x", "&v=-1", "&v=" + "9" * 30, "&v=1&v=2", "&w=1"):
        assert site.get(base + bad)[0] == 400, bad


def _flip_keep_mtime(path, old, new):
    info = os.stat(path)
    data = path.read_bytes()
    assert len(old) == len(new) and old in data
    with open(path, "r+b") as handle:
        handle.write(data.replace(old, new, 1))
    os.utime(path, ns=(info.st_atime_ns, info.st_mtime_ns))


def test_same_size_in_place_graph_edit_with_restored_mtime_is_seen(site_factory):
    site = site_factory()
    site.add("movement", "Aaaa")
    first = site.get_json("/api/story-graph")[1]["graph"]
    assert "Aaaa" in json.dumps(first)
    _flip_keep_mtime(store.store_dir(site.repo, site.cfg) / "graph.json", b"Aaaa", b"Bbbb")
    assert "Bbbb" in json.dumps(site.get_json("/api/story-graph")[1]["graph"])


def test_same_size_origin_edit_with_restored_mtime_changes_the_report(site_factory):
    site = site_factory(seed=True)
    seeder.seed(site.repo, _seed_cfg())
    assert site.get_json("/api/story-graph")[1]["changed"] == []
    target = site.repo / "wiki/story/sections/harbour/README.md"
    text = target.read_text(encoding="utf-8")
    word = [w for w in text.split() if w.isalpha() and len(w) > 3][-1]
    swapped = word[:-1] + ("x" if word[-1] != "x" else "y")
    _flip_keep_mtime(target, word.encode(), swapped.encode())
    assert site.get_json("/api/story-graph")[1]["changed"]

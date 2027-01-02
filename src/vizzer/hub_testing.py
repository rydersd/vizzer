"""One read-only worker for the hub's testing counts and pages."""
from __future__ import annotations

import base64
from datetime import date
import hashlib
import json
from pathlib import Path
import re
import stat
import time
from urllib.parse import quote

from .config import Config
from .hub import _inside, _read_file
from .model import Graph
from .render import _with_view_titles, scale_page
from .render.testing import READY_PATH, collect, render
from .render.velocity import _merges_path
from .review_service import review_paths
from .test_results import RECORD
from .velocity import read_merge_ledger

INTERVAL = 10.0
ERROR = "The records of your tests cannot be read."
OID = re.compile(r"(?:[0-9a-f]{40}|[0-9a-f]{64})\Z")


def _error():
    return {"ready": 0, "minutes": None, "held": 0, "error": ERROR}


def _identity(path):
    try:
        info = path.stat()
    except (FileNotFoundError, NotADirectoryError):
        return None
    return info.st_mtime_ns, info.st_size, info.st_ino, info.st_ctime_ns, info.st_mode


def _count(props):
    review = props["nextReview"]
    if props["resultStatus"] == "unknown" or review["message"] == "Review records cannot be read.":
        return _error()
    lists = review["lists"]
    ready = sum(len(group["rows"]) + group["waiting"] for group in lists)
    held = sum(sum(group["held"].values()) for group in lists)
    timed = all(not group["rows"] or group["allMinutes"] is not None for group in lists)
    minutes = sum(group["allMinutes"] or 0 for group in lists) if ready and timed else None
    return {"ready": ready, "minutes": minutes, "held": held, "error": ""}


def _page_policy(body):
    """Allow just the executable scripts and stylesheet of this rendered page."""
    hashes = {b"script": [], b"style": []}
    for element in re.finditer(rb"<(script|style)([^>]*)>(.*?)</\1>", body, re.S):
        if not element[2]:  # the JSON props script is data
            digest = base64.b64encode(hashlib.sha256(element[3]).digest()).decode("ascii")
            hashes[element[1]].append("'sha256-" + digest + "'")
    return ("default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; "
            "script-src " + " ".join(hashes[b"script"]) + "; style-src " + " ".join(hashes[b"style"]))


def _text(path):
    try:
        return _read_file(path, 1 << 20).decode("utf-8").strip()
    except FileNotFoundError:
        return ""


def _git_dirs(root):
    git = root / ".git"
    if git.is_file():
        link = _text(git)
        if not link.startswith("gitdir: "):
            raise ValueError("invalid gitdir")
        git = (root / link[8:]).resolve()
    common = _text(git / "commondir") if git.is_dir() else ""
    return git, (git / common).resolve() if common else git


def _plan_sources(root, path):
    """The files whose bytes a plan's rows are pinned to; a broken plan is reported by the count itself."""
    try:
        rows = json.loads(_read_file(path, 1 << 24))["rows"]
        named = {row["source"].get("path") for row in rows}
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return []
    return sorted(source for name in named if (source := _inside(root, name)) is not None)


class Reader:
    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._files = {}
        self._counts = {}
        self._values = {}  # (count, page) published together by the worker
        self._due = {}

    def value(self, root):
        value = self._values.get(root)
        return value[0] if value is not None else None

    def page(self, root, project_id):
        value = self._values.get(root)
        address = "/testing/" + quote(project_id, safe="")
        return value[1] if value is not None and value[0].get("page") == address else None

    def _cached(self, key, identity, read):
        cached = self._files.get(key)
        if cached is None or cached[0] != identity:
            try:
                cached = self._files[key] = (identity, read(), False)
            except Exception:
                cached = self._files[key] = (identity, None, True)
        if cached[2]:
            raise ValueError("testing input cannot be read")
        return cached[1]

    def _git(self, root, ref):
        git, common = _git_dirs(root)
        if not git.is_dir():
            return None
        packed_path = common / "packed-refs"

        def packed_refs():
            try:
                lines = _read_file(packed_path, 1 << 24).decode("utf-8").splitlines()
            except FileNotFoundError:
                return {}
            return {name: oid for line in lines if not line.startswith(("#", "^"))
                    for oid, _, name in [line.partition(" ")] if OID.fullmatch(oid)}

        packed = self._cached((root, "packed"), (packed_path, _identity(packed_path)), packed_refs)

        def resolve(name, depth=0):
            if depth > 8 or Path(name).is_absolute() or ".." in Path(name).parts:
                return None
            if OID.fullmatch(name):
                return name
            folders = (git, common) if name == "HEAD" else (common, git)
            for folder in folders:
                value = _text(folder / name)
                if value.startswith("ref: "):
                    return resolve(value[5:], depth + 1)
                if OID.fullmatch(value):
                    return value
            return packed.get(name)

        merged = None
        if ref:
            for name in (ref, "refs/" + ref, "refs/tags/" + ref, "refs/heads/" + ref,
                         "refs/remotes/" + ref, "refs/remotes/" + ref + "/HEAD"):
                merged = resolve(name)
                if merged:
                    break
        return resolve("HEAD"), merged, _identity(git / "index"), _identity(common / "shallow")

    def _read(self, project):
        root = project.root
        config_path = root / "vizzer/vizzer.toml"
        config_id = _identity(config_path)
        cfg = self._cached((root, "config"), config_id, lambda: Config.load(root))
        page = _inside(root, str(cfg.get("render.output_dir", "vizzer/views")) + "/testing.html")
        if not cfg.get("reviews.enabled", False) or page is None:
            self._counts.pop(root, None)
            return None
        from_hub = not page.is_file()
        if from_hub and project.engine != "own":
            self._counts.pop(root, None)
            return None
        graph_path = root / "vizzer/vizzer-graph.json"
        graph_id = _identity(graph_path)
        graph = None

        def read_graph():
            return Graph.from_dict(json.loads(_read_file(graph_path, 1 << 26)))

        paths = review_paths(cfg, root)
        directories = (_identity(paths.plans), _identity(paths.runs))
        if any(identity is not None and not stat.S_ISDIR(identity[-1]) for identity in directories):
            self._counts.pop(root, None)
            return _error(), None
        merges_path = _merges_path(cfg, root)
        merges_id = (merges_path, _identity(merges_path))
        if merges_id[1] is not None and not stat.S_ISREG(merges_id[1][-1]):
            self._counts.pop(root, None)
            return _error(), None
        ref = self._cached((root, "merge-ref"), merges_id, lambda: read_merge_ledger(merges_path)[1])
        plans = sorted(paths.plans.glob("*.json"))
        records = [root / RECORD, root / READY_PATH, *plans, *sorted(paths.runs.glob("*/*.json"))]
        adapters = _inside(root, cfg.get("reviews.adapters_path"))
        if adapters is not None:
            records.append(adapters)
        record_ids = tuple((path, _identity(path)) for path in records)
        # The page's readers assume review records are files, which could otherwise block this worker.
        if any(identity is not None and not stat.S_ISREG(identity[-1]) for _, identity in record_ids):
            self._counts.pop(root, None)
            return _error(), None

        def source_paths():
            nonlocal graph
            graph = read_graph()
            return [path for item in graph.items
                    if (path := _inside(root, item.source.get("path"))) is not None]

        sources = list(self._cached((root, "sources"), graph_id, source_paths))
        for path in plans:
            sources += self._cached((root, "plan", path), _identity(path), lambda: _plan_sources(root, path))
        today = date.today()
        identity = (project.id, from_hub, config_id, graph_id, merges_id, self._git(root, ref), today,
                    directories, record_ids,
                    tuple((path, _identity(path)) for path in sources))
        previous = self._counts.get(root)
        if previous is None or previous[0] != identity:
            try:
                graph = graph if graph is not None else read_graph()
                props, _ = collect(graph, cfg, root, refresh=False, today=today, from_hub=from_hub)
                count = _count(props)
                body = None
                if from_hub and not count["error"]:
                    output = _with_view_titles(render(graph, cfg, root, props=props), cfg)
                    html = scale_page(output["testing.html"]).encode("utf-8")
                    body = html, _page_policy(html)
                    count["page"] = "/testing/" + quote(project.id, safe="")
                value = count, body
            except Exception:
                value = _error(), None
            self._counts[root] = (identity, value)
        return self._counts[root][1]

    def scan(self, projects, stop):
        roots = {project.root for project in projects}
        self._values = {root: value for root, value in self._values.items() if root in roots}
        self._counts = {root: count for root, count in self._counts.items() if root in roots}
        self._files = {key: entry for key, entry in self._files.items() if key[0] in roots}
        self._due = {root: due for root, due in self._due.items() if root in roots}
        for project in projects:
            if stop.is_set():
                return
            root = project.root
            started = self._clock()
            if started < self._due.get(root, started):
                continue
            try:
                value = self._read(project)
            except Exception:
                self._counts.pop(root, None)
                value = _error(), None
            finished = self._clock()
            self._due[root] = max(started + INTERVAL, finished + 10 * (finished - started))
            self._values[root] = value

    def run(self, stop, projects):
        while not stop.is_set():
            started = self._clock()
            try:
                self.scan(projects(), stop)
            except Exception:
                pass
            stop.wait(max(0, INTERVAL - (self._clock() - started)))

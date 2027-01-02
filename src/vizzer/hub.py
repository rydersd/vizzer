"""Local HTTP hub for registered Vizzer projects."""
from __future__ import annotations

import json
from heapq import merge
import os
import re
import secrets
import shlex
import signal
import stat
import sys
import threading
import time
import webbrowser
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

from . import (__version__, hub_address, hub_computers, hub_facts, hub_questions,
               hub_registry, hub_share, local_themes, planning)
from .config import Config
from .hub_page import _nonce, render_page


def _timestamp(path: Path) -> str | None:
    try:
        return datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat().replace("+00:00", "Z")
    except OSError:
        return None


def _read_file(path: Path, limit: int) -> bytes:
    """Read a regular file of bounded size; a pipe or device must never block."""
    descriptor = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
    with os.fdopen(descriptor, "rb") as stream:
        facts = os.fstat(descriptor)
        if not stat.S_ISREG(facts.st_mode) or facts.st_size > limit:
            raise OSError("not a readable file")
        return stream.read(limit)


def _engine_version(root: Path) -> str | None:
    engine = root / "vizzer" / "engine"
    package = engine / "vizzer" / "__init__.py"
    try:
        engine_files = {path.name for path in engine.iterdir()}
    except OSError:
        engine_files = set()
    if not package.is_file() and engine_files == {"__main__.py"}:
        package = root / "src" / "vizzer" / "__init__.py"
    try:
        text = _read_file(package, 1 << 20).decode("utf-8", "replace")
    except OSError:
        return None
    # Some engines record only their series and count commits for the rest.
    for name in ("__version__", "VERSION_SERIES"):
        match = re.search(rf"^{name}\s*=\s*['\"]([^'\"]+)['\"]", text, re.MULTILINE)
        if match:
            return match.group(1)
    return None


def _parsed(path: Path, limit: int, parse):
    """A file's parsed content, or None when it is absent, unreadable or malformed."""
    try:
        return parse(_read_file(path, limit))
    except (OSError, ValueError, TypeError, AttributeError, KeyError, RecursionError,
            OverflowError):  # a date too far out to convert to UTC
        return None


def _identity(path: Path | None) -> tuple | None:
    if path is None:
        return None
    try:
        found = path.stat()
    except OSError:
        return None
    return found.st_mtime_ns, found.st_size, found.st_ino


def _inside(root: Path, configured: object) -> Path | None:
    """A file the project's settings name, only if it stays in the project."""
    if not isinstance(configured, str) or not configured:
        return None
    try:
        path = (root / configured).resolve()
        return path if path.is_relative_to(root.resolve()) else None
    except (OSError, ValueError):
        return None


def command(*words: str) -> str:
    """A command that runs this same Vizzer when pasted; it may not be on PATH."""
    started = Path(getattr(sys.modules.get("__main__"), "__file__", None) or "")
    package = Path(__file__).resolve().parent
    environment = []
    if os.environ.get("VIZZER_HOME"):  # the command must act on the same project list
        environment.append("VIZZER_HOME=" + str(local_themes.home().resolve()))
    if (started.name == "__main__.py" and not (started.parent / "__init__.py").exists()
            and started.parent.exists()):
        run = [sys.executable, str(started.parent)]  # an engine folder or a .pyz
    else:
        run = [sys.executable, "-m", "vizzer"]
        if package.parent.name not in ("site-packages", "dist-packages"):
            environment.append("PYTHONPATH=" + str(package.parent))
    if environment:
        run = ["env", *environment, *run]
    return " ".join(shlex.quote(word) for word in [*run, *words])


class Hub:
    def __init__(self, supervisor, watcher, projects=hub_registry.load):
        from .hub_testing import Reader

        self.supervisor = supervisor
        self.watcher = watcher
        self._projects = projects
        self._lock = threading.Lock()
        self._facts = {}
        self._known = {}
        self._changes = 0  # changes this hub made to the project list
        self._files = {}  # (root, kind) -> (identity, value); large files are read once
        self._reading = set()  # ids whose facts are being read now
        self._themes = (None, {})  # (signature, served name -> content)
        self._question_reader = hub_questions.QuestionReader()
        self.testing = Reader()
        self._fact_versions = {}
        self._computer_lock = threading.Lock()  # registry operations, never taken by payload()
        self._computer_settings = {"gather": [], "remoteProjects": {}}
        self._computer_records = {}
        self._computer_lists = ([], {}, [], "This computer", "")
        self._add_command = command("hub", "add") + " <folder>"
        self._watch_command = command("hub", "watch") + " '<project name>' on"

    def refresh_computer_settings(self):
        with self._computer_lock:
            settings = hub_registry.computer_settings()
            if settings != self._computer_settings:
                self._computer_settings = settings
                self._shape_computers()
            return self._computer_settings

    def _shape_computers(self, local_name=None, save_error=None):
        preferences = self._computer_settings["remoteProjects"]
        records = {c["id"]: self._computer_records.get(c["id"], {
            "name": c["name"], "projects": [], "asOf": None,
            "checkedAt": None, "reason": "waiting for an answer"})
            for c in self._computer_settings["gather"]}
        rows = hub_computers.remote_rows(records)
        for row in rows:
            row["hidden"] = preferences.get(row["id"], {}).get("hidden", False)
        places = {row["id"]: preferences.get(row["id"], {}).get("place") for row in rows}
        placed, families = self._order_parts(rows, places)
        statuses = [{"id": node_id, "name": record["name"], "asOf": record["asOf"],
                     "checkedAt": record["checkedAt"], "reason": record["reason"]}
                    for node_id, record in records.items()]
        self._computer_lists = (placed, families, statuses, local_name or self._computer_lists[3],
                                self._computer_lists[4] if save_error is None else save_error)

    @staticmethod
    def _rank(row):
        return 0 if row["openQuestions"] else 1 if row["data"] == "fresh" else 2

    @classmethod
    def _row_key(cls, row):
        return cls._rank(row), row["name"].lower(), row["id"]

    @classmethod
    def _order_parts(cls, rows, places):
        placed, families = [], {}
        for row in rows:
            place = places[row["id"]]
            if place is not None:
                placed.append((place, row))
            else:
                families.setdefault(row["family"], []).append(row)
        placed.sort(key=lambda pair: (pair[0], cls._row_key(pair[1])))
        for family in families.values():
            family.sort(key=cls._row_key)
        return placed, families

    def set_computer_lists(self, records, local_name=None, *, save_error=""):
        with self._computer_lock:
            self._computer_records = records
            self._shape_computers(local_name, save_error)

    def computer_status(self):
        _, _, statuses, _, save_error = self._computer_lists
        return {"computers": statuses, "saveError": save_error}

    def remote_project(self, project_id):
        placed, families, _, _, _ = self._computer_lists
        gathered = (any(row["id"] == project_id for _, row in placed) or
                    any(row["id"] == project_id for rows in families.values() for row in rows))
        return gathered and self.project(project_id) is None

    def _cached(self, key, identity, read):
        cached = self._files.get(key)
        if cached is None or cached[0] != identity:
            cached = self._files[key] = (identity, read())
        return cached[1]

    def _figures(self, root: Path) -> dict:
        config_path = root / "vizzer" / "vizzer.toml"
        # Taken once, before reading: a save later checks that these are still the files.
        config_identity = _identity(config_path)
        config = self._cached((root, "config"), config_identity,
                              lambda: _parsed(config_path, 1 << 20, hub_facts.settings))
        graph_path = root / "vizzer" / "vizzer-graph.json"
        identity = _identity(graph_path)

        def read_graph():
            graph = _parsed(graph_path, 1 << 26, json.loads)
            if not isinstance(graph, dict):
                return None
            return hub_facts.graph_figures(graph, config)

        figures = self._cached((root, "graph"), (identity, config_identity), read_graph)

        cfg = Config(config or {})
        try:
            overlay_path = planning._overlay_path(cfg, root)
            overlay_identity = (str(overlay_path), _identity(overlay_path))
        except planning.PlanningError as exc:
            overlay_identity = ("invalid", str(exc))
        overlay, warnings = self._cached(
            (root, "overlay"), (overlay_identity, config_identity),
            lambda: planning.read_overlay(cfg, root, strict=False))
        steps = self._cached(
            (root, "steps"), (identity, config_identity, overlay_identity),
            lambda: hub_facts.step_lists((figures or {}).get("_suggested", []), overlay,
                                         " ".join(warnings)))
        history = _inside(root, hub_facts.section(config, "progress").get("history_path"))
        ledger = self._cached((root, "ledger"), _identity(history), lambda: history and _parsed(
            history, 1 << 25, lambda data: hub_facts.shipped_dates(json.loads(data))))

        output = hub_facts.section(config, "render").get("output_dir", "vizzer/views")
        page = _inside(root, output + "/constellation.html") if isinstance(output, str) else None
        page_facts = self._cached((root, "page"), _identity(page), lambda: page and _parsed(
            page, 1 << 27, lambda data: (hub_facts.story_route(data), hub_facts.page_views(data))))
        route, views = page_facts or (None, set())

        return {**dict.fromkeys(hub_facts.FIGURES), **(figures or {}),
                "hasGraph": identity is not None, "readable": figures is not None,
                "lastRefreshed": _timestamp(graph_path) if identity else None,
                "ledger": ledger, "route": route, "views": views,
                "failingChecks": hub_facts.failing_checks(root, config),
                # Settings that cannot be read say nothing about where the order is kept.
                "_config": None if config is None and config_identity else cfg,
                "_configIdentity": config_identity,
                "_graphIdentity": identity, "nextSteps": steps}

    def scan_themes(self) -> None:
        """Keep private themes and the fonts they name in memory, current with disk."""
        try:
            signature = local_themes.signature()
            if signature != self._themes[0]:
                self._themes = (signature, local_themes.served_files())
        except (OSError, ValueError):
            return  # the earlier themes stay; an edit in progress is read next time

    def theme_file(self, name: str) -> bytes | None:
        return self._themes[1].get(name)

    def _read_projects(self) -> list:
        """Read the list without holding up the page. One read before a change that this
        hub has made since is read again, so it never replaces the newer one."""
        while True:
            with self._lock:
                before = self._changes
            projects = self._projects()
            with self._lock:
                if before == self._changes:
                    self._known = {project.id: project for project in projects}
                    return projects

    def scan_facts(self) -> None:
        """Refresh file-derived facts. HTTP rendering only uses this cache.

        Each project is read in its own thread and shown as soon as it is read,
        so a slow disk or a huge graph delays only its own row.
        """
        try:
            projects = self._read_projects()
        except Exception:
            return
        known = {project.id for project in projects}
        with self._lock:
            self._facts = {i: fact for i, fact in self._facts.items() if i in known}
            idle = [project for project in projects if project.id not in self._reading]
            self._reading.update(project.id for project in idle)
        readers = [threading.Thread(target=self._read_facts, args=(project,), daemon=True)
                   for project in idle]
        for reader in readers:
            reader.start()
        deadline = time.monotonic() + 5.0
        for reader in readers:
            reader.join(max(0.0, deadline - time.monotonic()))

    def _read_facts(self, project) -> None:
        fact = {"engineVersion": None}
        with self._lock:
            version = self._fact_versions.get(project.id, 0)
        try:
            fact["missing"] = not project.root.is_dir()
            if not fact["missing"]:
                fact.update(self._figures(project.root))
                question_scan = self._question_reader.read(project)
                fact["questions"] = question_scan.questions
                fact["questionError"] = question_scan.error
                # Source ledgers, not the graph projection, own this count.
                fact["openQuestions"] = (len(question_scan.questions)
                                         if question_scan.readable else None)
                shared = getattr(project, "engine", "own") == "shared"
                fact["engineVersion"] = (f"shared {__version__}" if shared
                                         else _engine_version(project.root))
        finally:
            with self._lock:
                self._reading.discard(project.id)
                if project.id in self._known and self._fact_versions.get(project.id, 0) == version:
                    self._facts[project.id] = fact

    def project(self, project_id: str):
        """The registry decides what may be opened, not what the page last showed."""
        return next((p for p in self._projects() if p.id == project_id), None)

    def testing_page(self, project_id):
        with self._lock:
            project = self._known.get(project_id)
        if project is not None and project.engine == "own":
            return self.testing.page(project.root, project_id)
        return None

    def set_hidden(self, project_id: str, hidden: bool) -> None:
        if self.remote_project(project_id):
            with self._computer_lock:
                if not self.remote_project(project_id):
                    raise hub_registry.HubError("unknown gathered project")
                hub_registry.set_remote_hidden(project_id, hidden)
                self._computer_settings = hub_registry.computer_settings()
                self._shape_computers()
            return
        hub_registry.set_hidden(project_id, hidden)
        with self._lock:
            self._changes += 1
        self._read_projects()

    def move_project(self, project_id, after) -> list[str]:
        with self._computer_lock:
            rows = self.payload()["projects"]
            shown = [row["id"] for row in rows]
            remote_ids = [row["id"] for row in rows if row.get("remote")]
            try:
                order = hub_registry.move_project(project_id, after, shown, remote_ids)
            except hub_registry.HubError as exc:
                raise OSError(str(exc)) from exc
            self._computer_settings = hub_registry.computer_settings()
            self._shape_computers()
            with self._lock:
                self._changes += 1
            self._read_projects()
        return order

    def set_next_steps(self, project, revision, order):
        from .cli import _mutation_guard
        with _mutation_guard(project.root):
            with self._lock:
                fact = self._facts.get(project.id, {})
                cfg = fact.get("_config")
                known = fact.get("_storyIds", set())
                suggested = fact.get("_suggested", [])
            if cfg is None or "_storyIds" not in fact:
                raise OSError("the project's settings or graph could not be read")
            if (fact.get("_configIdentity") != _identity(project.root / "vizzer" / "vizzer.toml")
                    or fact.get("_graphIdentity") != _identity(project.root / "vizzer" / "vizzer-graph.json")):
                raise OSError("Project data changed; wait for the next refresh")
            if (not isinstance(order, list) or len(order) > planning.MAX_ITEMS
                    or not all(isinstance(item, str) and item in known for item in order)
                    or len(set(order)) != len(order)):
                raise ValueError("unknown or repeated story id")
            try:
                overlay = planning.place_order(cfg, project.root, order, fact["_itemIds"],
                                               expected_revision=revision)
            except planning.StaleRevisionError:
                overlay, warnings = planning.read_overlay(cfg, project.root, strict=False)
                steps = hub_facts.step_lists(suggested, overlay, " ".join(warnings))
                self._publish_steps(project.id, steps)
                raise
            except planning.PlanningError as exc:
                raise OSError(str(exc)) from exc
            steps = hub_facts.step_lists(suggested, overlay)
            self._publish_steps(project.id, steps)
            return self._steps_with_urls(project, steps, fact.get("route"))

    def _publish_steps(self, project_id, steps):
        with self._lock:
            self._fact_versions[project_id] = self._fact_versions.get(project_id, 0) + 1
            if project_id in self._facts:
                self._facts[project_id] = {**self._facts[project_id], "nextSteps": steps}

    def _steps_with_urls(self, project, steps, route):
        server = self.supervisor.status(project)
        url = server.url if server.state == "running" else None
        return {**steps, "lists": {name: [
            {**row, "url": hub_facts.question_url(url, route, row["id"])} for row in rows]
            for name, rows in steps["lists"].items()}}

    def payload(self, *, own_only=False) -> dict:
        with self._lock:
            known, facts = dict(self._known), dict(self._facts)
        now = datetime.now(timezone.utc)
        rows = []
        for project_id, project in known.items():
            fact = facts.get(project_id, {})
            server = self.supervisor.status(project)
            watch = self.watcher.status(project_id)
            state = "missing" if fact.get("missing") else server.state
            detail = "folder not found" if state == "missing" else server.detail
            refreshed = hub_facts.latest(fact.get("lastRefreshed"), watch.last_refreshed)
            data, age = hub_facts.freshness(
                fact.get("hasGraph", False), fact.get("readable", False), refreshed, now)
            url = server.url if state == "running" else None
            testing = self.testing.value(project.root)
            if testing is not None:
                testing_page = testing.get("page")
                if testing_page and project.engine != "own":
                    testing = None
                else:
                    testing = {**testing, "page": testing_page,
                               "url": urljoin(url, "testing.html") if url and not testing_page else None}
            questions = []
            for source_question in fact.get("questions", []):
                question = dict(source_question)
                story_id = question.get("canonicalStoryId", question.get("storyId"))
                question["url"] = (hub_facts.question_url(
                    url, fact.get("route"), story_id)
                    if question.get("storyStatus") == "known" else None)
                questions.append(question)
            blocking = fact.get("blockingStories", set())
            def todo_order(question):
                stamp = question.get("openedAt")
                try:
                    date = hub_facts.parse_stamp(stamp) if stamp else None
                except (ValueError, TypeError, OverflowError):
                    date = None
                return (question.get("canonicalStoryId", question.get("storyId")) not in blocking,
                        date is None, date or now)
            ordered = sorted(questions, key=todo_order)
            todos = [{key: question.get(key) for key in ("id", "storyId", "prompt", "url", "reason")}
                     | {"blocking": question.get("canonicalStoryId", question.get("storyId")) in blocking}
                     for question in ordered[:3]]
            rows.append({
                "id": project.id, "name": project.name, "root": str(project.root),
                "family": project.family, "hidden": project.hidden,
                "engineVersion": fact.get("engineVersion"), "state": state,
                "url": url, "detail": detail,
                **{key: fact.get(key) for key in hub_facts.FIGURES},
                "testing": testing,
                "data": data, "ageDays": age,
                # Old data must never read as this week's.
                "shippedRecently": (hub_facts.shipped_recently(fact.get("ledger"), now)
                                    if data == "fresh" else None),
                "nextSteps": self._steps_with_urls(project, fact.get("nextSteps", hub_facts.step_lists([], None)), fact.get("route")),
                "questions": questions,
                "todos": todos,
                "moreQuestions": (max(0, len(questions) - 3)
                                  if fact.get("openQuestions") is not None else None),
                "views": [{"id": name, "label": label, "url": url + "#" + name if url else None}
                          for name, label in hub_facts.VIEWS if name in fact.get("views", set())],
                "questionError": fact.get("questionError", ""),
                "questionUrl": next(
                    (question.get("url") for question in questions if question.get("url")),
                    None),
                "lastRefreshed": refreshed,
                "watch": project.watch, "refreshing": watch.refreshing,
                "refreshError": watch.error, "refreshErrorAt": watch.error_at,
                "retryAt": watch.retry_at,
            })
        places = {project.id: project.place for project in known.values()}
        remote_placed, remote_families, computers, local_name, _ = self._computer_lists
        if not own_only and computers:
            for row in rows:
                row["computer"] = local_name
        else:
            remote_placed, remote_families = [], {}
        placed, families = self._order_parts(rows, places)
        # Gathered rows already have their final display shape and order inside
        # each family. Only merge them with current local rows and rank families.
        remote_placed = [(place, row) for place, row in remote_placed if row["id"] not in places]
        ordered = [row for _, row in merge(placed, remote_placed, key=lambda pair: pair[0])]
        family_ranks = {}
        for row in ordered:
            if not row["hidden"]:
                family_ranks[row["family"]] = min(family_ranks.get(row["family"], 2), self._rank(row))
        for name, remote in remote_families.items():
            families[name] = list(merge(families.get(name, []),
                                        (row for row in remote if row["id"] not in places),
                                        key=self._row_key))
        for name, members in families.items():
            family_ranks[name] = min([family_ranks.get(name, 2)] +
                                     [self._rank(row) for row in members if not row["hidden"]])
        rows = ordered + [row for name in sorted(families, key=lambda name: (
            family_ranks[name], not name, name.lower(), name)) for row in families[name]]
        shown = [row for row in rows if not row["hidden"]]
        return {"schema": 1, "ordered": bool(ordered),
                "projects": rows, "summary": hub_facts.summary(shown),
                **({"computers": computers}
                   if not own_only and computers else {}),
                "addCommand": self._add_command,
                # Quoted, so a name with spaces works once it replaces the placeholder.
                "watchCommand": (None if all(row["watch"] for row in shown if not row.get("remote"))
                                 else self._watch_command)}


def make_server(port: int, hub: Hub, csrf_token: str | None = None) -> ThreadingHTTPServer:
    token = csrf_token or secrets.token_urlsafe(32)
    page = render_page(token).encode("utf-8")
    policy = ("default-src 'none'; base-uri 'none'; frame-ancestors 'none'; connect-src 'self'; "
              "script-src 'nonce-" + _nonce(token) + "'; style-src 'nonce-" + _nonce(token) + "'; "
              "font-src 'self'; img-src data:")  # private themes: own fonts, inline artwork
    hub.scan_themes()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def _loopback_host(self) -> bool:
            host = self.headers.get("Host", "")
            hostname = host.rsplit(":", 1)[0].strip("[]").lower().rstrip(".")
            return hostname in {"127.0.0.1", "localhost", "::1"}

        def _same_origin(self) -> bool:
            return (self._loopback_host()
                    and self.headers.get("Origin", "") == "http://" + self.headers.get("Host", "")
                    and self.headers.get("X-Vizzer-CSRF", "") == token)

        def _send_json(self, status: int, value: dict) -> None:
            body = json.dumps(value, separators=(",", ":")).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _refuse_host(self) -> bool:
            if self._loopback_host():
                return False
            self._send_json(421, {"error": "loopback Host required"})
            return True

        def _send_page(self, body, content_policy):
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Security-Policy", content_policy)
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self._refuse_host():
                return
            parsed = urlsplit(self.path)
            if parsed.query:
                self._send_json(404, {"error": "not found"})
            elif parsed.path == "/":
                self._send_page(page, policy)
            elif re.fullmatch(r"/testing/[^/]+", parsed.path):
                testing = hub.testing_page(unquote(parsed.path[len("/testing/"):]))
                if testing is None:
                    self._send_json(404, {"error": "not found"})
                else:
                    self._send_page(*testing)
            # A lookup by exact name in memory; the address is never a file path.
            # Looked up once: the theme thread may replace the files at any moment.
            elif (body := hub.theme_file(unquote(parsed.path[1:]))) is not None:
                self.send_response(200)
                self.send_header("Content-Type", "font/woff2" if parsed.path.lower().endswith(".woff2")
                                 else "text/javascript; charset=utf-8")
                self.send_header("Cross-Origin-Resource-Policy", "same-origin")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            elif parsed.path == "/api/projects":
                payload = hub.payload()
                payload["csrfToken"] = token
                self._send_json(200, payload)
            elif parsed.path == "/api/computer-status":
                self._send_json(200, hub.computer_status())
            else:
                self._send_json(404, {"error": "not found"})

        def do_POST(self):
            if self._refuse_host():
                return
            parsed = urlsplit(self.path)
            if not parsed.query and (parsed.path == "/api/order" or
                    re.fullmatch(r"/api/projects/[^/]+/next-steps", parsed.path)):
                if not self._same_origin():
                    self._send_json(403, {"error": "same-origin CSRF check failed"})
                    return
                if parsed.path != "/api/order" and hub.remote_project(unquote(parsed.path.split("/")[3])):
                    self._send_json(403, {"error": "This project is on another computer. Change its next steps there."})
                    return
                try:
                    length = int(self.headers.get("Content-Length", ""))
                    if length < 0 or length > 65536:
                        raise ValueError("invalid body size")
                    body = json.loads(self.rfile.read(length))
                    if not isinstance(body, dict):
                        raise ValueError("body must be an object")
                    if parsed.path == "/api/order":
                        if set(body) != {"project", "after"}:
                            raise ValueError("project and after required")
                        self._send_json(200, {"projects": hub.move_project(body["project"], body["after"])})
                        return
                    project_id = unquote(parsed.path.split("/")[3])
                    project = hub.project(project_id)
                    if project is None:
                        self._send_json(404, {"error": "not found"})
                        return
                    if (set(body) != {"revision", "order"} or type(body["revision"]) is not int
                            or body["revision"] < 0):
                        raise ValueError("revision and order required")
                    try:
                        steps = hub.set_next_steps(project, body["revision"], body["order"])
                    except planning.StaleRevisionError as exc:
                        row = next(row for row in hub.payload()["projects"] if row["id"] == project.id)
                        self._send_json(409, {"error": str(exc), "nextSteps": row["nextSteps"]})
                        return
                    self._send_json(200, {"nextSteps": steps})
                except (ValueError, UnicodeError, TypeError) as exc:
                    self._send_json(400, {"error": str(exc)})
                except OSError as exc:
                    self._send_json(500, {"error": f"The change could not be saved: {exc}"})
                return
            prefix = "/api/projects/"
            path, _, action = parsed.path.rpartition("/")
            if (not parsed.query and path.startswith(prefix) and action not in ("open", "hide", "show")
                    and hub.remote_project(unquote(path[len(prefix):]))):
                self._send_json(403, {"error": "This project is on another computer. Make changes to it there."})
                return
            if (parsed.query or not path.startswith(prefix)
                    or action not in ("open", "hide", "show")):
                self._send_json(404, {"error": "not found"})
                return
            project_id = unquote(path[len(prefix):])
            if not project_id or "/" in project_id:
                self._send_json(404, {"error": "not found"})
                return
            if not self._same_origin():
                self._send_json(403, {"error": "same-origin CSRF check failed"})
                return
            if hub.remote_project(project_id):
                if action == "open":
                    self._send_json(403, {"error": "This project is on another computer. Open it there."})
                elif not hub.remote_project(project_id):
                    self._send_json(404, {"error": "unknown gathered project"})
                else:
                    try:
                        hub.set_hidden(project_id, action == "hide")
                        self._send_json(200, {"hidden": action == "hide"})
                    except (OSError, ValueError) as exc:
                        self._send_json(500, {"error": f"The change could not be saved: {exc}"})
                return
            project = hub.project(project_id)
            if project is None:
                self._send_json(404, {"error": "not found"})
                return
            if action != "open":
                try:
                    hub.set_hidden(project.id, action == "hide")
                except (OSError, ValueError) as exc:
                    self._send_json(500, {"error": f"The change could not be saved: {exc}"})
                    return
                self._send_json(200, {"hidden": action == "hide"})
                return
            status = hub.supervisor.open(project)
            self._send_json(202, {"state": status.state, "url": status.url,
                                  "detail": status.detail})

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def serve(port: int, open_browser: bool) -> int:
    """Serve the hub until interrupted. One hub at a time manages the projects."""
    from .hub_engine import only_hub

    with only_hub() as alone:
        if not alone:
            print("hub serve: another hub is already running for this user")
            return 2
        return _serve_alone(port, open_browser)


def _serve_alone(port: int, open_browser: bool) -> int:
    from .hub_engine import SharedEngine
    from .hub_refresh import Refresher
    from .hub_servers import Supervisor
    from .hub_watch import Watcher
    from . import hub_agent_time, hub_sizes

    shared = SharedEngine()
    refresher = Refresher(shared.for_root(hub_registry.load))
    supervisor = Supervisor(hub_registry.load, refresher=refresher, shared=shared)
    watcher = Watcher(hub_registry.load, refresh=refresher.run, shared=shared)
    made = Hub(supervisor, watcher)
    try:
        server = make_server(port, made)
    except OSError as exc:
        print("hub serve: could not bind port {}: {}".format(port, exc))
        return 2
    stop = threading.Event()
    sizes_ready = threading.Event()

    def size_projects():
        projects = {project.id: project for project in hub_registry.load()}
        return [projects[row["id"]] for row in made.payload()["projects"] if row["id"] in projects]

    threads = [
        threading.Thread(target=supervisor.run, args=(stop,), daemon=True),
        threading.Thread(target=watcher.run, args=(stop,), daemon=True),
        threading.Thread(target=hub_computers.run, args=(stop, made), daemon=True),
        threading.Thread(target=hub_share.run, args=(stop, lambda: made.payload(own_only=True)), daemon=True),
        threading.Thread(target=hub_sizes.run, args=(stop, size_projects, sizes_ready, shared.for_root(hub_registry.load)),
                         daemon=True),
        threading.Thread(target=hub_agent_time.run, args=(stop, hub_registry.load), daemon=True),
        threading.Thread(target=made.testing.run, args=(stop, made._projects), daemon=True),
    ]

    def facts() -> None:
        while not stop.is_set():
            made.scan_facts()
            sizes_ready.set()
            stop.wait(3.0)

    def themes() -> None:  # its own thread: a slow theme never delays the figures
        while not stop.wait(3.0):
            made.scan_themes()

    threads.append(threading.Thread(target=facts, daemon=True))
    threads.append(threading.Thread(target=themes, daemon=True))
    for thread in threads:
        thread.start()
    address = f"http://127.0.0.1:{server.server_address[1]}/"
    print(address, flush=True)
    if open_browser:
        webbrowser.open(address)
    previous = {}

    def halt(signum, frame):
        stop.set()
        sizes_ready.set()
        # shutdown() waits for serve_forever(), which this handler interrupted.
        threading.Thread(target=server.shutdown, daemon=True).start()

    for signum in (signal.SIGINT, signal.SIGTERM):
        previous[signum] = signal.signal(signum, halt)
    try:
        with hub_address.recorded(address):
            server.serve_forever()
    finally:
        stop.set()
        sizes_ready.set()
        server.server_close()
        supervisor.close()  # closes the shared refresher too, so the threads can end
        deadline = time.monotonic() + 15
        for thread in threads:
            thread.join(max(0.0, deadline - time.monotonic()))
        for signum, handler in previous.items():
            signal.signal(signum, handler)
    return 0

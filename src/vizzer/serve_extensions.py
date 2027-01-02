"""Optional loopback HTTP extensions.

The static server owns transport policy. Feature modules own their routes and
domain mutations through this deliberately small context, avoiding another
feature-specific ladder in ``cli.py``.
"""
from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import sqlite3
import threading
import time
from typing import Callable, ContextManager
from urllib.error import URLError
from urllib.parse import SplitResult, parse_qs, unquote, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, build_opener

from . import __version__, process_render_id
from .config import Config
from .developer_graph import DeveloperGraphError, index_from_work_graph
from .developer_query import DeveloperGraphIndex, DeveloperQueryError
from .developer_store import DeveloperStoreError, StoredDeveloperGraphIndex
from .developer_views import (
    DeveloperViewError, delete_view, load_view_store, upsert_view,
)
from .model import Graph
from .review_contract import ReviewContractError
from .review_launch import launch
from .review_service import (
    ReviewServiceError, append_review_event, resolve_evidence, review_state,
)
from .story_sidebar import object_detail_providers
from . import checks, runner_status, story_chat, testing_page
from .session_history import instance as session_history


@dataclass(frozen=True)
class ServeRequestContext:
    root: Path
    cfg: Config
    graph: Graph
    csrf_token: str
    current_engine: Callable[[], bool]
    same_origin: Callable[[], bool]
    read_json: Callable[..., dict]
    mutation_guard: Callable[[], ContextManager]
    send_json: Callable[[int, dict], None]
    send_bytes: Callable[[int, bytes, str], None]
    story_source: Callable[[str, bool], tuple[Graph | None, Path | None, str]]


class StoryChatHttpExtension:
    prefix = "/api/story-chat/"
    fields = {
        "send": {"storyId", "messageId", "text", "quote", "storyText", "agent", "project"},
        "retry": {"storyId", "messageId", "storyText"},
        "stop": {"storyId"}, "delete": {"storyId"}, "agent": {"agent"},
    }

    def _allowed(self, ctx, *, writing=False):
        if not ctx.current_engine():
            return False
        if writing and not ctx.same_origin():
            ctx.send_json(403, {"error": "same-origin CSRF check failed"})
            return False
        if not ctx.cfg.get("story_chat.enabled", True):
            ctx.send_json(404, {"error": "story chat disabled"})
            return False
        return True

    def _story(self, ctx, story_id, fresh=False):
        if not isinstance(story_id, str) or not story_id.startswith("story:"):
            raise ValueError("A story ID is required")
        graph, source, error = ctx.story_source(story_id, fresh)
        if graph is None:
            ctx.send_json(409, {"error": "current work graph unavailable; refresh before discussing"})
            return None
        if source is None or source.suffix != ".md":
            ctx.send_json(404, {"error": error or "story file is unavailable"})
            return None
        return graph

    def _respond(self, ctx, status, state):
        ctx.send_json(status, {**state, "csrfToken": ctx.csrf_token, "renderId": process_render_id()})

    def get(self, ctx, parsed):
        if not parsed.path.startswith(self.prefix) or parsed.query:
            return False
        if self._allowed(ctx):
            try:
                story_id = unquote(parsed.path[len(self.prefix):])
                if self._story(ctx, story_id) is not None:
                    self._respond(ctx, 200, story_chat.get_state(ctx.root, ctx.cfg, story_id))
            except ValueError as exc:
                ctx.send_json(400, {"error": str(exc)})
            except RecursionError:
                ctx.send_json(400, {"error": "Story chat request is too deeply nested"})
            except OSError:
                ctx.send_json(500, {"error": "Could not access the private story conversation."})
        return True

    def post(self, ctx, parsed):
        if not parsed.path.startswith(self.prefix) or parsed.query:
            return False
        action = parsed.path[len(self.prefix):]
        if action not in self.fields:
            return False
        if self._allowed(ctx, writing=True):
            try:
                body = ctx.read_json("story chat", 1200000)
                wrong = sorted(set(body) ^ self.fields[action])
                if wrong:
                    raise ValueError(f"Story chat request has unknown or missing field: {wrong[0]}")
                if action == "agent":
                    state = story_chat.set_agent(ctx.root, ctx.cfg, body["agent"])
                    self._respond(ctx, 200, state)
                    return True
                story_id = body["storyId"]
                graph = self._story(ctx, story_id, fresh=action in ("send", "retry"))
                if graph is None:
                    return True
                if action in ("send", "retry"):
                    state = story_chat.send(ctx.root, ctx.cfg, graph, body, retry=action == "retry")
                    self._respond(ctx, 202, state)
                else:
                    operation = story_chat.stop if action == "stop" else story_chat.delete
                    self._respond(ctx, 200, operation(ctx.root, ctx.cfg, story_id))
            except story_chat.ChatConflict as exc:
                ctx.send_json(409, {"error": str(exc)})
            except ValueError as exc:
                ctx.send_json(400, {"error": str(exc)})
            except RecursionError:
                ctx.send_json(400, {"error": "Story chat request is too deeply nested"})
            except OSError:
                ctx.send_json(500, {"error": "Could not access the private story conversation."})
        return True


class ReviewHttpExtension:
    """Serve review authority, owner events, and opaque evidence references."""

    def get(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        if parsed.path == "/api/reviews" and not parsed.query:
            if not ctx.current_engine():
                return True
            if not ctx.cfg.get("reviews.enabled", False):
                ctx.send_json(404, {"error": "reviews are disabled"})
                return True
            try:
                state = review_state(ctx.cfg, ctx.root)
            except ReviewContractError as exc:
                ctx.send_json(500, {"error": str(exc)})
                return True
            ctx.send_json(200, {
                "engineVersion": __version__,
                "renderId": process_render_id(),
                "csrfToken": ctx.csrf_token,
                **state,
            })
            return True
        prefix = "/api/reviews/evidence/"
        if not parsed.path.startswith(prefix) or parsed.query:
            return False
        if not ctx.current_engine():
            return True
        encoded = parsed.path[len(prefix):].split("/")
        if len(encoded) != 3 or not all(encoded):
            ctx.send_json(404, {"error": "not found"})
            return True
        try:
            payload, media_type = resolve_evidence(
                ctx.cfg, ctx.root, *(unquote(value) for value in encoded)
            )
        except ReviewContractError as exc:
            ctx.send_json(404, {"error": str(exc)})
        except OSError as exc:
            ctx.send_json(500, {"error": f"could not read evidence: {exc}"})
        else:
            ctx.send_bytes(200, payload, media_type)
        return True

    def _launch(self, ctx: ServeRequestContext) -> None:
        """Open the declared app for one authored step, on a staged copy."""
        try:
            body = ctx.read_json("review launch")
            required = {"planId", "rowId", "stepId", "planFingerprint"}
            wrong = sorted(required ^ set(body))
            if wrong:
                raise ReviewServiceError(
                    f"review launch request has unknown or missing field: {wrong[0]}"
                )
            opened = launch(
                ctx.cfg, ctx.root, plan_id=body["planId"], row_id=body["rowId"],
                step_id=body["stepId"], fingerprint=body["planFingerprint"],
            )
        except (ReviewContractError, ValueError) as exc:
            status = 409 if "reload the page" in str(exc) else 400
            ctx.send_json(status, {"error": str(exc)})
        except OSError as exc:
            ctx.send_json(500, {"error": f"could not open the review copy: {exc}"})
        else:
            ctx.send_json(200, opened)

    def post(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        if parsed.path not in {"/api/reviews/runs", "/api/reviews/launch"} or parsed.query:
            return False
        if not ctx.current_engine():
            return True
        if not ctx.same_origin():
            ctx.send_json(403, {"error": "same-origin CSRF check failed"})
            return True
        if not ctx.cfg.get("reviews.enabled", False):
            ctx.send_json(404, {"error": "reviews are disabled"})
            return True
        if parsed.path == "/api/reviews/launch":
            self._launch(ctx)
            return True
        try:
            body = ctx.read_json("review run")
            required = {"expectedRevision", "event"}
            missing = sorted(required - set(body))
            unknown = sorted(set(body) - required)
            if missing or unknown:
                field = (missing or unknown)[0]
                raise ReviewServiceError(
                    f"review run request has unknown or missing field: {field}"
                )
            event = body["event"]
            if (not isinstance(event, dict)
                    or not isinstance(event.get("actor"), dict)
                    or event["actor"].get("kind") != "owner"):
                raise ReviewServiceError(
                    "served review runs must be independent owner runs"
                )
            plan_id = event.get("planId")
            if not isinstance(plan_id, str):
                raise ReviewServiceError("review event planId must be a string")
            with ctx.mutation_guard():
                ledger = append_review_event(
                    ctx.cfg, ctx.root, plan_id, event,
                    expected_revision=body["expectedRevision"],
                    allow_owner=True,
                )
            testing_page.rewrite_later(ctx.root)
            ctx.send_json(200, {
                "revision": ledger["revision"],
                "event": ledger["events"][-1],
                "reloadRequired": False,
            })
        except (ReviewContractError, ValueError) as exc:
            status = 409 if "stale; current revision" in str(exc) else 400
            ctx.send_json(status, {"error": str(exc)})
        except (OSError, UnicodeError) as exc:
            ctx.send_json(500, {"error": f"could not persist review run: {exc}"})
        return True


class RunnerStatusHttpExtension:
    """Serve the live GitHub Actions runner fleet (``[runners] enabled``).

    Served-only and read-only: ``runner_status.payload`` caches ~60 s, never
    raises, degrades to ``available: false``, and never enters a rendered file.
    """

    def get(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        if parsed.path != "/api/runners" or parsed.query:
            return False
        if not ctx.current_engine():
            return True
        if not ctx.cfg.get("runners.enabled", False):
            ctx.send_json(404, {"error": "runner status is disabled"})
            return True
        body = dict(runner_status.payload(ctx.root))
        body["engineVersion"] = __version__
        body["renderId"] = process_render_id()
        ctx.send_json(200, body)
        return True

    def post(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        return False  # read-only: no runner control from the map


_CLUSTER_LOAD_STALE_MS = 15_000
_CLUSTER_LOAD_TIMEOUT_SECONDS = 0.75


def _cluster_load_number(value: object) -> float | None:
    return (float(value) if not isinstance(value, bool)
            and isinstance(value, (int, float)) and 0 <= value <= 100 else None)


def _cluster_load_bytes(value: object) -> int | None:
    return value if not isinstance(value, bool) and isinstance(value, int) and value >= 0 else None


def _cluster_load_url(value: object) -> str:
    url = value if isinstance(value, str) else ""
    parsed = urlsplit(url)
    if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "::1"}:
        raise ValueError("LocalCluster load URL must use loopback HTTP")
    return url


class _ClusterLoadNoRedirect(HTTPRedirectHandler):
    """Treat every redirect as an unavailable LocalCluster feed."""

    def redirect_request(self, _request, _fp, code, _msg, _headers, _newurl):
        raise ValueError(f"LocalCluster redirect refused: HTTP {code}")


def _cluster_load_opener():
    # An empty ProxyHandler: HTTP_PROXY and friends must never route the loopback feed off this machine.
    return build_opener(ProxyHandler({}), _ClusterLoadNoRedirect())


def _normalize_cluster_machine(raw: object, now_ms: int) -> dict | None:
    if not isinstance(raw, dict) or not isinstance(raw.get("name"), str) or not raw["name"]:
        return None
    observed = raw.get("observedAt")
    observed = observed if isinstance(observed, (int, float)) and observed >= 0 else None
    stale = observed is not None and now_ms - observed > _CLUSTER_LOAD_STALE_MS
    memory = raw.get("memory")
    memory = (None if stale or not isinstance(memory, dict) else {
        "usedBytes": _cluster_load_bytes(memory.get("usedBytes")),
        "totalBytes": _cluster_load_bytes(memory.get("totalBytes")),
    })
    gpus = []
    for gpu in raw.get("gpus", []) if isinstance(raw.get("gpus"), list) else []:
        if not isinstance(gpu, dict):
            continue
        gpus.append({"name": gpu.get("name") if isinstance(gpu.get("name"), str) else "GPU",
                     "utilizationPercent": None if stale else _cluster_load_number(gpu.get("utilizationPercent")),
                     "usedBytes": None if stale else _cluster_load_bytes(gpu.get("usedBytes")),
                     "totalBytes": None if stale else _cluster_load_bytes(gpu.get("totalBytes"))})
    return {"name": raw["name"], "os": raw.get("os") if isinstance(raw.get("os"), str) else None,
            "local": raw.get("local") is True, "online": raw.get("online") if raw.get("online") in {True, False, None} else None,
            "observedAt": observed, "stale": stale,
            "cpuPercent": None if stale else _cluster_load_number(raw.get("cpuPercent")),
            "memory": memory, "gpus": gpus}


class ClusterLoadHttpExtension:
    """Expose LocalCluster's cached loopback feed without controlling it."""

    def get(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        if parsed.path != "/api/cluster-load" or parsed.query:
            return False
        if not ctx.current_engine():
            return True
        try:
            with _cluster_load_opener().open(_cluster_load_url(ctx.cfg.get("cluster_load_url")),
                                           timeout=_CLUSTER_LOAD_TIMEOUT_SECONDS) as response:
                body = json.loads(response.read().decode("utf-8"))
            if not isinstance(body, dict):
                raise ValueError("LocalCluster returned an invalid load payload")
            message = body.get("error") if isinstance(body.get("error"), str) else None
            machines = [_normalize_cluster_machine(machine, int(time.time() * 1000))
                        for machine in body.get("machines", []) if isinstance(body.get("machines"), list)]
            ctx.send_json(200, {"source": "unavailable" if message else "ok", "message": message,
                                "machines": [machine for machine in machines if machine is not None]})
        except (OSError, URLError, ValueError, json.JSONDecodeError) as exc:
            ctx.send_json(200, {"source": "unavailable", "message": str(exc), "machines": []})
        return True

    def post(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        if parsed.path != "/api/cluster-load":
            return False
        ctx.send_json(405, {"error": "GET required"})
        return True


class ChecksHttpExtension:
    """Check results exist only in the live project service."""

    def get(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        if parsed.path != "/api/checks" or parsed.query:
            return False
        if ctx.current_engine():
            kind = ctx.cfg.get("sources.spec_tree.item_kind", "story")
            stories = checks.story_paths(item for item in ctx.graph.items
                                          if item.id.startswith(kind + ":"))
            ctx.send_json(200, checks.payload(ctx.root, ctx.cfg.get("ci.github", True),
                                              stories=stories, refresh=True))
        return True

    def post(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        return False


class SessionHistoryHttpExtension:
    """Expose the bounded public-session index to the served constellation."""

    def get(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        if parsed.path not in {
            "/api/work-history", "/api/work-history/log",
            "/api/work-history/event",
        }:
            return False
        if not ctx.current_engine():
            return True
        if not ctx.cfg.get("session_history.enabled", False):
            ctx.send_json(404, {"error": "session history is disabled"})
            return True
        history = session_history(
            ctx.root, ctx.cfg.get('session_history.checkout_roots', [])
        )
        history.start()
        if parsed.path == "/api/work-history/event":
            event_id = parse_qs(parsed.query).get("id", [""])[0]
            body = history.event(event_id)
            ctx.send_json(200 if body else 404, body or {
                "error": "Unknown recorded event",
            })
        elif parsed.path == "/api/work-history/log":
            session_id = parse_qs(parsed.query).get("session", [""])[0]
            body = history.log(session_id, parsed.query)
            ctx.send_json(200 if body else 404, body or {
                "error": "Unknown recorded session",
            })
        else:
            ctx.send_json(200, history.payload(parsed.query))
        return True

    def post(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        return False


class DeveloperFlowHttpExtension:
    """Serve bounded semantic slices instead of one enterprise-sized HTML blob."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._key: tuple[str, int] | None = None
        self._index: DeveloperGraphIndex | StoredDeveloperGraphIndex | None = None

    def _graph_index(
        self, ctx: ServeRequestContext,
    ) -> DeveloperGraphIndex | StoredDeveloperGraphIndex:
        key = (ctx.root.resolve().as_posix(), id(ctx.graph))
        with self._lock:
            if self._key != key or self._index is None:
                previous = self._index
                persisted = StoredDeveloperGraphIndex.open_current(ctx.root, ctx.cfg)
                if persisted is not None:
                    self._index = persisted
                else:
                    detail_provider, detail_identity_provider = object_detail_providers(
                        ctx.root
                    )
                    projected, indexed_detail_provider = index_from_work_graph(
                        ctx.graph,
                        ctx.cfg,
                        detail_provider=detail_provider,
                        detail_identity_provider=detail_identity_provider,
                    )
                    self._index = DeveloperGraphIndex(
                        projected,
                        assume_validated=True,
                        detail_provider=indexed_detail_provider,
                    )
                if previous is not None and hasattr(previous, "close"):
                    previous.close()
                self._key = key
            return self._index

    @staticmethod
    def _one(values: dict[str, list[str]], name: str, default: str = "") -> str:
        entries = values.get(name, [])
        if len(entries) > 1:
            raise DeveloperQueryError(f"developer query {name} may appear only once")
        return entries[0] if entries else default

    def get(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        if parsed.path == "/api/developer-flow/views" and not parsed.query:
            if not ctx.current_engine():
                return True
            if not ctx.cfg.get("developer_flow.enabled", False):
                ctx.send_json(404, {"error": "developer flow is disabled"})
                return True
            try:
                store = load_view_store(ctx.cfg, ctx.root)
            except DeveloperViewError as exc:
                ctx.send_json(500, {"error": str(exc)})
            else:
                ctx.send_json(200, {**store, "csrfToken": ctx.csrf_token})
            return True
        if parsed.path != "/api/developer-flow":
            return False
        if not ctx.current_engine():
            return True
        if not ctx.cfg.get("developer_flow.enabled", False):
            ctx.send_json(404, {"error": "developer flow is disabled"})
            return True
        try:
            values = parse_qs(
                parsed.query, keep_blank_values=True, strict_parsing=True,
                max_num_fields=24,
            )
            allowed = {"scope", "id", "q", "kind", "status", "relation", "limit", "cursor"}
            unknown = sorted(set(values) - allowed)
            if unknown:
                raise DeveloperQueryError(
                    f"developer query has unknown parameter: {unknown[0]}"
                )
            scope_kind = self._one(values, "scope", "overview")
            scope: dict[str, str] = {"kind": scope_kind}
            identity = self._one(values, "id")
            if identity:
                scope["id"] = identity
            filters = {
                "query": self._one(values, "q"),
                "kinds": values.get("kind", []),
                "statuses": values.get("status", []),
                "relationKinds": values.get("relation", []),
            }
            page: dict[str, object] = {}
            limit = self._one(values, "limit")
            if limit:
                try:
                    page["limit"] = int(limit)
                except ValueError:
                    raise DeveloperQueryError(
                        "developer query limit must be an integer"
                    ) from None
            cursor = self._one(values, "cursor")
            if cursor:
                page["cursor"] = cursor
            response = self._graph_index(ctx).query({
                "schema": 1, "scope": scope, "filters": filters, "page": page,
            })
        except (DeveloperGraphError, DeveloperQueryError, ValueError) as exc:
            ctx.send_json(400, {"error": str(exc)})
        except (OSError, UnicodeError, sqlite3.Error, DeveloperStoreError) as exc:
            ctx.send_json(500, {"error": f"could not build developer view: {exc}"})
        else:
            ctx.send_json(200, response)
        return True

    def post(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        if parsed.path == "/api/developer-flow/views" and not parsed.query:
            if not ctx.current_engine():
                return True
            if not ctx.same_origin():
                ctx.send_json(403, {"error": "same-origin CSRF check failed"})
                return True
            if not ctx.cfg.get("developer_flow.enabled", False):
                ctx.send_json(404, {"error": "developer flow is disabled"})
                return True
            try:
                body = ctx.read_json("saved view", 4 * 1024 * 1024)
                action = body.get("action")
                expected = body.get("expectedRevision")
                if action == "upsert" and set(body) == {
                    "action", "expectedRevision", "view",
                }:
                    with ctx.mutation_guard():
                        store = upsert_view(
                            ctx.cfg, ctx.root, body["view"],
                            expected_revision=expected,
                        )
                elif action == "delete" and set(body) == {
                    "action", "expectedRevision", "id",
                }:
                    with ctx.mutation_guard():
                        store = delete_view(
                            ctx.cfg, ctx.root, body["id"],
                            expected_revision=expected,
                        )
                else:
                    raise DeveloperViewError("saved view request is malformed")
            except DeveloperViewError as exc:
                status = 409 if "is stale; current revision" in str(exc) else 400
                ctx.send_json(status, {"error": str(exc)})
            except (OSError, UnicodeError) as exc:
                ctx.send_json(500, {"error": f"could not persist saved view: {exc}"})
            else:
                ctx.send_json(200, store)
            return True
        if parsed.path != "/api/developer-flow":
            return False
        ctx.send_json(405, {"error": "GET required"})
        return True


SERVE_EXTENSIONS = (
    SessionHistoryHttpExtension(), DeveloperFlowHttpExtension(),
    ReviewHttpExtension(), RunnerStatusHttpExtension(), ClusterLoadHttpExtension(),
    ChecksHttpExtension(), StoryChatHttpExtension(),
)

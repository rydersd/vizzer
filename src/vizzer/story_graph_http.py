"""Served routes for the story graph view (``/api/story-graph``).

Reads and owner-only writes go through ``story_graph_store``; this module only
parses requests, confines file access to a node's folder, and answers. Thumbnails
are made on one background worker thread, never inside a request.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import queue
import shutil
import stat as stat_mod
import tempfile
import threading
import time
from pathlib import Path
from collections import namedtuple
from typing import TYPE_CHECKING, Callable, Dict, Optional, Tuple
from urllib.parse import SplitResult, parse_qs

from . import images as vizzer_images
from . import story_graph_seed
from . import story_graph_store as store
from . import story_graph_summaries
from . import story_graph_thumbs
from .question_answers import QuestionAnswerError
from .story_graph_model import CONTENT_FOLDERS, to_dict

if TYPE_CHECKING:  # serve_extensions imports this module to register it
    from .serve_extensions import ServeRequestContext

logger = logging.getLogger(__name__)

PREFIX = "/api/story-graph"
MAX_UPLOAD_BYTES = 64 * 1024 * 1024
MAX_SERVED_BYTES = 64 * 1024 * 1024
MAX_INLINE_TEXT = story_graph_summaries.MAX_FILE_BYTES  # 262144
MAX_NAME_BYTES = 200
DEFAULT_THUMB_PX = 96
THUMB_WORKER_NAME = "story-graph-thumbs"
THUMB_CACHE_NAME = ".thumbs"
THUMB_ATTEMPTS = 3
THUMB_COOLDOWN_SECONDS = 30.0
MAX_NODE_TEXT = 2 * 1024 * 1024
UPLOAD_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp")

_TEXT_TYPES = {".txt": "text/plain", ".md": "text/plain", ".markdown": "text/plain",
               ".json": "text/plain", ".csv": "text/plain", ".fountain": "text/plain"}
_IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
                ".webp": "image/webp", ".gif": "image/gif"}
_AUDIO_TYPES = {".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
                ".aac": "audio/aac", ".ogg": "audio/ogg", ".flac": "audio/flac",
                ".aiff": "audio/aiff", ".aif": "audio/aiff"}
_OTHER_TYPE = "application/octet-stream"


class _Refused(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def _kind(name: str) -> str:
    suffix = Path(name).suffix.lower()
    if suffix in _TEXT_TYPES:
        return "text"
    if suffix in _IMAGE_TYPES:
        return "image"
    if suffix in _AUDIO_TYPES:
        return "audio"
    return "other"


def _media_type(name: str) -> str:
    suffix = Path(name).suffix.lower()
    if suffix in _TEXT_TYPES:
        return _TEXT_TYPES[suffix] + "; charset=utf-8"
    return _IMAGE_TYPES.get(suffix) or _AUDIO_TYPES.get(suffix) or _OTHER_TYPE


# --------------------------------------------------------------------------- thumbnails

class _ThumbWorker:
    """One daemon thread; a file identity is queued at most once while pending.

    A deterministic failure (no ``sips``) is permanent. Anything else (timeout,
    I/O error) is retried up to ``THUMB_ATTEMPTS`` times, ``THUMB_COOLDOWN_SECONDS``
    apart; during the cooldown the route keeps answering 202.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._queue = queue.Queue()  # type: queue.Queue
        self._pending = set()  # type: set
        self._failed = set()  # type: set
        self._retry = {}  # type: Dict[tuple, Tuple[int, float]]
        self._thread = None  # type: Optional[threading.Thread]

    def request(self, key: tuple, image: Path, cache: Path) -> str:
        """Return ``"failed"``, ``"pending"`` or ``"queued"``."""
        with self._lock:
            if key in self._failed:
                return "failed"
            if key in self._pending:
                return "pending"
            attempts, not_before = self._retry.get(key, (0, 0.0))
            if attempts >= THUMB_ATTEMPTS:
                return "failed"
            if attempts and time.monotonic() < not_before:
                return "pending"
            self._pending.add(key)
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(
                    target=self._run, name=THUMB_WORKER_NAME, daemon=True)
                self._thread.start()
        self._queue.put((key, image, cache))
        return "queued"

    def _run(self) -> None:
        while True:
            key, image, cache = self._queue.get()
            made = None
            try:
                made = story_graph_thumbs.thumbnail(image, cache)
            except Exception:  # a bad image must not kill the only worker
                logger.exception("thumbnail worker failed for %s", image)
            with self._lock:
                self._pending.discard(key)
                if made is None:
                    if shutil.which("sips") is None:
                        if len(self._failed) > 4096:
                            self._failed.clear()
                        self._failed.add(key)
                    else:
                        attempts = self._retry.get(key, (0, 0.0))[0] + 1
                        if len(self._retry) > 4096:
                            self._retry.clear()
                        self._retry[key] = (
                            attempts, time.monotonic() + THUMB_COOLDOWN_SECONDS)


_WORKER = _ThumbWorker()
_SHA_MEMO = {}  # type: Dict[tuple, str]


# --------------------------------------------------------------------------- read cache

_FolderRef = namedtuple("_FolderRef", "id folder")


class _Entry:
    """One loaded graph, valid while graph.json keeps its (mtime_ns, size, inode).

    ``graph`` and ``payload`` are shared between requests and are read only.
    """

    __slots__ = ("key", "revision", "graph", "payload", "folders", "changed")

    def __init__(self, key, graph) -> None:
        self.key = key
        self.revision = graph.revision
        self.graph = graph
        self.payload = to_dict(graph)
        self.folders = {nid: node.folder for nid, node in graph.nodes.items()}
        self.changed = None  # type: Optional[Tuple[tuple, list]]


class _GraphCache:
    """Loaded graphs by store folder; another process rewriting graph.json invalidates by stat.

    The stat is taken before the read, so a rewrite in between can only make an entry
    look older than its content, never newer. One lock per store makes a burst of
    requests share a single load.
    """

    def __init__(self) -> None:
        self._guard = threading.Lock()
        self._locks = {}  # type: Dict[str, threading.Lock]
        self._entries = {}  # type: Dict[str, _Entry]

    @staticmethod
    def _key(store_path: Path):
        try:
            info = os.lstat(store_path / "graph.json")
        except OSError:
            return None
        if not stat_mod.S_ISREG(info.st_mode):
            return None
        return (info.st_mtime_ns, info.st_ctime_ns, info.st_size, info.st_ino)

    def get(self, ctx: ServeRequestContext) -> _Entry:
        store_path = store.store_dir(ctx.root, ctx.cfg)
        name = str(store_path)
        key = self._key(store_path)
        if key is None:  # no graph yet, or a symlink: let the store answer (and refuse)
            return _Entry(None, store.load(ctx.root, ctx.cfg))
        entry = self._entries.get(name)
        if entry is not None and entry.key == key:
            # Shared by every request: callers must treat entry.graph and entry.payload as read only.
            return entry
        with self._guard:
            lock = self._locks.setdefault(name, threading.Lock())
        with lock:
            entry = self._entries.get(name)
            if entry is not None and entry.key == key:
                return entry
            key = self._key(store_path) or key  # newest stat taken before the read
            entry = _Entry(key, store.load(ctx.root, ctx.cfg))
            self._entries[name] = entry
            return entry

    def forget(self, ctx: ServeRequestContext) -> None:
        self._entries.pop(str(store.store_dir(ctx.root, ctx.cfg)), None)


_CACHE = _GraphCache()


def _changed(ctx: ServeRequestContext, entry: _Entry) -> list:
    """``changed_originals``, reused while the graph, the seed settings and the origin files hold still."""
    stats = []
    for path in sorted({o.path for n in entry.graph.nodes.values() for o in n.origins}):
        try:
            info = os.lstat(ctx.root / path)
            stats.append((path, info.st_mtime_ns, info.st_ctime_ns, info.st_size, info.st_ino))
        except (OSError, ValueError):
            stats.append((path, None))
    key = (entry.key, json.dumps(ctx.cfg.get("story_graph.seed", {}), sort_keys=True, default=str),
           tuple(stats))
    held = entry.changed
    if entry.key is not None and held is not None and held[0] == key:
        return held[1]
    changed = story_graph_seed.changed_originals(ctx.root, ctx.cfg, graph=entry.graph)
    if entry.key is not None:
        entry.changed = (key, changed)
    return changed


# --------------------------------------------------------------------------- helpers

def _query(parsed: SplitResult, allowed: Tuple[str, ...]) -> Dict[str, str]:
    try:
        values = parse_qs(parsed.query, keep_blank_values=True, max_num_fields=8)
    except ValueError:
        raise _Refused(400, "malformed query string")
    out = {}
    for name, entries in values.items():
        if name not in allowed:
            raise _Refused(400, "unknown query parameter: " + name)
        if len(entries) != 1:
            raise _Refused(400, "query parameter " + name + " may appear only once")
        out[name] = entries[0]
    return out


def _clean_name(name: str) -> str:
    if (not name or name in (".", "..") or "/" in name or "\\" in name
            or "\x00" in name or any(ord(c) < 32 for c in name)
            or Path(name).name != name or len(name.encode("utf-8")) > MAX_NAME_BYTES):
        raise _Refused(400, "name must be a single file name")
    return name


def _load_node(ctx: ServeRequestContext, node_id: str):
    if not node_id:
        raise _Refused(400, "id is required")
    folder = _CACHE.get(ctx).folders.get(node_id)
    if folder is None:
        raise _Refused(404, "node " + repr(node_id) + " does not exist")
    return _FolderRef(node_id, folder)


def _confined_file(ctx: ServeRequestContext, node, folder: str, name: str) -> Path:
    """The regular file ``folder/name`` of ``node``, proven to resolve inside the node folder."""
    if folder not in CONTENT_FOLDERS:
        raise _Refused(400, "folder must be one of " + ", ".join(CONTENT_FOLDERS))
    _clean_name(name)
    if name.startswith(".tmp-"):
        raise _Refused(404, "no such file")
    node_path = store.node_dir(ctx.root, ctx.cfg, node)
    base = node_path / folder
    if base.is_symlink():
        raise _Refused(403, "content folder must not be a symlink")
    try:
        resolved = (base / name).resolve()
        inside = resolved.is_relative_to(node_path.resolve())
    except (RuntimeError, OSError):  # a symlink loop
        raise _Refused(403, "file cannot be resolved")
    if not inside:
        raise _Refused(403, "file is outside the node folder")
    if not resolved.is_file():
        raise _Refused(404, "no such file")
    return resolved


def _scrub(ctx: ServeRequestContext, text: str) -> str:
    """Show paths relative to the project root, never absolute ones."""
    for root in {str(ctx.root.resolve()), str(ctx.root), os.path.realpath(str(ctx.root))}:
        text = text.replace(root + os.sep, "").replace(root, ".")
    return text


def _store_error(ctx: ServeRequestContext, exc: store.StoryGraphError) -> None:
    message = _scrub(ctx, str(exc))
    if isinstance(exc, store.StoryGraphConflict):
        ctx.send_json(409, {"error": message})
        return
    problems = [message]
    marker = "story graph change refused: "
    if message.startswith(marker):
        problems = [p for p in message[len(marker):].split("; ") if p]
    ctx.send_json(400, {"error": message, "problems": problems})


def _thumb_px(ctx: ServeRequestContext) -> int:
    value = ctx.cfg.get("story_graph.thumb_px", DEFAULT_THUMB_PX)
    if isinstance(value, bool) or not isinstance(value, int) or not 16 <= value <= 512:
        return DEFAULT_THUMB_PX
    return value


def _save_unique(directory: Path, name: str, data: bytes) -> str:
    """Write ``data`` atomically to ``directory/name``, or ``stem-N.ext`` when taken."""
    fd, tmp = tempfile.mkstemp(dir=str(directory), prefix=".tmp-")
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fchmod(stream.fileno(), 0o644)
            os.fsync(stream.fileno())
        stem, suffix = os.path.splitext(name)
        for number in range(1, 10000):
            candidate = name if number == 1 else "{}-{}{}".format(stem, number, suffix)
            try:
                os.link(tmp, str(directory / candidate))  # fails rather than replacing
            except FileExistsError:
                continue
            return candidate
        raise _Refused(409, "too many files with that name")
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass


# --------------------------------------------------------------------------- GET routes

def _get_graph(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    _query(parsed, ())
    try:
        entry = _CACHE.get(ctx)
        body = {
            "graph": entry.payload,
            "summaries": story_graph_summaries.summaries_view(
                ctx.root, ctx.cfg, graph=entry.graph),
            "changed": _changed(ctx, entry),
            "thumb_px": _thumb_px(ctx),
            "csrfToken": ctx.csrf_token,
        }
    except (store.StoryGraphError, OSError, UnicodeError) as exc:
        logger.warning("story graph could not be loaded: %s", exc)
        ctx.send_json(500, {"error": _scrub(ctx, str(exc))})
        return
    ctx.send_json(200, body)


def _describe(path: Path, name: str, node_root: Path, budget: list,
              inline: bool = True) -> Optional[dict]:
    try:
        mtime = int(os.lstat(path).st_mtime)
    except OSError:
        return None
    try:
        link = os.path.islink(path)
        target = path.resolve() if link else path
        if link and not target.is_relative_to(node_root):
            return {"name": name, "kind": "other", "size": 0, "mtime": mtime}
        info = os.stat(target)
        if not target.is_file():
            return None
    except (RuntimeError, OSError):  # a symlink loop, or the file vanished
        if os.path.islink(path):
            return {"name": name, "kind": "other", "size": 0, "mtime": mtime}
        return None
    entry = {"name": name, "kind": _kind(name), "size": info.st_size, "mtime": mtime}
    if entry["kind"] != "text" or not inline:
        return entry
    if info.st_size > MAX_INLINE_TEXT or info.st_size > budget[0]:
        entry["too_large"] = True
        return entry
    try:
        with open(target, "rb") as stream:
            raw = stream.read(MAX_INLINE_TEXT + 1)
    except OSError:
        return entry
    if len(raw) > MAX_INLINE_TEXT or len(raw) > budget[0]:
        entry["too_large"] = True
        return entry
    try:
        entry["text"] = raw.decode("utf-8")
    except UnicodeDecodeError:
        entry["kind"] = "other"
    else:
        budget[0] -= len(raw)
    return entry


def _get_node(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    query = _query(parsed, ("id", "text"))
    if query.get("text", "0") != "0":
        raise _Refused(400, "text may only be 0")
    inline = "text" not in query
    node = _load_node(ctx, query.get("id", ""))
    node_path = store.node_dir(ctx.root, ctx.cfg, node)
    node_root = node_path.resolve()
    folders = {}
    budget = [MAX_NODE_TEXT]
    for folder in CONTENT_FOLDERS:
        entries = []
        base = node_path / folder
        if base.is_dir() and not base.is_symlink():
            for name in sorted(os.listdir(base)):
                if name.startswith(".tmp-"):
                    continue
                entry = _describe(base / name, name, node_root, budget, inline)
                if entry is not None:
                    entries.append(entry)
        folders[folder] = entries
    ctx.send_json(200, {"id": node.id, "folders": folders})


def _get_file(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    query = _query(parsed, ("id", "folder", "name"))
    node = _load_node(ctx, query.get("id", ""))
    path = _confined_file(ctx, node, query.get("folder", ""), query.get("name", ""))
    if path.stat().st_size > MAX_SERVED_BYTES:
        raise _Refused(413, "file is too large to serve")
    with open(path, "rb") as stream:
        data = stream.read(MAX_SERVED_BYTES + 1)
    if len(data) > MAX_SERVED_BYTES:
        raise _Refused(413, "file is too large to serve")
    ctx.send_bytes(200, data, _media_type(query["name"]))


def _get_thumb(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    query = _query(parsed, ("id", "name", "v"))
    # ``v`` only busts the browser cache of a replaced image; the server ignores it.
    if "v" in query and not (query["v"].isascii() and query["v"].isdigit() and len(query["v"]) <= 20):
        raise _Refused(400, "v must be digits only")
    node = _load_node(ctx, query.get("id", ""))
    path = _confined_file(ctx, node, "images", query.get("name", ""))
    info = path.stat()
    if info.st_size > story_graph_thumbs.MAX_SOURCE_BYTES:
        raise _Refused(404, "image is too large for a thumbnail")
    key = (str(path), info.st_mtime_ns, info.st_size)
    digest = _SHA_MEMO.get(key)
    if digest is None:
        data = path.read_bytes()
        if vizzer_images.image_media_type(data) is None:
            raise _Refused(404, "not a valid image")
        digest = hashlib.sha256(data).hexdigest()
        if len(_SHA_MEMO) > 4096:
            _SHA_MEMO.clear()
        _SHA_MEMO[key] = digest
    cache = store.store_dir(ctx.root, ctx.cfg) / THUMB_CACHE_NAME
    if cache.is_symlink():
        raise _Refused(403, "thumbnail cache must not be a symlink")
    target = cache / "{}-{}.png".format(digest, story_graph_thumbs.THUMB_EDGE)
    if target.is_file() and not target.is_symlink():
        ctx.send_bytes(200, target.read_bytes(), "image/png")
        return
    if _WORKER.request(key, path, cache) == "failed":
        raise _Refused(404, "no thumbnail can be made for this image")
    ctx.send_bytes(202, b"", "image/png")


# --------------------------------------------------------------------------- POST routes

def _body(ctx: ServeRequestContext, subject: str, fields: Tuple[str, ...],
          required: Tuple[str, ...]) -> dict:
    body = ctx.read_json(subject, 1024 * 1024)
    unknown = sorted(set(body) - set(fields))
    missing = [f for f in required if f not in body]
    if unknown or missing:
        field = (missing or unknown)[0]
        raise _Refused(400, subject + " request has unknown or missing field: " + field)
    return body


def _need_revision(body: dict) -> None:
    value = body["expected_revision"]
    if isinstance(value, bool) or not isinstance(value, int):
        raise _Refused(400, "expected_revision must be an integer")


def _post_apply(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    body = _body(ctx, "story graph change", ("expected_revision", "ops"),
                 ("expected_revision", "ops"))
    _need_revision(body)
    if not isinstance(body["ops"], list):
        raise _Refused(400, "ops must be a list")
    with ctx.mutation_guard():
        graph = store.apply(ctx.root, ctx.cfg, body["ops"], actor="owner",
                            expected_revision=body["expected_revision"])
        _CACHE.forget(ctx)
    ctx.send_json(200, {"graph": to_dict(graph)})


def _post_undo(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    body = _body(ctx, "story graph undo", ("expected_revision",), ("expected_revision",))
    _need_revision(body)
    with ctx.mutation_guard():
        graph = store.undo(ctx.root, ctx.cfg, actor="owner",
                           expected_revision=body["expected_revision"])
        _CACHE.forget(ctx)
    ctx.send_json(200, {"graph": to_dict(graph)})


def _post_pin(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    body = _body(ctx, "summary pin", ("id", "summary"), ("id", "summary"))
    if not isinstance(body["id"], str):
        raise _Refused(400, "id must be a string")
    with ctx.mutation_guard():
        story_graph_summaries.pin(ctx.root, ctx.cfg, body["id"], body["summary"])
    ctx.send_json(200, {"id": body["id"], "pinned": True})


def _post_pull(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    body = _body(ctx, "pull original", ("id", "file"), ("id", "file"))
    if not isinstance(body["id"], str) or not isinstance(body["file"], str):
        raise _Refused(400, "id and file must be strings")
    with ctx.mutation_guard():
        written = story_graph_seed.pull_original(ctx.root, ctx.cfg, body["id"], body["file"])
    if written is None:  # the original has not changed; nothing was copied
        ctx.send_json(200, {"file": None, "unchanged": True})
        return
    ctx.send_json(200, {"file": written.parent.name + "/" + written.name})


def _post_upload(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    query = _query(parsed, ("id", "name"))
    name = _clean_name(query.get("name", ""))
    if Path(name).suffix.lower() not in UPLOAD_SUFFIXES or name.startswith(".tmp-"):
        raise _Refused(400, "name must end in one of " + ", ".join(UPLOAD_SUFFIXES))
    node = _load_node(ctx, query.get("id", ""))
    node_path = store.node_dir(ctx.root, ctx.cfg, node)
    if not node_path.is_dir():
        raise _Refused(404, "node folder does not exist")
    data = ctx.read_body(MAX_UPLOAD_BYTES)
    if data is None:
        return  # read_body already answered 400/413
    detected = vizzer_images.image_media_type(data)
    if detected is None:
        raise _Refused(400, "upload is not a valid PNG, JPEG or WebP image")
    if _IMAGE_TYPES.get(Path(name).suffix.lower()) != detected:
        raise _Refused(400, "upload is " + detected + " but the name says " + Path(name).suffix)
    directory = node_path / "images"
    if directory.is_symlink():
        raise _Refused(403, "content folder must not be a symlink")
    with ctx.mutation_guard():
        try:
            if not directory.exists():
                directory.mkdir()
            if not directory.is_dir():
                raise _Refused(409, "images is not a folder")
            written = _save_unique(directory, name, data)
        except FileNotFoundError:
            raise _Refused(409, "node folder changed during the upload; nothing was saved")
    ctx.send_json(200, {"folder": "images", "name": written})


_GET_ROUTES = {
    PREFIX: _get_graph, PREFIX + "/node": _get_node,
    PREFIX + "/file": _get_file, PREFIX + "/thumb": _get_thumb,
}  # type: Dict[str, Callable]
_POST_ROUTES = {
    PREFIX + "/apply": _post_apply, PREFIX + "/undo": _post_undo,
    PREFIX + "/upload": _post_upload, PREFIX + "/pin-summary": _post_pin,
    PREFIX + "/pull-original": _post_pull,
}  # type: Dict[str, Callable]


class StoryGraphHttpExtension:
    """Story graph reads and owner-only writes under ``/api/story-graph``."""

    def get(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        handler = _GET_ROUTES.get(parsed.path)
        if handler is None:
            if parsed.path in _POST_ROUTES:
                if ctx.current_engine():
                    ctx.send_json(405, {"error": "POST required"})
                return True
            return False
        if not ctx.current_engine():
            return True
        return self._run(ctx, parsed, handler)

    def post(self, ctx: ServeRequestContext, parsed: SplitResult) -> bool:
        handler = _POST_ROUTES.get(parsed.path)
        if handler is None:
            if parsed.path in _GET_ROUTES:
                if ctx.current_engine():
                    ctx.send_json(405, {"error": "GET required"})
                return True
            return False
        if not ctx.current_engine():
            return True
        if not ctx.same_origin():
            ctx.send_json(403, {"error": "same-origin CSRF check failed"})
            return True
        return self._run(ctx, parsed, handler)

    @staticmethod
    def _run(ctx: ServeRequestContext, parsed: SplitResult, handler: Callable) -> bool:
        if not store.enabled(ctx.cfg):
            ctx.send_json(404, {"error": "story graph is not enabled"})
            return True
        try:
            handler(ctx, parsed)
        except _Refused as refused:
            ctx.send_json(refused.status, {"error": _scrub(ctx, refused.message)})
        except store.StoryGraphError as exc:
            _store_error(ctx, exc)
        except QuestionAnswerError as exc:
            ctx.send_json(400, {"error": _scrub(ctx, str(exc))})
        except (OSError, UnicodeError, RuntimeError) as exc:
            logger.warning("story graph request %s failed: %s", parsed.path, exc)
            ctx.send_json(500, {"error": _scrub(
                ctx, "story graph request failed: " + str(exc))})
        return True

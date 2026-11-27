"""Served routes for the story graph view (``/api/story-graph``).

Reads and owner-only writes go through ``story_graph_store``; this module only
parses requests, confines file access to a node's folder, and answers. Thumbnails
are made on one background worker thread, never inside a request.
"""
from __future__ import annotations

import hashlib
import logging
import os
import queue
import tempfile
import threading
from pathlib import Path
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
    """One daemon thread; a file identity is queued at most once while pending."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._queue = queue.Queue()  # type: queue.Queue
        self._pending = set()  # type: set
        self._failed = set()  # type: set
        self._thread = None  # type: Optional[threading.Thread]

    def request(self, key: tuple, image: Path, cache: Path) -> str:
        """Return ``"failed"``, ``"pending"`` or ``"queued"``."""
        with self._lock:
            if key in self._failed:
                return "failed"
            if key in self._pending:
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
                    if len(self._failed) > 4096:
                        self._failed.clear()
                    self._failed.add(key)


_WORKER = _ThumbWorker()
_SHA_MEMO = {}  # type: Dict[tuple, str]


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
    graph = store.load(ctx.root, ctx.cfg)
    node = graph.nodes.get(node_id)
    if node is None:
        raise _Refused(404, "node " + repr(node_id) + " does not exist")
    return node


def _confined_file(ctx: ServeRequestContext, node, folder: str, name: str) -> Path:
    """The regular file ``folder/name`` of ``node``, proven to resolve inside the node folder."""
    if folder not in CONTENT_FOLDERS:
        raise _Refused(400, "folder must be one of " + ", ".join(CONTENT_FOLDERS))
    _clean_name(name)
    node_path = store.node_dir(ctx.root, ctx.cfg, node)
    base = node_path / folder
    if base.is_symlink():
        raise _Refused(403, "content folder must not be a symlink")
    resolved = (base / name).resolve()
    if not resolved.is_relative_to(node_path.resolve()):
        raise _Refused(403, "file is outside the node folder")
    if not resolved.is_file():
        raise _Refused(404, "no such file")
    return resolved


def _store_error(ctx: ServeRequestContext, exc: store.StoryGraphError) -> None:
    message = str(exc)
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
        graph = store.load(ctx.root, ctx.cfg)
        body = {
            "graph": to_dict(graph),
            "summaries": story_graph_summaries.summaries_view(ctx.root, ctx.cfg),
            "changed": story_graph_seed.changed_originals(ctx.root, ctx.cfg),
            "thumb_px": _thumb_px(ctx),
        }
    except (store.StoryGraphError, OSError, UnicodeError) as exc:
        logger.warning("story graph could not be loaded: %s", exc)
        ctx.send_json(500, {"error": str(exc)})
        return
    ctx.send_json(200, body)


def _describe(path: Path, name: str, node_root: Path) -> Optional[dict]:
    try:
        link = os.path.islink(path)
        target = path.resolve() if link else path
        if link and not target.is_relative_to(node_root):
            return {"name": name, "kind": "other", "size": 0}
        info = os.stat(target)
    except OSError:
        return None
    if not target.is_file():
        return None
    entry = {"name": name, "kind": _kind(name), "size": info.st_size}
    if entry["kind"] != "text":
        return entry
    if info.st_size > MAX_INLINE_TEXT:
        entry["too_large"] = True
        return entry
    try:
        with open(target, "rb") as stream:
            raw = stream.read(MAX_INLINE_TEXT + 1)
    except OSError:
        return entry
    if len(raw) > MAX_INLINE_TEXT:
        entry["too_large"] = True
        return entry
    try:
        entry["text"] = raw.decode("utf-8")
    except UnicodeDecodeError:
        entry["kind"] = "other"
    return entry


def _get_node(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    query = _query(parsed, ("id",))
    node = _load_node(ctx, query.get("id", ""))
    node_path = store.node_dir(ctx.root, ctx.cfg, node)
    node_root = node_path.resolve()
    folders = {}
    for folder in CONTENT_FOLDERS:
        entries = []
        base = node_path / folder
        if base.is_dir() and not base.is_symlink():
            for name in sorted(os.listdir(base)):
                if name.startswith(".tmp-"):
                    continue
                entry = _describe(base / name, name, node_root)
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
    query = _query(parsed, ("id", "name"))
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


def _post_apply(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    body = _body(ctx, "story graph change", ("expected_revision", "ops"),
                 ("expected_revision", "ops"))
    if not isinstance(body["ops"], list):
        raise _Refused(400, "ops must be a list")
    with ctx.mutation_guard():
        graph = store.apply(ctx.root, ctx.cfg, body["ops"], actor="owner",
                            expected_revision=body["expected_revision"])
    ctx.send_json(200, {"graph": to_dict(graph)})


def _post_undo(ctx: ServeRequestContext, parsed: SplitResult) -> None:
    body = _body(ctx, "story graph undo", ("expected_revision",), ())
    with ctx.mutation_guard():
        graph = store.undo(ctx.root, ctx.cfg, actor="owner",
                           expected_revision=body.get("expected_revision"))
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
    if vizzer_images.image_media_type(data) is None:
        raise _Refused(400, "upload is not a valid PNG, JPEG or WebP image")
    directory = node_path / "images"
    if directory.is_symlink():
        raise _Refused(403, "content folder must not be a symlink")
    with ctx.mutation_guard():
        if not directory.exists():
            directory.mkdir()
        if not directory.is_dir():
            raise _Refused(409, "images is not a folder")
        written = _save_unique(directory, name, data)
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
            ctx.send_json(refused.status, {"error": refused.message})
        except store.StoryGraphError as exc:
            _store_error(ctx, exc)
        except QuestionAnswerError as exc:
            ctx.send_json(400, {"error": str(exc)})
        except (OSError, UnicodeError) as exc:
            logger.warning("story graph request %s failed: %s", parsed.path, exc)
            ctx.send_json(500, {"error": "story graph request failed: " + str(exc)})
        return True

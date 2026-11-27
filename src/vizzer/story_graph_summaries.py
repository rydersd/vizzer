"""Story graph summaries: text hashing, pending packet, validated write, pin, stale detection.

A summary is metadata beside the graph, never canon: it never changes a node's
``state``. ``<store>/summaries.json`` is written atomically while holding the
store's exclusive ``.lock`` (the same lock every graph change takes), and a file
that cannot be parsed is never overwritten.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import stat
from datetime import datetime, timezone
from pathlib import Path

from . import story_graph_store as store
from .story_graph_model import children
from .story_graph_store import StoryGraphError

log = logging.getLogger(__name__)

LONG_TEXT = 600
MAX_SUMMARY = 320
MAX_SENTENCES = 2
MAX_FILE_BYTES = 262144
SCHEMA = 1

_TEXT_FOLDERS = ("story", "script")
_PROMPT_FOLDER = "images"
_PROMPT_SUFFIXES = (".md", ".txt")
_ROLLUP_LEVELS = ("movement", "scene")
_ABBREVIATIONS = frozenset({
    "mr", "mrs", "ms", "dr", "st", "vs", "etc", "u.s", "e.g", "i.e", "inc", "ltd", "co",
    "lt", "capt", "gen", "col", "sgt", "mt", "jr", "sr", "no", "a.m", "p.m"})
_END_RE = re.compile(r"[.!?]+[\"')\]”’]*(?=\s|\Z)")
_WORD_BEFORE_RE = re.compile(r"([A-Za-z][A-Za-z.]*)\Z")


# --------------------------------------------------------------------------- text

def text_sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _read_text_file(path: Path):
    """The file's text, or None when it is not a plain UTF-8 file within the size cap."""
    try:
        if not stat.S_ISREG(os.lstat(path).st_mode):
            return None
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    except OSError:
        return None
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_FILE_BYTES:
            return None
        with os.fdopen(fd, "rb", closefd=False) as stream:
            raw = stream.read(MAX_FILE_BYTES + 1)
    except OSError:
        return None
    finally:
        os.close(fd)
    if len(raw) > MAX_FILE_BYTES:
        return None
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return None


def node_text(root, cfg, graph, node_id) -> str:
    """The node's own text: story/, script/, then prompt text in images/, files by name.

    Symlinks are never followed; a file over MAX_FILE_BYTES or not UTF-8 is skipped.
    """
    node = graph.nodes.get(node_id)
    if node is None:
        raise StoryGraphError(f"unknown node {node_id!r}")
    store.store_dir(root, cfg)
    try:
        base = store.node_dir(root, cfg, node)
    except StoryGraphError as exc:
        log.warning("node %s folder skipped: %s", node_id, exc)
        return ""
    pieces = []
    for folder in _TEXT_FOLDERS + (_PROMPT_FOLDER,):
        directory = base / folder
        if directory.is_symlink() or not directory.is_dir():
            continue
        try:
            names = sorted(os.listdir(directory))
        except OSError:
            continue
        for name in names:
            if folder == _PROMPT_FOLDER and not name.lower().endswith(_PROMPT_SUFFIXES):
                continue
            text = _read_text_file(directory / name)
            if text is not None and text.strip():
                pieces.append(text.strip())
    return "\n\n".join(pieces)


def sentence_count(text: str) -> int:
    """Sentences in ``text``; a stop after Mr, Mrs, Ms, Dr, St, vs, etc, U.S or a capital initial is not an end."""
    count = 0
    start = 0
    for match in _END_RE.finditer(text):
        if match.group().count(".") >= 2 or "\u2026" in match.group():
            following = text[match.end():].lstrip()
            if following[:1].islower():
                continue          # an ellipsis before a lowercase word is not an end
        if match.group().startswith(".") and match.group().count(".") == 1:
            word = _WORD_BEFORE_RE.search(text[:match.start()])
            if word:
                token = word.group(1)
                if token.lower() == "no" and not text[match.end():].lstrip()[:1].isdigit():
                    token = ""    # "No. 5" is an abbreviation; 'said "no." Then' is not
                if token.lower() in _ABBREVIATIONS or (len(token) == 1 and token.isupper()):
                    continue
        if text[start:match.start()].strip():
            count += 1
        start = match.end()
    if text[start:].strip():
        count += 1
    return count


# --------------------------------------------------------------------------- file

def _path(root, cfg) -> Path:
    return store.store_dir(root, cfg) / "summaries.json"


def _read(root, cfg) -> dict:
    path = _path(root, cfg)
    if path.is_symlink():
        raise StoryGraphError(f"{path} must not be a symlink")
    if not path.exists():
        return {"schema": SCHEMA, "summaries": {}}
    try:
        data = json.loads(path.read_bytes().decode("utf-8"))
    except (OSError, UnicodeDecodeError, ValueError) as exc:
        raise StoryGraphError(f"{path} is damaged and was left unchanged: {exc}") from exc
    if not isinstance(data, dict) or not isinstance(data.get("summaries"), dict):
        raise StoryGraphError(f"{path} is damaged and was left unchanged: "
                              "expected an object with a 'summaries' object")
    if data.get("schema") != SCHEMA:
        raise StoryGraphError(f"{path} has schema {data.get('schema')!r}; this version reads schema {SCHEMA}")
    for node_id, record in data["summaries"].items():
        if not isinstance(record, dict) or not isinstance(record.get("text"), str) \
                or not isinstance(record.get("text_sha256"), str):
            raise StoryGraphError(f"{path} is damaged and was left unchanged: "
                                  f"summary for {node_id!r} is malformed")
    return data


def _save(root, cfg, data: dict) -> None:
    raw = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    store._atomic_write(_path(root, cfg), raw)


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# --------------------------------------------------------------------------- analysis

def _plans(root, cfg, graph, summaries: dict) -> dict:
    """node_id -> (kind or None, text) for every node, by the roll-up rules."""
    plans = {}
    for node in graph.nodes.values():
        own = node_text(root, cfg, graph, node.id)
        kid_texts = [summaries[k.id]["text"] for k in children(graph, node.id)
                     if k.id in summaries]
        if kid_texts and (node.level in _ROLLUP_LEVELS or not own.strip()):
            plans[node.id] = ("rollup", "\n".join(kid_texts))
        elif len(own.strip()) > LONG_TEXT:
            plans[node.id] = ("text", own)
        else:
            plans[node.id] = (None, own)
    return plans


def _walk(graph):
    """Nodes in reading order (depth first); unreachable nodes follow."""
    seen, order = set(), []

    def visit(node):
        if node.id in seen:
            return
        seen.add(node.id)
        order.append(node)
        for kid in children(graph, node.id):
            visit(kid)

    for top in children(graph, None):
        visit(top)
    for node in sorted(graph.nodes.values(), key=lambda n: n.id):
        visit(node)
    return order


# --------------------------------------------------------------------------- public

def pending(root, cfg) -> list:
    graph = store.load(root, cfg)
    if not graph.nodes:
        return []
    summaries = _read(root, cfg)["summaries"]
    plans = _plans(root, cfg, graph, summaries)
    out = []
    for node in _walk(graph):
        kind, text = plans[node.id]
        stored = summaries.get(node.id)
        if kind is None or (stored and stored.get("pinned")):
            continue
        digest = text_sha256(text)
        if stored and stored["text_sha256"] == digest:
            continue
        out.append({"node_id": node.id, "level": node.level, "title": node.title,
                    "kind": kind, "text_sha256": digest, "text": text})
    return out


def _encodable(value) -> bool:
    try:
        value.encode("utf-8")
    except UnicodeEncodeError:
        return False
    return True


def _check(record, graph, plans, summaries):
    """None when the record is valid, else the reason it is rejected."""
    if not isinstance(record, dict):
        return "record is not an object"
    node_id = record.get("node_id")
    if not isinstance(node_id, str) or node_id not in graph.nodes:
        return f"node {node_id!r} does not exist"
    stored = summaries.get(node_id)
    if stored and stored.get("pinned"):
        return "node has a pinned summary"
    summary = record.get("summary")
    if not isinstance(summary, str) or not summary.strip():
        return "summary is empty"
    summary = summary.strip()
    if not _encodable(summary) or not _encodable(record.get("model") or "") \
            or not _encodable(str(record.get("text_sha256"))):
        return "summary or model is not valid UTF-8"
    if len(summary) > MAX_SUMMARY:
        return f"summary is {len(summary)} characters; the limit is {MAX_SUMMARY}"
    sentences = sentence_count(summary)
    if sentences > MAX_SENTENCES:
        return f"summary has {sentences} sentences; the limit is {MAX_SENTENCES}"
    kind, text = plans[node_id]
    if kind is None:
        return "node has no text that needs a summary"
    if record.get("text_sha256") != text_sha256(text):
        return "text_sha256 no longer matches the node's current text"
    return None


def write(root, cfg, records) -> list:
    """Store every valid record; return ``[{"node_id", "reason"}]`` for each rejected one."""
    records = list(records)
    rejected = []
    if not store.store_dir(root, cfg).exists():
        return [{"node_id": r.get("node_id") if isinstance(r, dict) else None,
                 "reason": "story graph store does not exist"} for r in records]
    with store._locked(store.store_dir(root, cfg)):
        graph = store.load(root, cfg)
        data = _read(root, cfg)
        summaries = data["summaries"]
        plans = _plans(root, cfg, graph, summaries)
        stored_any = False
        seen = set()
        for record in records:
            reason = _check(record, graph, plans, summaries)
            if not reason and record["node_id"] in seen:
                reason = "duplicate node in this batch"
            if not reason:
                seen.add(record["node_id"])
            if reason:
                rejected.append({"node_id": record.get("node_id") if isinstance(record, dict) else None,
                                 "reason": reason})
                continue
            model = record.get("model")
            entry = dict(summaries.get(record["node_id"]) or {})
            entry.update({"text": record["summary"].strip(), "text_sha256": record["text_sha256"],
                          "at": _now(), "model": model if isinstance(model, str) else "",
                          "pinned": False, "kind": plans[record["node_id"]][0]})
            summaries[record["node_id"]] = entry
            stored_any = True
        if stored_any:
            _save(root, cfg, data)
    return rejected


def pin(root, cfg, node_id: str, summary: str) -> None:
    """Owner path: store a hand-typed summary that is never regenerated or marked stale."""
    if not isinstance(summary, str) or not summary.strip():
        raise StoryGraphError("summary is empty")
    summary = summary.strip()
    if not _encodable(summary):
        raise StoryGraphError("summary is not valid UTF-8")
    if len(summary) > MAX_SUMMARY:
        raise StoryGraphError(f"summary is {len(summary)} characters; the limit is {MAX_SUMMARY}")
    if not store.store_dir(root, cfg).exists():
        raise StoryGraphError(f"node {node_id!r} does not exist")
    with store._locked(store.store_dir(root, cfg)):
        graph = store.load(root, cfg)
        if node_id not in graph.nodes:
            raise StoryGraphError(f"node {node_id!r} does not exist")
        data = _read(root, cfg)
        entry = dict(data["summaries"].get(node_id) or {})
        plan = _plans(root, cfg, graph, data["summaries"])[node_id]
        entry.update({"text": summary, "text_sha256": text_sha256(plan[1]), "at": _now(),
                      "model": "owner", "pinned": True, "kind": plan[0] or "text"})
        data["summaries"][node_id] = entry
        _save(root, cfg, data)


def summaries_view(root, cfg, graph=None) -> dict:
    """node_id -> {"text", "stale", "pinned", "kind"} for nodes still in the graph.

    ``graph`` is an already loaded graph the caller guarantees is current (read only).
    """
    if graph is None:
        graph = store.load(root, cfg)
    summaries = _read(root, cfg)["summaries"]
    if not summaries:
        return {}
    plans = _plans(root, cfg, graph, summaries)
    view = {}
    for node_id, record in summaries.items():
        if node_id not in graph.nodes:
            continue
        pinned = bool(record.get("pinned"))
        stale = not pinned and record["text_sha256"] != text_sha256(plans[node_id][1])
        view[node_id] = {"text": record["text"], "stale": stale, "pinned": pinned,
                         "kind": record.get("kind", "text")}
    return view

"""Keep a project's written testing page true between two refreshes."""
from __future__ import annotations

import json
from pathlib import Path
import sys
import threading

from .config import Config
from .hub_registry import atomic_write
from .model import Graph
from .render import render_all
from .review_service import review_paths
from .test_results import RECORD

GRAPH = Path("vizzer/vizzer-graph.json")
ATTEMPTS = 3
_lock = threading.Lock()
_written = {}


def _identity(path):
    try:
        info = path.stat()
    except (FileNotFoundError, NotADirectoryError):
        return None
    return info.st_mtime_ns, info.st_size, info.st_ino


def records(cfg, root):
    """What a verdict or new results change, to see whether one arrived while a refresh was working."""
    paths = review_paths(cfg, root)
    return tuple((path, _identity(path)) for path in (
        root / RECORD, *sorted(paths.plans.glob("*.json")), *sorted(paths.runs.glob("*/*.json"))))


def _inputs(cfg, root):
    return _identity(root / GRAPH), records(cfg, root)


def rewrite(root: Path) -> bool:
    """Write the testing page again from the current records. True if this call wrote it."""
    root = Path(root).resolve()
    cfg = Config.load(root)
    page = (root / str(cfg.get("render.output_dir", "vizzer/views")) / "testing.html").resolve()
    # A project that was never refreshed gets its first page from a refresh, not from a verdict.
    if not page.is_relative_to(root) or not page.is_file():
        return False
    with _lock:
        for _ in range(ATTEMPTS):
            inputs = _inputs(cfg, root)
            if _written.get(page) == (inputs, _identity(page)):
                return False
            graph = Graph.from_dict(json.loads((root / GRAPH).read_text(encoding="utf-8")))
            text = render_all(graph, cfg, root, only={"testing"})["testing.html"]
            # A refresh or another record that finished meanwhile must not be replaced by older facts.
            if _inputs(cfg, root) == inputs:
                atomic_write(page, text.encode("utf-8"))
                _written[page] = inputs, _identity(page)
                return True
    raise OSError("the records changed while the testing page was written")


def try_rewrite(root: Path, command: str) -> None:
    """The record itself is already saved; the next refresh repairs a page that fails here."""
    try:
        rewrite(root)
    except Exception as error:
        print(f"{command}: recorded, but the testing page was not updated: {error}", file=sys.stderr)


def rewrite_later(root: Path) -> None:
    """Beside the answer to the browser: a large project takes about a second."""
    # A server that is stopped right after the verdict finishes the page first.
    worker = threading.Thread(target=try_rewrite, args=(root, "serve"), name="vizzer-testing-page", daemon=False)
    try:
        worker.start()
    except RuntimeError as error:
        print(f"serve: recorded, but the testing page was not updated: {error}", file=sys.stderr)

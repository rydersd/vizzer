"""Offline shell for the served story graph view (``/api/story-graph``)."""
from __future__ import annotations

import html
import json
import re
from importlib.resources import files
from pathlib import Path

from ..config import Config
from ..story_graph_store import enabled

ASSET_DIR = "story_graph_assets"
OUTPUT_NAME = "story-graph.html"
_SLOT = re.compile(r"__([A-Z][A-Z_]*[A-Z])__")


def _asset(name: str) -> str:
    return (files(__package__) / ASSET_DIR / name).read_text(encoding="utf-8")


def _shared_tokens() -> str:
    return (files(__package__) / "constellation" / "tokens.css").read_text(
        encoding="utf-8"
    )


def _json_for_script(value: object) -> str:
    return (
        json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        .replace("<", "\\u003c")
        .replace(" ", "\\u2028")
        .replace(" ", "\\u2029")
    )


def _html_text(value: str) -> str:
    return html.escape(value.replace(" ", " ").replace(" ", " "))


def render(cfg: Config, root: Path) -> dict[str, str]:
    """Return ``{}`` when the story graph is not configured, else the one page.

    The page carries no graph data: ``boot.js`` reads it from the served routes.
    """
    if not enabled(cfg):
        return {}
    title = str(cfg.get("project.name", "project"))
    values = {
        "TITLE": _html_text(title),
        "DATA": _json_for_script({"title": title, "api": "/api/story-graph"}),
        "VIZZER_TOKENS": _shared_tokens(),
        "APP_CSS": _asset("app.css"),
        "LAYOUT_JS": _asset("layout.js"),
        "EDIT_JS": _asset("edit.js"),
        "SIDEBAR_JS": _asset("sidebar.js"),
        "KEYS_JS": _asset("keys.js"),
        "CANVAS_JS": _asset("canvas.js"),
        "BOOT_JS": _asset("boot.js"),
    }
    shell = _asset("shell.html")
    # One pass over the shell only: substituted content is never rescanned for slots.
    unknown = sorted(set(_SLOT.findall(shell)) - set(values))
    if unknown:
        raise RuntimeError(f"story graph shell has unresolved slots: {unknown}")
    page = _SLOT.sub(lambda match: values[match.group(1)], shell)
    return {OUTPUT_NAME: page}

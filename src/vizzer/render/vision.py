"""Read-only HTML view of the configured project vision."""
from __future__ import annotations

from html import escape
from importlib.resources import files
import json
from pathlib import Path
import re

from ..config import Config
from ..model import Graph
from ..vision import load_vision


def render_legacy(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    """Render the legacy page; the migration Story removes it after parity passes."""
    del graph
    vision, _ = load_vision(cfg, root)
    if vision is None:
        return {}

    def escaped(value: str) -> str:
        return escape(value, quote=True)

    parts = [
        "<!doctype html>",
        '<html lang="en"><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        "<title>Project vision</title>",
        "<style>body{max-width:860px;margin:48px auto;padding:0 24px;"
        "background:#0b0d13;color:#e7e9ef;font:16px/1.6 system-ui,sans-serif}"
        "h1{font-size:30px}h2{margin-top:32px;font-size:21px}"
        "li{margin:8px 0}code{color:#b5f9ba}</style></head><body>",
        "<h1>Project vision</h1>",
        "<h2>Intent</h2>",
        f"<p>{escaped(vision.intent)}</p>",
        "<h2>Users and workflows</h2><ul>",
    ]
    parts.extend(f"<li>{escaped(user)}</li>" for user in vision.users)
    parts.append("</ul>")
    for section, heading in (
        ("pillars", "Pillars"),
        ("anti-patterns", "Anti-patterns"),
        ("non-goals", "Non-goals"),
    ):
        parts.extend([f"<h2>{heading}</h2>", "<ul>"])
        parts.extend(
            f"<li><code>{escaped(clause.id)}</code> {escaped(clause.text)}</li>"
            for clause in vision.clauses(section)
        )
        parts.append("</ul>")
    parts.append("</body></html>\n")
    return {"vision.html": "".join(parts)}


def _script_safe(value: str) -> str:
    value = re.sub(r"</script", r"<\\/script", value, flags=re.IGNORECASE)
    return value.replace("<!--", "\\u003c!--")


def _style_safe(value: str) -> str:
    return re.sub(r"</style", r"<\\/style", value, flags=re.IGNORECASE)


def render(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    del graph
    vision, _ = load_vision(cfg, root)
    if vision is None:
        return {}

    props = {
        "intent": vision.intent,
        "users": vision.users,
        "sections": [
            {
                "key": section,
                "heading": heading,
                "clauses": [
                    {"id": clause.id, "text": clause.text}
                    for clause in vision.clauses(section)
                ],
            }
            for section, heading in (
                ("pillars", "Pillars"),
                ("anti-patterns", "Anti-patterns"),
                ("non-goals", "Non-goals"),
            )
        ],
    }
    frontend = files(__package__) / "web"
    stylesheet = _style_safe(
        (frontend / "vision.css").read_text(encoding="utf-8")
    )
    script = _script_safe(
        (frontend / "vision.js").read_text(encoding="utf-8")
    )
    serialized = _script_safe(json.dumps(
        props, ensure_ascii=False, separators=(",", ":"),
    ))
    page = "".join([
        "<!doctype html>",
        '<html lang="en" data-vizzer-view="vision"><head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        "<title>Project vision</title>",
        f"<style>{stylesheet}</style>",
        "</head><body>",
        '<div id="vizzer-root"></div>',
        f'<script id="vizzer-props" type="application/json">{serialized}</script>',
        f"<script>{script}</script>",
        "</body></html>\n",
    ])
    return {"vision.html": page}

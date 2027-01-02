"""Renderer registry and orchestration."""
from __future__ import annotations

import importlib
import html
import re
from importlib.resources import files
from pathlib import Path

from ..config import Config
from ..model import Graph
from .type_scale import scale_page


# Values are relative module names so importing this package does not require
# every renderer to exist during the staged build. Dict insertion order is the
# canonical output order.
RENDERERS = {
    "radar": "radar",
    "roadmap": "roadmap",
    "feature_index": "feature_index",
    "lanes": "lanes",
    "dashboard": "dashboard",
    "velocity": "velocity",
    "analytics": "analytics",
    "awaiting_owner": "awaiting_owner",
    "decision_journal": "decision_journal",
    "discussion_queue": "discussion_queue",
    "completion_sheet": "completion_sheet",
    "ledger_table": "ledger_table",
    "agent_ops": "agent_ops",
    "story_comments": "story_comments",
    "story_map": "story_map",
    "release-guide": "release_guide",
    "testing": "testing",
    "vision": "vision",
    "copy": "copy_view",
    "feedback": "feedback",
    "proposal_queue": "proposal_queue",
    "manifest": "manifest",
    "developer_flow": "developer_flow",
    "constellation": "constellation",
}


def view_title(cfg: Config, view: str | None = None) -> str:
    """Return an escaped, project-scoped browser title for a rendered view."""
    project = html.escape(str(cfg.get("project.name", "project")), quote=False)
    if view is None:
        configured = cfg.get("render.title", "")
        view = configured.strip() if isinstance(configured, str) else ""
    if not view:
        return f"viz-{project}"
    return f"viz-{project} · {html.escape(view, quote=False)}"


def _existing_view_name(page: str, filename: str) -> str:
    """Keep a page's human view name while replacing its browser chrome."""
    if filename == "developer-flow.html":
        return "Developer flow"
    if filename == "evolution.html":
        return "progress pathing"
    match = re.search(r"<title>([^<]*)</title>", page)
    if not match:
        return ""
    name = html.unescape(match.group(1)).strip()
    return re.sub(r"^Vizzer(?:\s*[—-]\s*|\s+)", "", name, flags=re.IGNORECASE)


def _with_view_titles(output: dict[str, str], cfg: Config) -> dict[str, str]:
    """Apply the shared title format to every rendered HTML document."""
    titled = dict(output)
    for filename, page in output.items():
        if not filename.endswith(".html") or "<title>" not in page:
            continue
        view = None if filename == "constellation.html" else _existing_view_name(page, filename)
        element = f"<title>{view_title(cfg, view)}</title>"
        # A callable keeps backslashes in project names literal.
        titled[filename] = re.sub(r"<title>[^<]*</title>", lambda _match: element, page, count=1)
    return titled


def render_all(
    graph: Graph,
    cfg: Config,
    root: Path,
    only: set[str] | None = None,
) -> dict[str, str]:
    """Render selected views and return output filenames mapped to contents."""
    selected = set(RENDERERS) if only is None else set(only)
    unknown = selected.difference(RENDERERS)
    if unknown:
        names = ", ".join(sorted(unknown))
        raise ValueError(f"unknown renderer(s): {names}")

    output: dict[str, str] = {}
    for name, module_name in RENDERERS.items():
        if name not in selected:
            continue
        module = importlib.import_module(f".{module_name}", __name__)
        output.update(module.render(graph, cfg, root))
    if "constellation" in selected:
        frontend = files(__package__) / "constellation"
        output["evolution.html"] = (frontend / "evolution.html").read_text(encoding="utf-8")
        assets = frontend / "third-party"
        for name in ("milkdown.js", "milkdown.css", "THIRD-PARTY-NOTICES.txt", "about.html"):
            output[name] = (assets / name).read_text(encoding="utf-8")
    titled = _with_view_titles(output, cfg)
    return {name: scale_page(page, has_control=name == "constellation.html") if name.endswith(".html") else page
            for name, page in titled.items()}

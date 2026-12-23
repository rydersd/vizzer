"""Optional offline renderer for the normalized developer-object graph."""
from __future__ import annotations

import html
import json
from importlib.resources import files
from pathlib import Path
import re
from typing import Optional

from ..config import Config
from ..developer_graph import from_work_graph, index_from_work_graph
from ..developer_query import DeveloperGraphIndex
from ..model import Graph
from ..story_sidebar import object_detail_provider, object_detail_providers


ASSET_DIR = "developer_flow_assets"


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
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def _page_data(
    graph: Graph, cfg: Config, root: Path,
) -> Optional[dict[str, object]]:
    """Build the shared legacy/React payload without reading optional assets."""
    if not bool(cfg.get("developer_flow.enabled", False)):
        return None
    restart_stable_origin = bool(cfg.get("server.port", 0))
    configured_cap = cfg.get("developer_flow.materialization_cap", 1_200)
    cap = (
        configured_cap
        if isinstance(configured_cap, int) and not isinstance(configured_cap, bool)
        else 1_200
    )
    cap = max(100, min(cap, 5_000))
    if len(graph.items) > cap:
        detail_provider, detail_identity_provider = object_detail_providers(root)
        indexed_data, indexed_detail_provider = index_from_work_graph(
            graph,
            cfg,
            detail_provider=detail_provider,
            detail_identity_provider=detail_identity_provider,
        )
        initial = DeveloperGraphIndex(
            indexed_data,
            assume_validated=True,
            detail_provider=indexed_detail_provider,
        ).query({
            "schema": 1,
            "scope": {"kind": "overview"},
            "page": {"limit": cap},
        })
        data = {
            **indexed_data,
            "objects": initial["objects"],
            "relations": initial["relations"],
            "groups": initial["groups"],
            "summaries": initial["summaries"],
            "page": initial["page"],
            "queryScope": initial["scope"],
            "delivery": {
                "mode": "served",
                "endpoint": "/api/developer-flow",
                "snapshot": initial["snapshot"],
                "restartStableOrigin": restart_stable_origin,
            },
        }
    else:
        full_data = from_work_graph(
            graph, cfg, detail_provider=object_detail_provider(root)
        )
        data = {
            **full_data,
            "summaries": [],
            "delivery": {
                "mode": "embedded",
                "restartStableOrigin": restart_stable_origin,
            },
        }
    return data


def render_legacy(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    """Render the React 18 page retained as the screenshot-parity oracle."""
    data = _page_data(graph, cfg, root)
    if data is None:
        return {}
    shell = _asset("shell.html")
    page = (
        shell.replace("__TITLE__", html.escape(str(data["title"])))
        .replace("__DATA__", _json_for_script(data))
        .replace("__VIZZER_TOKENS__", _shared_tokens())
        .replace("__APP_CSS__", _asset("app.css"))
        .replace("__APP_JS__", _asset("app.js"))
    )
    unresolved = [
        token for token in (
            "__TITLE__", "__DATA__", "__VIZZER_TOKENS__", "__APP_CSS__", "__APP_JS__",
        )
        if token in page
    ]
    if unresolved:
        raise RuntimeError(f"developer flow shell has unresolved slots: {unresolved}")
    return {"developer-flow.html": page}


def _style_safe(value: str) -> str:
    return re.sub(r"</style", r"<\/style", value, flags=re.IGNORECASE)


def _script_safe(value: str) -> str:
    value = re.sub(r"</script", r"<\/script", value, flags=re.IGNORECASE)
    return value.replace("<!--", "\\u003c!--")


def render(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    """Render the React-platform page with an inline payload and bundles."""
    data = _page_data(graph, cfg, root)
    if data is None:
        return {}

    frontend = files(__package__) / "web"
    stylesheet = _style_safe(
        (frontend / "developer-flow.css").read_text(encoding="utf-8")
    )
    shared_tokens = _style_safe(_shared_tokens())
    script = _script_safe(
        (frontend / "developer-flow.js").read_text(encoding="utf-8")
    )
    serialized = _json_for_script(data)
    page = "".join([
        "<!doctype html>",
        '<html lang="en" data-vizzer-view="developer-flow"><head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<meta name="color-scheme" content="light dark">',
        f"<title>{html.escape(str(data['title']))} · Developer flow</title>",
        f"<style>{shared_tokens}\n{stylesheet}</style>",
        "</head><body>",
        '<div id="vizzer-root"><p class="boot">Preparing developer graph…</p></div>',
        f'<script id="vizzer-props" type="application/json">{serialized}</script>',
        f"<script>{script}</script>",
        "</body></html>\n",
    ])
    return {"developer-flow.html": page}

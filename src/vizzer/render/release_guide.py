"""Static owner-facing release guide."""
from __future__ import annotations

from html import escape
from importlib.resources import files
import json
from pathlib import Path
import re

from ..config import Config
from ..model import Graph
from ..release_guide import build_release_guide


def render_legacy(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    """Render the legacy page; kept until the migration Story removes it."""
    if not cfg.get("render.releases", []):
        return {}
    esc = lambda value: escape(str(value), quote=True)
    release_sections = []
    for release in build_release_guide(graph, cfg, root)["releases"]:
        groups = []
        for group in release["groups"]:
            stage = group["stage"]
            stage_heading = f"<h3>{esc(stage['title'])}</h3>" if stage is not None else ""
            capabilities = []
            for capability in group["capabilities"]:
                items = []
                for item in capability["items"]:
                    checks = "".join(f"<li>{esc(check)}</li>" for check in item["check"])
                    if item["testable"]:
                        detail = (f"<p>Testable now · {esc(item['where'])} · "
                                  f"<a href=\"{esc(item['reviewLink'])}\">Open in Reviews</a></p>")
                    else:
                        detail = f"<p>Waits on: {esc(item['waitsOn'])}</p>"
                    items.append(f"<li><b>{esc(item['title'])}</b> <span>{esc(item['status'])}</span>"
                                 f"{detail}<ul>{checks}</ul></li>")
                capabilities.append(f"<section><h4>{esc(capability['title'])} "
                                    f"<span>{esc(capability['status'])}</span></h4><ul>"
                                    f"{''.join(items)}</ul></section>")
            groups.append(f"{stage_heading}{''.join(capabilities)}")
        target = f"<p>{esc(release['target'])}</p>" if release["target"] is not None else ""
        readiness = ""
        if "readiness" in release:
            titles = {stage["id"]: stage["title"] for stage in release["readiness"]["stages"]}
            blocked = []
            for stage in release["readiness"]["stages"]:
                if stage["ready"]:
                    continue
                unmet = "".join(f"<li>{esc(text)}</li>" for text in stage["unmet"])
                waiting = ""
                if stage["waitingOn"] is not None:
                    waiting = f"<p>waiting on {esc(titles[stage['waitingOn']])}</p>"
                blocked.append(
                    f"<li><b>{esc(stage['title'])}</b> — not ready yet<ul>{unmet}</ul>{waiting}</li>"
                )
            if blocked:
                readiness = f"<aside class=\"readiness\"><h3>Journey readiness</h3><ul>{''.join(blocked)}</ul></aside>"
        release_sections.append(
            f"<section><h2>{esc(release['id'])}</h2>{target}{readiness}{''.join(groups)}</section>"
        )
    frontend = files(__package__)
    tokens = _style_safe((frontend / "constellation" / "tokens.css").read_text(encoding="utf-8"))
    page = (
        "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        "<title>Release guide</title>"
        f"<style>{tokens}{_legacy_style()}</style>"
        f"<main><h1>Release guide</h1>{''.join(release_sections)}</main>"
    )
    return {"release-guide.html": page}


def _script_safe(value: str) -> str:
    value = re.sub(r"</script", r"<\\/script", value, flags=re.IGNORECASE)
    return value.replace("<!--", "\\u003c!--")


def _style_safe(value: str) -> str:
    return re.sub(r"</style", r"<\\/style", value, flags=re.IGNORECASE)


def _legacy_style() -> str:
    return (
        "body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}"
        "main{padding:24px;max-width:1100px;margin:auto}"
        "section{margin:24px 0;padding:16px;background:var(--panel);border:1px solid var(--line)}"
        "h2,h3,h4{margin:0 0 10px}h3{color:var(--mut)}h4 span,span,p{color:var(--mut)}"
        ".readiness{border-left:3px solid var(--line);padding-left:12px}.readiness p{margin:6px 0 0}"
        "ul{padding-left:22px}li+li{margin-top:10px}a{color:var(--active)}"
    )


def render(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    """Render the prebuilt React view with script-safe release-guide data."""
    if not cfg.get("render.releases", []):
        return {}
    frontend = files(__package__) / "web"
    stylesheet = _style_safe((frontend / "release-guide.css").read_text(encoding="utf-8"))
    script = _script_safe((frontend / "release-guide.js").read_text(encoding="utf-8"))
    guide = build_release_guide(graph, cfg, root)
    for release in guide["releases"]:
        for stage in release.get("readiness", {}).get("stages", []):
            if not stage["ready"]:
                # The wording travels in the data so pages without stage gates never carry it.
                stage["label"] = "not ready yet"
    serialized = _script_safe(json.dumps(guide, ensure_ascii=False, separators=(",", ":")))
    page = "".join([
        "<!doctype html>",
        '<html lang="en" data-vizzer-view="release-guide"><head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        "<title>Release guide</title>",
        f"<style>{stylesheet}</style>",
        "</head><body>",
        '<div id="vizzer-root"></div>',
        f'<script id="vizzer-props" type="application/json">{serialized}</script>',
        f"<script>{script}</script>",
        "</body></html>\n",
    ])
    return {"release-guide.html": page}

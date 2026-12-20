"""Static owner-facing release guide."""
from __future__ import annotations

import html
from pathlib import Path

from ..config import Config
from ..model import Graph
from ..release_guide import build_release_guide


def render(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    """Render releases only when the project declares release lanes."""
    if not cfg.get("render.releases", []):
        return {}
    esc = lambda value: html.escape(str(value), quote=True)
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
                    check_list = f"<ul>{checks}</ul>"
                    if item["testable"]:
                        detail = (f"<p>Testable now · {esc(item['where'])} · "
                                  f"<a href=\"{esc(item['reviewLink'])}\">Open in Reviews</a></p>")
                    else:
                        detail = f"<p>Waits on: {esc(item['waitsOn'])}</p>"
                    items.append(f"<li><b>{esc(item['title'])}</b> <span>{esc(item['status'])}</span>"
                                 f"{detail}{check_list}</li>")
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
    page = (
        "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\">"
        "<title>Release guide</title><style>body{margin:0;background:#10141c;color:#edf0f7;"
        "font:16px/1.5 system-ui}main{padding:24px;max-width:1100px;margin:auto}"
        "section{margin:24px 0;padding:16px;background:#18202c;border:1px solid #364053}"
        "h2,h3,h4{margin:0 0 10px}h3{color:#b1bdd0}h4 span,span,p{color:#b1bdd0}"
        ".readiness{border-left:3px solid #65799a;padding-left:12px}.readiness p{margin:6px 0 0}"
        "ul{padding-left:22px}li+li{margin-top:10px}a{color:#9ed0ff}</style>"
        f"<main><h1>Release guide</h1>{''.join(release_sections)}</main>"
    )
    return {"release-guide.html": page}

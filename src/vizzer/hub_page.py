"""The intentionally quiet, local-only Vizzer hub page."""
from __future__ import annotations

import base64
import hashlib
import json


def _nonce(token: str) -> str:
    return base64.b64encode(hashlib.sha256(token.encode("utf-8")).digest()).decode("ascii")


def render_page(csrf_token: str) -> str:
    """Return the self-contained hub page; project data arrives through its API."""
    nonce = _nonce(csrf_token)
    token = json.dumps(csrf_token)
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vizzer hub</title>
<style nonce="{nonce}">
:root{{--bg:#10112e;--bg2:#191b3c;--ink:#f2f4ff;--mut:#b6bfdf;--line:#747eaa;--active:#90caff;--ready:#a0e2b0;--buggap:#ffb1a5;--accent:#f0cf8e;color-scheme:dark;font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}}
@media(prefers-color-scheme:light){{:root{{--bg:#e3e9f6;--bg2:#eef3fb;--ink:#18223e;--mut:#465578;--line:#737f9b;--active:#164f85;--ready:#205d3a;--buggap:#8c303b;--accent:#72501c;color-scheme:light}}}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink)}}main{{max-width:1080px;margin:0 auto;padding:48px 24px}}h1{{font-size:1.1rem;font-weight:600;letter-spacing:.02em;margin:0 0 32px}}#projects{{list-style:none;margin:0;padding:0}}.project{{display:grid;grid-template-columns:minmax(10rem,1.3fr) 5rem 6rem 6rem 4rem minmax(12rem,1.6fr);gap:12px;align-items:center;border-bottom:1px solid var(--line);padding:14px 0}}a,button{{color:var(--active);font:inherit;text-align:left}}button{{appearance:none;background:none;border:0;padding:11px 0;min-height:44px;cursor:pointer;text-decoration:underline}}a{{display:inline-block;padding:11px 0;min-height:44px}}button:focus-visible,a:focus-visible{{outline:2px solid var(--accent);outline-offset:3px}}.meta{{color:var(--mut);font-size:.84rem}}.folder{{min-width:0;overflow-wrap:anywhere}}.state-running{{color:var(--ready)}}.state-failed,.state-missing{{color:var(--buggap)}}.error{{grid-column:1/-1;color:var(--buggap);font-size:.9rem}}.empty{{color:var(--mut);padding:20px 0}}code{{font:inherit;color:var(--ink)}}@media(max-width:720px){{main{{padding:28px 18px}}.project{{grid-template-columns:1fr 1fr;gap:4px 16px}}.folder,.error{{grid-column:1/-1}}}}
</style></head><body><main><h1>Vizzer hub</h1><ul id="projects"></ul></main>
<script nonce="{nonce}">
(() => {{
  const csrf = {token};
  const list = document.getElementById("projects");
  let rows = [];
  let opening = new Set();
  let drawn = "";
  const relative = value => {{
    if (!value) return "not refreshed";
    const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000));
    if (seconds < 60) return "just now";
    if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
    if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
    return Math.floor(seconds / 86400) + "d ago";
  }};
  const field = (text, className) => {{ const span = document.createElement("span"); span.className = className || "meta"; span.textContent = text; return span; }};
  function draw() {{
    // Redraw only what changed, so a poll never replaces a link mid-click.
    const next = JSON.stringify([rows, [...opening], rows.map(row => relative(row.lastRefreshed))]);
    if (next === drawn) return;
    drawn = next;
    const focused = document.activeElement && document.activeElement.dataset.projectId;
    list.replaceChildren();
    if (!rows.length) {{ const empty = document.createElement("li"); empty.className = "empty"; empty.textContent = "No projects yet. Run vizzer hub add <folder>"; list.append(empty); return; }}
    rows.forEach(project => {{
      const row = document.createElement("li"); row.className = "project";
      let control;
      if (project.state === "running" && project.url) {{ control = document.createElement("a"); control.href = project.url; control.textContent = project.name; }}
      else {{
        control = document.createElement("button"); control.type = "button"; control.textContent = project.name;
        control.addEventListener("click", () => open(project));
      }}
      control.dataset.projectId = project.id; row.append(control);
      row.append(field(opening.has(project.id) ? "starting" : project.state, "state state-" + project.state));
      row.append(field(project.openQuestions == null ? "questions unknown" : project.openQuestions + (project.openQuestions === 1 ? " question" : " questions")));
      row.append(field(relative(project.lastRefreshed)));
      row.append(field(project.engineVersion || "version unknown"));
      const folder = field("", "meta folder");
      // Break a long path after a slash, not inside a name.
      for (const part of project.root.split(/(?<=[/])/)) folder.append(part, document.createElement("wbr"));
      row.append(folder);
      const detail = (project.refreshError && "Refresh failed: " + project.refreshError) || project.detail;
      if (detail) row.append(field(detail, "error"));
      list.append(row);
    }});
    if (focused) {{ const next = list.querySelector('[data-project-id="' + CSS.escape(focused) + '"]'); if (next) next.focus(); }}
  }}
  async function open(project) {{
    opening.add(project.id); draw();
    try {{ await fetch("/api/projects/" + encodeURIComponent(project.id) + "/open", {{method:"POST",headers:{{"X-Vizzer-CSRF":csrf}}}}); }}
    finally {{ await refresh(); }}
  }}
  async function refresh() {{
    if (document.hidden) return;
    try {{ const response = await fetch("/api/projects", {{cache:"no-store"}}); if (response.ok) {{ const payload = await response.json(); rows = payload.projects || []; for (const project of rows) {{ if (opening.has(project.id) && project.state === "running" && project.url) {{ location.assign(project.url); return; }} if (project.state === "failed" || project.state === "missing") opening.delete(project.id); }} draw(); }} }} catch (_) {{}}
  }}
  document.addEventListener("visibilitychange", refresh);
  refresh(); setInterval(refresh, 3000);
}})();
</script></body></html>'''

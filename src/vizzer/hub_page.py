"""The intentionally quiet, local-only Vizzer hub page."""
from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path

from .local_themes import BUILT_IN

_FRONTEND = Path(__file__).parent / "render" / "constellation"
_HUB = Path(__file__).parent / "render" / "hub"


def _nonce(token: str) -> str:
    return base64.b64encode(hashlib.sha256(token.encode("utf-8")).digest()).decode("ascii")


def _theming() -> tuple[str, str, str]:
    """The constellation's palette, theme menu and preference code, not copies of them."""
    def read(name: str) -> str:
        return (_FRONTEND / name).read_text(encoding="utf-8")

    preference = (_FRONTEND.parent / "web" / "hub-appearance.js").read_text(encoding="utf-8")
    # A private theme that leaves a dashboard colour out would inherit the default
    # palette's, unreadable on its own background. Its own ink stands in; any
    # value the theme does set comes later and wins.
    others = ",".join(f'[data-theme="{name}"]' for name in sorted(BUILT_IN - {"system"}))
    fallback = (f":root[data-theme]:where(:not({others})){{--bg2:var(--bg);--mut:var(--ink);"
                "--line:var(--ink);--active:var(--ink);--ready:var(--ink);--buggap:var(--ink);"
                "--accent:var(--ink);--owner-override:var(--ink);--progress-fill:var(--ink)}")
    return read("tokens.css") + fallback, "", preference


def render_page(csrf_token: str) -> str:
    """Return the self-contained hub page; project data arrives through its API."""
    nonce = _nonce(csrf_token)
    palette, options, preference = _theming()
    style = (_HUB / "hub.css").read_text(encoding="utf-8")
    script = ((_HUB / "hub.js").read_text(encoding="utf-8")
              .replace("/*APPEARANCE*/", preference).replace('"__CSRF__"', json.dumps(csrf_token)))
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vizzer hub</title>
<style nonce="{nonce}">
{palette}
{style}
</style></head><body><main>
<header id="top"><h1>Vizzer hub</h1><p id="summary"></p>
<details id="questions" class="fold" hidden><summary id="question-summary"></summary><ul id="question-groups"></ul></details>
<div id="schemechoice" role="group" aria-label="Light or dark">
<button type="button" data-scheme="light" aria-label="Light"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.5 1.5M11.5 11.5L13 13M13 3l-1.5 1.5M4.5 11.5L3 13"/></svg></button>
<button type="button" data-scheme="dark" aria-label="Dark"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 9.5A6 6 0 0 1 6.5 2.5a6 6 0 1 0 7 7z"/></svg></button>
<button type="button" data-scheme="auto" aria-label="System"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12v8H2zM6 14h4M8 11v3"/></svg></button>
</div>
<select id="themechoice" aria-label="Theme" title="Theme">{options}</select>
<div id="typesize" role="group" aria-label="Text size"></div></header>
<p id="notice" class="error" role="status"></p>
<p id="computer-status" class="meta" hidden></p>
<div id="stage"><ul id="projects" aria-label="Projects"></ul><aside id="side" aria-label="Project details" hidden></aside></div>
<footer id="foot"><details id="hidden" class="fold" hidden></details><details id="watch" class="fold" hidden></details></footer>
<div id="card-menu" role="menu" popover="auto"></div>
<p id="live" class="spoken" aria-live="polite"></p></main>
<script nonce="{nonce}" src="local/themes.js"></script>
<script nonce="{nonce}">
{script}
</script></body></html>'''

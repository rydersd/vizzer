"""Read-only React view of configured interface-copy inventory."""
from __future__ import annotations

from importlib.resources import files
import json
from pathlib import Path

from ..config import Config
from ..copy_inventory import CopyInventoryError, read_interface_copy
from ..model import Graph
from .vision import _script_safe, _style_safe


def render(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    """Render the copy table, retaining an actionable unavailable state."""
    del graph, cfg
    try:
        props = read_interface_copy(root)
        if "ref" in props:
            props["gitRef"] = props.pop("ref")  # React reserves the name "ref"
    except CopyInventoryError as exc:
        props = {
            "available": False,
            "entries": [],
            "stories": {},
            "reason": str(exc),
        }

    frontend = files(__package__) / "web"
    stylesheet = _style_safe((frontend / "copy.css").read_text(encoding="utf-8"))
    script = _script_safe((frontend / "copy.js").read_text(encoding="utf-8"))
    serialized = _script_safe(json.dumps(props, ensure_ascii=False, separators=(",", ":")))
    page = "".join([
        "<!doctype html>",
        '<html lang="en" data-vizzer-view="copy"><head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        "<title>Interface copy</title>",
        f"<style>{stylesheet}</style>",
        "</head><body>",
        '<div id="vizzer-root"></div>',
        f'<script id="vizzer-props" type="application/json">{serialized}</script>',
        f"<script>{script}</script>",
        "</body></html>\n",
    ])
    return {"copy.html": page}

"""React view of configured interface text."""
from __future__ import annotations

from importlib.resources import files
import json
from pathlib import Path

from ..config import Config, ConfigError
from ..copy_inventory import CopyInventoryError, read_interface_copy
from ..model import Graph
from .vision import _script_safe, _style_safe


def page_entries(entries: list[dict]) -> list[dict]:
    """Omit review states the page can infer from the catalog itself."""
    result = []
    for entry in entries:
        if "review" not in entry:
            result.append(entry)
            continue
        review = {}
        for language, forms in entry["review"].items():
            kept = {form: item for form, item in forms.items()
                    if item["state"] not in ("missing", "unreviewed") or item["reopened"]}
            if kept:
                review[language] = kept
        row = {**entry, "review": review}
        if entry.get("variants"):
            # Only variant rows need the form names for absent translations.
            row["reviewForms"] = {code: list(forms) for code, forms in entry["review"].items()}
        result.append(row)
    return result


def copy_props(root: Path, cfg: Config) -> dict:
    try:
        props = read_interface_copy(root)
        props["entries"] = page_entries(props["entries"])
        if "ref" in props:
            props["gitRef"] = props.pop("ref")  # React reserves the name "ref"
    except (CopyInventoryError, ConfigError) as exc:
        props = {
            "available": False,
            "entries": [],
            "stories": {},
            "reason": str(exc),
        }

    props["projectName"] = cfg.get("project.name", "project")
    props["automatedReviewers"] = [r["name"] for r in cfg.get("copy_reviewer", []) if r.get("automated")]
    return props


def render(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    """Render the copy table, retaining an actionable unavailable state."""
    del graph
    props = copy_props(root, cfg)
    frontend = files(__package__) / "web"
    stylesheet = _style_safe((frontend / "copy.css").read_text(encoding="utf-8"))
    script = _script_safe((frontend / "copy.js").read_text(encoding="utf-8"))
    serialized = _script_safe(json.dumps(props, ensure_ascii=False, separators=(",", ":")))
    page = "".join([
        "<!doctype html>",
        '<html lang="en" data-vizzer-view="copy"><head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        "<title>User interface text</title>",
        f"<style>{stylesheet}</style>",
        "</head><body>",
        '<div id="vizzer-root"></div>',
        '<script src="local/themes.js"></script>',
        f'<script id="vizzer-props" type="application/json">{serialized}</script>',
        f"<script>{script}</script>",
        "</body></html>\n",
    ])
    return {"copy.html": page}

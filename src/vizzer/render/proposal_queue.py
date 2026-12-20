"""Tracked proposal queue derived from the feedback ledger."""
from __future__ import annotations

from html import escape
from pathlib import Path

from ..feedback import ledger_path, proposals


def render(graph, cfg, root: Path) -> dict[str, str]:
    """Render safe, draft-derived proposal metadata; raw feedback stays local."""
    if not cfg.feedback_sources() and not ledger_path(cfg, root).exists():
        return {}

    def text(value: object) -> str:
        escaped = escape(str(value), quote=True)
        return "".join(
            f"\\{character}" if character in "\\`*_[]()#" else character
            for character in escaped
        )

    parts = [
        "# Proposal queue\n\n",
        "Generated from the feedback ledger; proposals are never spec edits.\n\n",
    ]
    try:
        found = proposals(cfg, root)
    except (OSError, UnicodeError, ValueError, RecursionError) as exc:
        parts.append(f"The feedback ledger could not be read: {text(exc)}\n")
        found = []
    for proposal in found:
        count = proposal["count"]
        report = "report" if count == 1 else "reports"
        parts.extend((
            f"## {text(proposal['id'])} · {text(proposal['kind'])} · "
            f"{text(proposal['capability'])} · {count} {report}\n\n",
            f"{text(proposal['summary'])}\n\n",
            f"Clause: {text(proposal['clause'])}\n\n",
            f"Items: {', '.join(text(item) for item in proposal['items'])}\n\n",
            f"Accepted by {text(proposal['by'])} on {text(proposal['created'])}\n\n",
        ))
    return {"proposal-queue.md": "".join(parts)}

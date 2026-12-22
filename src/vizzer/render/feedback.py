"""Read-only proposed-feedback view; raw feedback never enters this renderer."""
from __future__ import annotations

from datetime import datetime
from html import escape, unescape
from importlib.resources import files
import json
from pathlib import Path
import re

from ..feedback import _cache_dir, latest_drafts, latest_rulings, ledger_path, read_ledger


_WATCHER_NAME = re.compile(r"[A-Za-z0-9._-]{1,64}\Z")


def _watcher_status(cfg, root: Path) -> str:
    path = _cache_dir(cfg, root) / "watcher.json"
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        by, seen = value["by"], value["seen"]
        if not isinstance(by, str) or not _WATCHER_NAME.fullmatch(by):
            raise ValueError
        if not isinstance(seen, str) or not seen:
            raise ValueError
        parsed = datetime.fromisoformat(seen.replace("Z", "+00:00"))
        if parsed.utcoffset() is None or parsed.utcoffset().total_seconds() != 0:
            raise ValueError
    except (OSError, UnicodeError, ValueError, KeyError, TypeError, json.JSONDecodeError):
        return "No drafting agent has been seen."
    return f"Drafting agent {escape(by, quote=True)} last seen {escape(seen, quote=True)}."


# Manual capture. The page learns the manual sources and the CSRF token from
# GET /api/feedback, so it only saves when opened through `vizzer serve`.
_PASTE_BOX = """<h2>Add feedback</h2>
<form id="feedback-paste">
<label>Source <select name="source"></select></label>
<p><textarea name="text" rows="5" cols="70" required
 placeholder="Paste the feedback exactly as it was given"></textarea></p>
<p><label>Your summary (optional) <input name="summary" size="50"></label></p>
<p><button type="submit">Save feedback</button> <span id="feedback-paste-status"></span></p>
</form>
<script>
(function () {
  var form = document.getElementById("feedback-paste");
  var status = document.getElementById("feedback-paste-status");
  var token = "";
  function say(message) { status.textContent = message; }
  fetch("/api/feedback").then(function (response) {
    if (!response.ok) { throw new Error(); }
    return response.json();
  }).then(function (data) {
    token = data.csrfToken;
    data.sources.forEach(function (id) {
      var option = document.createElement("option");
      option.value = id; option.textContent = id;
      form.source.appendChild(option);
    });
    if (!data.sources.length) { say("No manual feedback source is configured."); }
  }).catch(function () {
    form.querySelector("button").disabled = true;
    say("Open this page through vizzer serve to add feedback.");
  });
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var body = {source: form.source.value, text: form.text.value};
    if (form.summary.value.trim()) { body.summary = form.summary.value; }
    fetch("/api/feedback", {method: "POST", headers: {
      "Content-Type": "application/json", "X-Vizzer-CSRF": token},
      body: JSON.stringify(body)}).then(function (response) {
      return response.json().then(function (data) {
        if (!response.ok) { throw new Error(data.error || "not saved"); }
        form.text.value = ""; form.summary.value = "";
        say("Saved as " + data.id + ". It appears below after the next refresh.");
      });
    }).catch(function (error) { say("Not saved: " + error.message); });
  });
})();
</script>"""


def _script_safe(value: str) -> str:
    # Keep the tag's own letters so text such as "</SCRIPT" reads back unchanged.
    value = re.sub(r"</(script)", r"<\\/\1", value, flags=re.IGNORECASE)
    return value.replace("<!--", "\\u003c!--")


def _style_safe(value: str) -> str:
    return re.sub(r"</style", r"<\\/style", value, flags=re.IGNORECASE)


def _page_props(cfg, root: Path) -> dict | None:
    """Build safe ledger-only props; raw feedback cache data never enters a page."""
    path = ledger_path(cfg, root)
    if not cfg.feedback_sources() and not path.exists():
        return None
    try:
        ledger = read_ledger(cfg, root)
        problem = ""
    except (OSError, UnicodeError, ValueError, RecursionError) as exc:
        ledger, problem = {"entries": []}, f"The feedback ledger could not be read: {exc}"
    latest = latest_drafts(ledger)
    ruled = latest_rulings(ledger)
    untriaged = [entry for entry in ledger["entries"] if entry["id"] not in latest]
    drafted = [entry["id"] for entry in ledger["entries"] if entry["id"] in latest]
    awaiting = [item for item in drafted if item not in ruled]
    parked = [item for item in drafted if ruled.get(item, {}).get("ruling") == "park"]
    accepted = [item for item in drafted if ruled.get(item, {}).get("ruling") == "accept"]
    declined = [item for item in drafted if ruled.get(item, {}).get("ruling") == "decline"]
    return {
        "watcherStatus": unescape(_watcher_status(cfg, root)),
        "problem": problem,
        "untriaged": [
            {"id": entry["id"], "captured": entry["captured"]}
            for entry in untriaged
        ],
        "rulings": {
            "Awaiting ruling": [{"item": item} for item in awaiting],
            "Parked": [{"item": item} for item in parked],
            "Accepted": [
                {"item": item, "proposal": ruled[item]["proposal"]}
                for item in accepted
            ],
            "Declined": [{"item": item} for item in declined],
        },
        "drafts": [
            {
                "item": draft["item"],
                "fields": [
                    {"label": "Verdict", "value": draft["verdict"]},
                    {"label": "Clause", "value": draft["clause"]},
                    {"label": "Capability", "value": draft["capability"]},
                    {"label": "Spec check", "value": draft["spec"]},
                    {"label": "Reason", "value": draft["reason"]},
                    {"label": "Summary", "value": draft["summary"]},
                    {"label": "By", "value": draft["by"]},
                    {"label": "Drafted", "value": draft["drafted"]},
                ],
            }
            for draft in latest.values()
        ],
        "messages": {
            "noManualSources": "No manual feedback source is configured.",
            "unavailable": "Open this page through vizzer serve to add feedback.",
            "savedPrefix": "Saved as ",
            "savedSuffix": ". It appears below after the next refresh.",
            "notSavedPrefix": "Not saved: ",
            "notSaved": "not saved",
        },
    }


def render_legacy(graph, cfg, root: Path) -> dict[str, str]:
    """Render the pre-React page for fixture parity during migration."""
    del graph
    props = _page_props(cfg, root)
    if props is None:
        return {}

    def text(value: str) -> str:
        return escape(value, quote=True)

    tokens = (files(__package__) / "constellation" / "tokens.css").read_text(
        encoding="utf-8"
    )
    parts = [
        "<!doctype html>",
        '<html lang="en"><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        "<title>Feedback proposals</title>",
        "<style>" + _style_safe(tokens) + "body{max-width:860px;margin:48px auto;padding:0 24px;"
        "background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,sans-serif}"
        "h1{font-size:30px}h2{margin-top:32px;font-size:21px}"
        "section{border:1px solid var(--line);border-radius:8px;padding:16px;margin:12px 0}"
        ".badge{background:var(--ready);color:var(--bg);border-radius:12px;padding:2px 8px;font-weight:700}"
        "code{color:var(--accent)}dt{font-weight:700}dd{margin:0 0 10px}"
        "textarea,input,select,button{box-sizing:border-box;padding:8px;border:1px solid var(--line);border-radius:4px;"
        "background:var(--bg2);color:var(--ink);font:inherit}button{cursor:pointer}button:disabled{cursor:not-allowed;opacity:.65}"
        "textarea:focus-visible,input:focus-visible,select:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}"
        "</style></head><body>",
        "<h1>Feedback proposals</h1>",
        f"<p>{text(props['watcherStatus'])}</p>",
        f'<p class="problem">{text(props["problem"])}</p>' if props["problem"] else "",
        _PASTE_BOX,
        f"<h2>{len(props['untriaged'])} untriaged</h2><ul>",
    ]
    parts.extend(
        f"<li><code>{text(entry['id'])}</code> — {text(entry['captured'])}</li>"
        for entry in props["untriaged"]
    )
    parts.append("</ul>")
    for heading, items in props["rulings"].items():
        parts.append(f"<h2>{heading}</h2><ul>")
        for ruling in items:
            suffix = (f" — {text(ruling['proposal'])}" if heading == "Accepted" else "")
            parts.append(f"<li><code>{text(ruling['item'])}</code>{suffix}</li>")
        parts.append("</ul>")
    parts.append("<h2>Drafted items</h2>")
    for draft in props["drafts"]:
        parts.append(
            f"<section><h3><span class=\"badge\">Proposed</span> {text(draft['item'])}</h3><dl>"
        )
        parts.extend(
            f"<dt>{field['label']}</dt><dd>{text(field['value'])}</dd>"
            for field in draft["fields"]
        )
        parts.append("</dl></section>")
    parts.append("</body></html>\n")
    return {"feedback.html": "".join(parts)}


def render(graph, cfg, root: Path) -> dict[str, str]:
    """Render React feedback proposals without opening raw feedback cache records."""
    del graph
    props = _page_props(cfg, root)
    if props is None:
        return {}
    frontend = files(__package__) / "web"
    stylesheet = _style_safe((frontend / "feedback.css").read_text(encoding="utf-8"))
    script = _script_safe((frontend / "feedback.js").read_text(encoding="utf-8"))
    serialized = _script_safe(json.dumps(
        props, ensure_ascii=False, separators=(",", ":"),
    ))
    page = "".join([
        "<!doctype html>",
        '<html lang="en" data-vizzer-view="feedback"><head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        "<title>Feedback proposals</title>",
        f"<style>{stylesheet}</style>",
        "</head><body>",
        '<div id="vizzer-root"></div>',
        f'<script id="vizzer-props" type="application/json">{serialized}</script>',
        f"<script>{script}</script>",
        "</body></html>\n",
    ])
    return {"feedback.html": page}

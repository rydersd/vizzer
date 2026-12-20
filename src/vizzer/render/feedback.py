"""Read-only proposed-feedback view; raw feedback never enters this renderer."""
from __future__ import annotations

from datetime import datetime
from html import escape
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


def render(graph, cfg, root: Path) -> dict[str, str]:
    """Render ledger proposals without opening any raw feedback cache records."""
    path = ledger_path(cfg, root)
    if not cfg.feedback_sources() and not path.exists():
        return {}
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

    def text(value: str) -> str:
        return escape(value, quote=True)

    parts = [
        "<!doctype html>",
        '<html lang="en"><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        "<title>Feedback proposals</title>",
        "<style>body{max-width:860px;margin:48px auto;padding:0 24px;"
        "background:#0b0d13;color:#e7e9ef;font:16px/1.6 system-ui,sans-serif}"
        "h1{font-size:30px}h2{margin-top:32px;font-size:21px}"
        "section{border:1px solid #30384d;border-radius:8px;padding:16px;margin:12px 0}"
        ".badge{background:#b5f9ba;color:#112015;border-radius:12px;padding:2px 8px;font-weight:700}"
        "code{color:#b5f9ba}dt{font-weight:700}dd{margin:0 0 10px}</style></head><body>",
        "<h1>Feedback proposals</h1>",
        f"<p>{_watcher_status(cfg, root)}</p>",
        f'<p class="problem">{text(problem)}</p>' if problem else "",
        _PASTE_BOX,
        f"<h2>{len(untriaged)} untriaged</h2><ul>",
    ]
    parts.extend(
        f"<li><code>{text(entry['id'])}</code> — {text(entry['captured'])}</li>"
        for entry in untriaged
    )
    parts.append("</ul>")
    for heading, items in (("Awaiting ruling", awaiting), ("Parked", parked),
                           ("Accepted", accepted), ("Declined", declined)):
        parts.append(f"<h2>{heading}</h2><ul>")
        for item in items:
            suffix = (f" — {text(ruled[item]['proposal'])}" if heading == "Accepted" else "")
            parts.append(f"<li><code>{text(item)}</code>{suffix}</li>")
        parts.append("</ul>")
    parts.append("<h2>Drafted items</h2>")
    for draft in latest.values():
        fields = (
            ("Verdict", draft["verdict"]), ("Clause", draft["clause"]),
            ("Capability", draft["capability"]), ("Spec check", draft["spec"]),
            ("Reason", draft["reason"]), ("Summary", draft["summary"]),
            ("By", draft["by"]), ("Drafted", draft["drafted"]),
        )
        parts.append(
            f"<section><h3><span class=\"badge\">Proposed</span> {text(draft['item'])}</h3><dl>"
        )
        parts.extend(f"<dt>{label}</dt><dd>{text(value)}</dd>" for label, value in fields)
        parts.append("</dl></section>")
    parts.append("</body></html>\n")
    return {"feedback.html": "".join(parts)}

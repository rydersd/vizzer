"""A local, read-only proposal inbox with downloadable engine-relative patches."""
from __future__ import annotations

from collections import Counter
import hashlib
from html import escape
from importlib.resources import files
import json
import re

from ..radar import RadarError, patch_text, report


_LABELS = {
    "exact": "Exact code present", "patch_present": "Matching patch present",
    "missing": "Missing · baseline unchanged", "applicable": "Patch applies cleanly",
    "needs_reconciliation": "Needs reconciliation", "unavailable": "Unavailable",
}


def summary(root):
    try:
        data = report(root)
        return {"enabled": True, "scannedAt": data.get("scannedAt"),
                "counts": dict(Counter(p["state"] for p in data["proposals"])),
                "projects": len(data.get("projects", {})), "errors": data.get("errors", {})}
    except (RadarError, KeyError, TypeError) as exc:
        return {"enabled": True, "errors": {"radar": str(exc)}, "counts": {}}


def _proposals(data):
    return sorted(data["proposals"], key=lambda proposal: (
        proposal["title"].startswith("Review engine change:"),
        proposal["state"] == "adopted", proposal["title"],
    ))


def render_legacy(graph, cfg, root):
    """Keep the pre-React renderer available for live migration parity."""
    del graph
    if not cfg.get("radar.enabled", False):
        return {}
    esc = lambda value: escape(str(value), quote=True)
    data = report(root)
    outputs = {}
    cards = []
    for proposal in _proposals(data):
        patch_name = "radar-patches/" + proposal["id"] + ".patch"
        patch = patch_text(proposal["path"], proposal["before"], proposal["after"])
        outputs[patch_name] = patch
        rows = "".join("<tr><th>" + esc(project) + "</th><td>" + esc(_LABELS.get(state, state)) + "</td></tr>"
                       for project, state in proposal["observations"].items())
        origins = ", ".join(
            f'{name} ({("uncommitted" if origin.get("dirty") else "working copy")}, '
            f'HEAD {origin.get("head") or "unknown"}; comparison {origin.get("baseline")}; source {origin.get("fingerprint")})'
            for name, origin in proposal["origins"].items())
        evidence = "".join("<li>" + esc(item["path"]) + " · SHA-256 <code>" + esc(item["sha256"]) + "</code></li>"
                           for item in proposal["evidence"]) or "<li>No linked evidence yet.</li>"
        history = "".join("<li>" + esc(item["at"]) + " · " + esc(item["state"]) + "</li>"
                          for item in proposal["history"])
        review = esc(proposal["review"]["note"]) if proposal["review"] else "No review recorded for this fingerprint."
        narrative = "<p>Intent and rationale not yet captured. Attach an article brief before bringing this idea upstream.</p>"
        if proposal.get("brief"):
            brief = proposal["brief"]
            if (brief["fingerprint"] != proposal["id"]
                    or hashlib.sha256(brief["body"].encode()).hexdigest() != brief["sha256"]):
                raise RadarError("Article brief fingerprint mismatch")
            brief_name = "radar-briefs/" + proposal["id"] + ".md"
            outputs[brief_name] = brief["body"]
            narrative = ("<details><summary>Intent, rationale and article material</summary>"
                         f'<p>Captured from {esc(brief["path"])} · {esc(brief["at"])}</p>'
                         f'<p><a href="{brief_name}" download>Download article brief</a> · '
                         f'{len(proposal.get("briefHistory", []))} captured revision(s)</p>'
                         f'<pre style="white-space:pre-wrap">{esc(brief["body"])}</pre></details>')
        cards.append(f'''<article data-state="{esc(proposal["state"])}">
<h2>{esc(proposal["title"])}</h2><p><strong>{esc(proposal["state"])}</strong> · <code>{esc(proposal["path"])}</code></p>
<p>{esc(proposal["summary"])}</p>{narrative}<table><caption>Observed installations</caption>{rows}</table>
<p><a href="{patch_name}" download>Download review patch</a> · Engine-relative paths; inspect and dry-run before applying.</p>
<details><summary>Diff and provenance</summary><p>Origins: {esc(origins)}</p>
<p>Change fingerprint: <code>{esc(proposal["id"])}</code></p>
<p>Before: <code>{esc(hashlib.sha256((proposal["before"] or "").encode()).hexdigest())}</code><br>
After: <code>{esc(hashlib.sha256((proposal["after"] or "").encode()).hexdigest())}</code></p>
<pre>{esc(patch[:30000])}</pre>{"<p>Preview truncated; download contains the full patch.</p>" if len(patch) > 30000 else ""}
<h3>Linked evidence</h3><ul>{evidence}</ul><p>Linked artifacts are not proof that tests ran.</p>
<h3>Review</h3><p>{review}</p><h3>History</h3><ul>{history}</ul></details></article>''')
    errors = "".join('<p class="error">' + esc(key) + ": " + esc(value) + "</p>"
                     for key, value in data.get("errors", {}).items())
    scanned = data.get("scannedAt", "")
    scanned_json = json.dumps(scanned).replace("<", "\\u003c")
    tokens = (files(__package__) / "constellation" / "tokens.css").read_text(encoding="utf-8")
    return {**outputs, "radar.html": f'''<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Vizzer change radar</title>
<style>{_style_safe(tokens)}{_RADAR_STYLE}</style>
<main><a href="constellation.html#dashboard">← Project dashboard</a><h1>Cross-project change radar</h1>
<p>Discover → review → integrate → adopt. Compare exact changes across registered local engines.</p>
<p><strong>{len(data["proposals"])} proposals</strong> · {len(data.get("projects", {}))} readable engines · Last scan: <time>{esc(scanned or "not scanned")}</time></p>
<p id="watchstatus">Snapshot view. Scanning does not modify registered projects.</p>{errors}
<p><small>Integrated means the patch is in the local upstream commit, not necessarily published remotely. Matching hunks are code evidence, not semantic equivalence. Different implementations require review.</small></p>
<label>Find a change <input id="search" type="search" placeholder="Path, title or project"></label>
<label>State <select id="state"><option value="">All states</option>{"".join("<option>" + state + "</option>" for state in ["discovered", "reviewed", "integrated", "adopted", "superseded", "unavailable"])}</select></label>
<p id="count"></p>{"".join(cards) or "<p>No proposals yet. Register a project and run radar scan.</p>"}</main>
<script>
const cards=[...document.querySelectorAll('article')],search=document.querySelector('#search'),state=document.querySelector('#state');
function filter(){{let count=0;for(const card of cards){{card.hidden=!(card.textContent.toLowerCase().includes(search.value.toLowerCase())&&(!state.value||card.dataset.state===state.value));if(!card.hidden)count++;}}document.querySelector('#count').textContent=count+' matching proposals';}}
search.addEventListener('input',filter);state.addEventListener('change',filter);filter();
const scanned={scanned_json};
if(location.protocol==='http:')setInterval(async()=>{{try{{const r=await fetch('/api/radar/status',{{cache:'no-store'}});if(!r.ok)throw Error();const s=await r.json();document.querySelector('#watchstatus').textContent=s.watchMessage;if(s.scannedAt&&s.scannedAt!==scanned)location.reload();}}catch(_){{document.querySelector('#watchstatus').textContent='Live status unavailable; this is the last rendered scan.';}}}},10000);
</script></html>'''}


def _script_safe(value):
    value = re.sub(r"</script", r"<\\/script", value, flags=re.IGNORECASE)
    return value.replace("<!--", "\\u003c!--")


def _style_safe(value):
    return re.sub(r"</style", r"<\\/style", value, flags=re.IGNORECASE)


def _react_proposal(proposal, outputs):
    patch_name = "radar-patches/" + proposal["id"] + ".patch"
    patch = patch_text(proposal["path"], proposal["before"], proposal["after"])
    outputs[patch_name] = patch
    brief = None
    if proposal.get("brief"):
        source = proposal["brief"]
        if (source["fingerprint"] != proposal["id"]
                or hashlib.sha256(source["body"].encode()).hexdigest() != source["sha256"]):
            raise RadarError("Article brief fingerprint mismatch")
        brief_name = "radar-briefs/" + proposal["id"] + ".md"
        outputs[brief_name] = source["body"]
        brief = {"path": source["path"], "at": source["at"],
                 "revisionCount": len(proposal.get("briefHistory", [])),
                 "body": source["body"], "downloadPath": brief_name}
    observations = [{"project": project, "state": _LABELS.get(state, state)}
                    for project, state in proposal["observations"].items()]
    origins = ", ".join(
        f'{name} ({("uncommitted" if origin.get("dirty") else "working copy")}, '
        f'HEAD {origin.get("head") or "unknown"}; comparison {origin.get("baseline")}; source {origin.get("fingerprint")})'
        for name, origin in proposal["origins"].items())
    result = {
        "id": proposal["id"], "title": proposal["title"], "state": proposal["state"],
        "path": proposal["path"], "summary": proposal["summary"], "observations": observations,
        "origins": origins,
        "beforeHash": hashlib.sha256((proposal["before"] or "").encode()).hexdigest(),
        "afterHash": hashlib.sha256((proposal["after"] or "").encode()).hexdigest(),
        "patchPath": patch_name, "patchPreview": patch[:30000], "patchTruncated": len(patch) > 30000,
        "evidence": proposal["evidence"], "review": proposal["review"]["note"] if proposal["review"] else None,
        "history": proposal["history"], "brief": brief,
    }
    # The old page filters card.textContent, including its collapsed details.
    result["searchText"] = " ".join(str(value) for value in (
        result["id"], result["title"], result["state"], result["path"], result["summary"], result["origins"],
        result["beforeHash"], result["afterHash"], result["patchPreview"], result["review"] or "", result["brief"] or "",
        *[item["project"] + " " + item["state"] for item in observations],
        *[item["path"] + " " + item["sha256"] for item in result["evidence"]],
        *[item["at"] + " " + item["state"] for item in result["history"]],
    ))
    return result


def render(graph, cfg, root):
    """Render the React shell and its script-safe proposal payload."""
    del graph
    if not cfg.get("radar.enabled", False):
        return {}
    data = report(root)
    outputs = {}
    props = {"proposals": [_react_proposal(proposal, outputs) for proposal in _proposals(data)],
             "projectCount": len(data.get("projects", {})), "errors": data.get("errors", {}),
             "scannedAt": data.get("scannedAt", "")}
    frontend = files(__package__) / "web"
    stylesheet = _style_safe((frontend / "radar.css").read_text(encoding="utf-8"))
    script = _script_safe((frontend / "radar.js").read_text(encoding="utf-8"))
    serialized = _script_safe(json.dumps(props, ensure_ascii=False, separators=(",", ":")))
    outputs["radar.html"] = "".join([
        "<!doctype html>", '<html lang="en" data-vizzer-view="radar"><head>', '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">', "<title>Vizzer change radar</title>",
        f"<style>{stylesheet}</style>", "</head><body>", '<div id="vizzer-root"></div>',
        f'<script id="vizzer-props" type="application/json">{serialized}</script>', f"<script>{script}</script>",
        "</body></html>\n",
    ])
    return outputs


_RADAR_STYLE = """
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui}
main{max-width:1080px;margin:auto;padding:24px}a{color:var(--active)}h1{margin-bottom:6px}h2{font-size:20px}
article{margin:20px 0;padding:22px;border:1px solid var(--line);border-radius:12px;background:var(--panel)}
table{width:100%;text-align:left;border-collapse:collapse}td,th{padding:6px 8px;border-bottom:1px solid var(--line)}caption{text-align:left;font-weight:bold}
pre{overflow:auto;padding:12px;background:var(--bg2);max-height:500px}code{overflow-wrap:anywhere;font-size:12px}summary{cursor:pointer}
input,select{font:inherit;max-width:100%;padding:8px;margin:8px 12px 8px 0}.error{color:var(--buggap)}[hidden]{display:none}small{color:var(--mut)}
"""

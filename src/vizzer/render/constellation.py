"""Interactive constellation: compose frontend sources and inject graph data."""
from __future__ import annotations

import html
import hashlib
import json
import re
from importlib.resources import files
from pathlib import Path
from urllib.parse import quote

from .. import __version__, process_render_id, process_render_id_reason
from ..activity import question_attention_summary, unlisted_questions
from ..config import Config
from ..model import Graph, owner_question_fingerprint
from ..session_history import WINDOW_DAYS as HISTORY_WINDOW_DAYS, WINDOW_HOURS as HISTORY_WINDOW_HOURS
from ..story_sidebar import object_detail_provider
from ..story_aliases import load_story_aliases
from .common import priority_items, source_link_prefix
from .journeys import load_journeys
from .velocity import velocity_payload, velocity_summary

FRONTEND_DIR = "constellation"
FRONTEND_RESOURCES = (
    ("__VIZZER_FUI_CSS__", "fui.css"),
    ("__VIZZER_FUI_JS__", "fui.js"),
    ("__VIZZER_PANEL_JS__", "panel.js"),
    ("__VIZZER_BACKGROUND_CSS__", "background.css"),
    ("__VIZZER_SESSION_HISTORY_CSS__", "session_history.css"),
    ("__VIZZER_STORY_READER_CSS__", "story_reader.css"),
    ("__VIZZER_TOKENS_CSS__", "tokens.css"),
    ("__VIZZER_LAYOUT_CSS__", "layout.css"),
    ("__VIZZER_VIEWS_CSS__", "views.css"),
    ("__VIZZER_BOOT_BUNDLE_JS__", "web/constellation-boot.js"),
    ("__VIZZER_REACT_JS__", "web/constellation.js"),
    ("__VIZZER_JOURNEYS_CSS__", "journeys.css"),
    ("__VIZZER_JOURNEYS_JS__", "journeys.js"),
    ("__VIZZER_RAIL_PRIORITY_CSS__", "rail_priority.css"),
    ("__VIZZER_NODE_MENU_CSS__", "node_menu.css"),
    ("__VIZZER_DEPENDENCY_PERIPHERY_JS__", "dependency_periphery.js"),
    ("__VIZZER_STATE_JS__", "state.js"),
    ("__VIZZER_CHROME_LAYOUT_JS__", "chrome_layout.js"),
    ("__VIZZER_PREFERENCES_JS__", "preferences.js"),
    ("__VIZZER_MARKDOWN_JS__", "markdown.js"),
    ("__VIZZER_STORY_READER_JS__", "story_reader.js"),
    ("__VIZZER_ATTENTION_JS__", "attention.js"),
    ("__VIZZER_VIEWS_JS__", "views.js"),
    ("__VIZZER_RAIL_PRIORITY_JS__", "rail_priority.js"),
    ("__VIZZER_FILTERS_JS__", "filters.js"),
    ("__VIZZER_QUESTIONS_JS__", "questions.js"),
    ("__VIZZER_PLANNING_JS__", "planning.js"),
    ("__VIZZER_DOSSIER_JS__", "dossier.js"),
    ("__VIZZER_WORK_QUEUE_JS__", "work_queue.js"),
    ("__VIZZER_WORK_NAVIGATION_JS__", "work_navigation.js"),
    ("__VIZZER_QUESTION_NAVIGATION_JS__", "question_navigation.js"),
    ("__VIZZER_RUNNERS_JS__", "runners.js"),
    ("__VIZZER_CLUSTER_LOAD_JS__", "cluster_load.js"),
    ("__VIZZER_FRICTION_JS__", "friction.js"),
    ("__VIZZER_CANVAS_JS__", "canvas.js"),
    ("__VIZZER_NODE_MENU_JS__", "node_menu.js"),
    ("__VIZZER_SESSION_HISTORY_JS__", "session_history.js"),
    ("__VIZZER_BACKGROUND_JS__", "background.js"),
    ("__VIZZER_BOOTSTRAP_JS__", "bootstrap.js"),
)


def engine_badge_text(version: str, current_render_id: str | None) -> str:
    """Show a known release version, or the concrete render identity."""
    normalized = version.strip() if isinstance(version, str) else ""
    if normalized and normalized.lower() not in {"unknown", "v0.0.0-unknown"} \
            and not normalized.lower().endswith(".unknown"):
        return normalized
    render_id = (current_render_id or "").strip()
    return f"render {render_id[:12]}" if render_id else "render identity unavailable"


def project_identity(graph: Graph, cfg: Config) -> str:
    """Return a deterministic, path-free project identity for browser state."""
    for configured in (cfg.get("render.background_project_id", ""),
                       cfg.get("project.id", "")):
        if isinstance(configured, str) and re.fullmatch(r"[A-Za-z0-9._:-]{1,120}", configured):
            return configured
    name = cfg.get("project.name", "project")
    normalized = re.sub(r"[^A-Za-z0-9._:-]+", "-", str(name).strip()).strip("-")
    return normalized[:120] or "project"


def project_identity_is_configured(cfg: Config) -> bool:
    """Whether browser-persisted project data has an authored unique scope."""
    return any(
        isinstance(value, str) and bool(re.fullmatch(r"[A-Za-z0-9._:-]{1,120}", value))
        for value in (cfg.get("render.background_project_id", ""), cfg.get("project.id", ""))
    )


def _frontend_text(name: str) -> str:
    """Read one frontend source through importlib resources, including zipapps."""
    path = files(__package__) / (name if name.startswith("web/") else FRONTEND_DIR + "/" + name)
    return path.read_text(encoding="utf-8")


def _script_safe(value: str) -> str:
    """Keep an inline bundle from closing, or appearing to open, a script element.

    React carries a literal ``<script>`` in a string; only that exact tag is
    escaped, because a bare ``<script`` can also be a comparison in minified code.
    """
    value = re.sub(r"</script", r"<\\/script", value, flags=re.IGNORECASE)
    value = value.replace("<script>", r"\x3cscript>")
    return value.replace("<!--", "\\u003c!--")


def _template_text(cfg: Config) -> str:
    """Inline frontend sources into the shell without adding runtime dependencies."""
    shell = _frontend_text("shell.html")
    missing = [token for token, _ in FRONTEND_RESOURCES if token not in shell]
    if missing:
        raise RuntimeError(f"constellation shell is missing resource slots: {missing}")
    # The React IIFE travels through a sentinel until the final, one-pass
    # substitution.  Its minified text (and DATA) are therefore never scanned
    # for renderer placeholders such as __DATA__.
    resources = {token: ("@@REACT_BUNDLE@@" if token == "__VIZZER_REACT_JS__"
                         else "@@BOOT_BUNDLE@@" if token == "__VIZZER_BOOT_BUNDLE_JS__"
                         else _frontend_text(name))
                 for token, name in FRONTEND_RESOURCES}
    composed = re.sub(
        "|".join(re.escape(token) for token in resources),
        lambda match: resources[match.group(0)],
        shell,
    )
    composed = composed.replace(
        "__ENGINE_VERSION__",
        html.escape(engine_badge_text(__version__, process_render_id())),
    )
    composed = composed.replace(
        "__VIZZER_SESSION_HISTORY_HIDDEN__",
        "" if cfg.get("session_history.enabled", False) else "hidden",
    )
    composed = composed.replace("__VIZZER_HISTORY_DAYS__", str(HISTORY_WINDOW_DAYS))
    composed = composed.replace("__VIZZER_HISTORY_HOURS__", str(HISTORY_WINDOW_HOURS))
    composed = composed.replace(
        "__VIZZER_DEVELOPER_FLOW_LINK__",
        '    <a href="developer-flow.html">Developer Flow</a>\n'
        if cfg.get("developer_flow.enabled", False) else "",
    )
    composed = composed.replace("__VIZZER_RADAR_LINK__",
                                '<a href="radar.html">Change radar</a>'
                                if cfg.get("radar.enabled", False) else "")
    unresolved = re.findall(r"__(?:VIZZER|ENGINE)_[A-Z_]+__", composed)
    if unresolved:
        raise RuntimeError(f"constellation shell has unresolved resources: {unresolved}")
    return composed


def _current_render_id() -> str:
    value = process_render_id()
    if value is None:
        raise RuntimeError(
            f"cannot render without an engine identity: {process_render_id_reason()}"
        )
    return value

# Authored appetite fallback used only when assessment is disabled.
APPETITE_W = {"small": 1.0, "medium": 1.9, "large": 2.9}
ASSESSED_W = {"XS": 0.75, "S": 1.0, "M": 1.9, "L": 2.9, "XL": 3.6}
DEFAULT_W = 1.4
_SIZE_BANDS = {"XS", "S", "M", "L", "XL"}
_UNCERTAINTY = {"U0", "U1", "U2", "U3"}
_PROVENANCE = {"observed", "authored", "inferred", "unknown"}
_PARALLEL = {"candidate", "serial", "unknown"}


def _bounded_strings(value: object, *, limit: int = 12) -> list[str]:
    if not isinstance(value, list):
        return []
    return [entry[:500] for entry in value[:limit]
            if isinstance(entry, str) and entry]


def _assessment_profile(value: object) -> dict:
    """Constrain persisted assessment data before it reaches HTML/JavaScript."""
    if not isinstance(value, dict):
        return {}
    raw_size = value.get("size")
    raw_impact = value.get("impact")
    raw_parallel = value.get("parallelism")
    if not all(isinstance(entry, dict)
               for entry in (raw_size, raw_impact, raw_parallel)):
        return {}
    band = raw_size.get("assessed_band")
    band = band if band in _SIZE_BANDS else None
    plausible = raw_size.get("plausible_range", {})
    if not isinstance(plausible, dict):
        plausible = {}
    dimensions = {}
    raw_dimensions = raw_size.get("dimensions", {})
    if isinstance(raw_dimensions, dict):
        for name in ("implementation", "verification", "integration", "coordination"):
            entry = raw_dimensions.get(name)
            if not isinstance(entry, dict):
                continue
            dimension_band = entry.get("band")
            provenance = entry.get("provenance")
            dimensions[name] = {
                "band": dimension_band if dimension_band in _SIZE_BANDS else None,
                "provenance": provenance if provenance in _PROVENANCE else "unknown",
            }
    burden_established = all(
        dimensions.get(name, {}).get("band") in _SIZE_BANDS
        for name in ("implementation", "verification", "integration", "coordination")
    )
    appetite_band = raw_size.get("normalized_appetite")
    appetite_band = appetite_band if appetite_band in _SIZE_BANDS else None

    def count(name: str) -> int:
        value = raw_impact.get(name)
        if isinstance(value, bool) or not isinstance(value, int):
            return 0
        return min(max(value, 0), 1_000_000)

    uncertainty = raw_size.get("uncertainty")
    provenance = raw_size.get("provenance")
    parallel = raw_parallel.get("classification")
    raw_appetite = raw_size.get("raw_authored_appetite")
    return {
        "band": band if burden_established else None,
        "appetiteBand": appetite_band,
        "burdenEstablished": burden_established,
        "uncertainty": uncertainty if uncertainty in _UNCERTAINTY else "U3",
        "range": [
            plausible.get("min") if plausible.get("min") in _SIZE_BANDS else None,
            plausible.get("max") if plausible.get("max") in _SIZE_BANDS else None,
        ],
        "provenance": provenance if provenance in _PROVENANCE else "unknown",
        "rawAuthoredAppetite": raw_appetite[:200]
        if isinstance(raw_appetite, str) else None,
        "dimensions": dimensions,
        "evidence": _bounded_strings(raw_size.get("evidence")),
        "unknowns": _bounded_strings(raw_size.get("unknowns")),
        "targetReach": count("structural_target_reach"),
        "immediateUnlock": count("immediate_unlock"),
        "frontierReach": count("frontier_reach"),
        "impactProvenance": raw_impact.get("provenance")
        if raw_impact.get("provenance") in _PROVENANCE else "unknown",
        "parallel": parallel if parallel in _PARALLEL else "unknown",
        "parallelConflicts": _bounded_strings(raw_parallel.get("conflicts")),
    }


def _int(value) -> int:
    """Best-effort integer for a value that reached us from a hand-editable file."""
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def _progress(value: object) -> dict:
    """Constrain hand-edited graph progress to the renderer's tiny data contract."""
    if not isinstance(value, dict):
        return {}
    events = []
    for event in value.get("events", []):
        if not isinstance(event, dict):
            continue
        if all(isinstance(event.get(field), str) for field in ("at", "kind", "source", "detail")):
            events.append({"at": event["at"], "kind": event["kind"],
                           "source": event["source"], "detail": event["detail"]})
    result = {"events": events[-3:]}
    hot_window = value.get("hotWindowDays")
    if (isinstance(hot_window, (int, float)) and not isinstance(hot_window, bool)
            and hot_window > 0):
        result["hotWindowDays"] = min(float(hot_window), 36500)
    stall = value.get("stall")
    if (isinstance(stall, dict) and isinstance(stall.get("since"), str)
            and isinstance(stall.get("source"), str)):
        after_days = stall.get("afterDays")
        max_days = stall.get("maxDays")
        if (isinstance(after_days, (int, float)) and not isinstance(after_days, bool)
                and after_days >= 0
                and isinstance(max_days, (int, float)) and not isinstance(max_days, bool)
                and max_days > 0):
            result["stall"] = {
                "since": stall["since"],
                "source": stall["source"],
                "afterDays": min(float(after_days), 36500),
                "maxDays": min(float(max_days), 36500),
            }
    return result


def _top_group(graph: Graph, group_id: str | None) -> tuple[str, str]:
    """(top-level group id tail, nested group title) for a node.

    A capability itself is not a synthetic epic: flat projects retain their
    broad capability scatter instead of acquiring epic-centre magnetism.
    """
    by_id = {g.id: g for g in graph.groups}
    imm = by_id.get(group_id or "")
    cur = imm
    while cur is not None and cur.parent is not None:
        cur = by_id.get(cur.parent)
    top_tail = cur.id.split(":", 1)[1] if cur else ""
    return top_tail, (imm.title if imm and (imm is not cur or imm.kind == "epic") else "")


def _cluster_group(graph: Graph, group_id: str | None, cluster_level: str) -> tuple[str, str]:
    """Return the configured cluster slug and its deterministic display title."""
    if not cluster_level:
        return _top_group(graph, group_id)[0], ""
    by_id = {group.id: group for group in graph.groups}
    current = by_id.get(group_id or "")
    while current is not None:
        if current.kind == cluster_level:
            slug = current.id.rsplit("/", 1)[-1]
            title = next(
                group.title for group in sorted(graph.groups, key=lambda group: group.id)
                if group.kind == cluster_level and group.id.rsplit("/", 1)[-1] == slug
            )
            return slug, title
        current = by_id.get(current.parent or "")
    return "", ""


def _epic_group(graph: Graph, group_id: str | None, cluster_level: str) -> tuple[str, str]:
    """The Story's epic: its nearest ``epic`` group, else its own group when
    that group sits below the cluster level (projects without an epic level)."""
    by_id = {group.id: group for group in graph.groups}
    immediate = by_id.get(group_id or "")
    current = immediate
    while current is not None and current.kind != cluster_level:
        if current.kind == "epic":
            return current.id, current.title
        current = by_id.get(current.parent or "")
    if immediate is not None and current is not None and immediate is not current:
        return immediate.id, immediate.title
    return "", ""


def _group_search_text(graph: Graph, group_id: str | None) -> str:
    """Return every authored id/title in an item's group ancestry."""
    by_id = {group.id: group for group in graph.groups}
    terms = []
    seen: set[str] = set()
    current = group_id
    while current and current not in seen:
        seen.add(current)
        group = by_id.get(current)
        terms.append(current)
        if group is None:
            break
        terms.append(group.title)
        current = group.parent
    return " ".join(terms)


def _visual_group(cfg: Config, status: str) -> str:
    """Map configured lifecycle roles onto the constellation's visual grammar."""
    role = cfg.status_role(status)
    if role == "done":
        return "shipped"
    if role == "active":
        return "active"
    if role == "regression":
        return "buggap"
    if role == "hold":
        return "parked"
    if role == "ready":
        if status == "ready":
            return "ready"
        if status == "specced":
            return "specced"
        return "faint"
    return "specced"


def _source_href(root: Path, cfg: Config, source_path: object) -> str:
    """Return a portable path-escaped link only for sources inside the repo."""
    if not isinstance(source_path, str) or not source_path:
        return ""
    repo = root.resolve()
    source = (repo / source_path).resolve()
    try:
        source.relative_to(repo)
    except ValueError:
        return ""
    relative = source.relative_to(repo).as_posix()
    return quote(source_link_prefix(cfg, root) + relative, safe="/")


def _question_payload(entry, node_index: int) -> dict:
    """Serialize the complete authored packet used by either question state."""
    return {
        "id": entry.id,
        "n": node_index,
        "storyId": entry.story_id,
        "fingerprint": owner_question_fingerprint(entry),
        "owner": entry.owner,
        "prompt": entry.prompt,
        "options": [{
            "id": option.id,
            "label": option.label,
            "tradeoff": option.tradeoff,
        } for option in entry.options],
        "recommendation": {
            "optionId": entry.recommendation.option_id,
            "rationale": entry.recommendation.rationale,
        },
        "falsifier": entry.falsifier,
        "evidence": list(entry.evidence),
        **({"testingPlan": entry.testing_plan} if entry.testing_plan else {}),
        **({"problems": list(entry.problems)} if entry.problems else {}),
    }


def _question_search_text(entry) -> str:
    return " ".join((
        entry.id,
        entry.owner,
        entry.prompt,
        *(value for option in entry.options
          for value in (option.id, option.label, option.tradeoff)),
        entry.recommendation.option_id,
        entry.recommendation.rationale,
        entry.falsifier,
        *entry.evidence,
        *(value for case in entry.testing_plan for value in case.values()),
    ))
def _test_review_packets(workstreams: object, node_indexes: dict[str, int]) -> list[dict]:
    """Project explicit test-review discussions onto their owning Stories.

    Test packets are coordination records, not Story lifecycle.  The compact
    parser deliberately recognizes only the durable marker and bounded fields
    written by the testing-agent policy; ordinary proposals remain ordinary
    workstream discussion.
    """
    if not isinstance(workstreams, dict):
        return []
    streams = workstreams.get("workstreams", [])
    discussions = workstreams.get("discussions", [])
    if not isinstance(streams, list) or not isinstance(discussions, list):
        return []
    stories_by_stream = {
        stream.get("id"): stream.get("storyIds", [])
        for stream in streams
        if isinstance(stream, dict) and isinstance(stream.get("id"), str)
        and isinstance(stream.get("storyIds"), list)
    }
    def field(body: str, label: str, default: str = "") -> str:
        match = re.search(rf"(?:^|\n){re.escape(label)}:[ \t]*([^\r\n]+)", body,
                          flags=re.IGNORECASE)
        return match.group(1).strip() if match else default

    ordered = sorted(
        (entry for entry in discussions if isinstance(entry, dict)),
        key=lambda entry: (str(entry.get("createdAt", "")), str(entry.get("id", ""))),
    )
    fingerprint_labels = (
        "Proposal ID", "Story", "Test Risk", "Goal",
        "Selectors", "Bounds", "Evidence", "Defect", "Challenge", "Opportunity",
        "Source boundary", "Falsifiers", "Environment", "Executor",
    )
    canonical_labels = (*fingerprint_labels, "State", "Outcome", "Phase", "Elapsed")

    def packet_fingerprint(body: str) -> str:
        canonical = {label: field(body, label) for label in fingerprint_labels}
        return hashlib.sha256(json.dumps(
            canonical, ensure_ascii=False, sort_keys=True, separators=(",", ":")
        ).encode("utf-8")).hexdigest()

    proposal_keys: dict[str, tuple[str, str, str]] = {}
    for discussion in ordered:
        body = discussion.get("body")
        if isinstance(body, str) and re.match(
            r"\A\s*TEST REVIEW PACKET(?:\s|\n|$)", body, flags=re.IGNORECASE
        ):
            proposal_keys[str(discussion.get("id", ""))] = (
                field(body, "Proposal ID"), field(body, "Story"), packet_fingerprint(body)
            )

    verdicts: dict[tuple[str, str, str], list[dict]] = {}
    for discussion in ordered:
        body = discussion.get("body")
        if not isinstance(body, str) or not re.match(
            r"\A\s*TEST REVIEW VERDICT(?:\s|\n|$)", body, flags=re.IGNORECASE
        ):
            continue
        proposal = field(body, "Proposal ID")
        story_id = field(body, "Story")
        fingerprint = field(body, "Packet fingerprint").lower()
        reviewer_session = field(body, "Reviewer session")
        verdict = field(body, "Verdict").upper()
        required = ("Proposal ID", "Story", "Packet fingerprint", "Reviewer session", "Verdict")
        unique = all(len(re.findall(
            rf"(?:^|\n){re.escape(label)}:[ \t]*[^\r\n]+", body, flags=re.IGNORECASE
        )) == 1 for label in required)
        reply_to = str(discussion.get("replyTo", ""))
        key = (proposal, story_id, fingerprint)
        if (unique and proposal and story_id and reviewer_session
                and re.fullmatch(r"[0-9a-f]{64}", fingerprint)
                and verdict in {"PASS", "REPAIR", "RESTRICTED"}
                and proposal_keys.get(reply_to) == key):
            verdicts.setdefault(key, []).append({
                "verdict": verdict,
                "reviewer": str(discussion.get("author", ""))[:300],
                "reviewerSession": reviewer_session[:300],
                "reviewedAt": str(discussion.get("createdAt", ""))[:40],
            })
    packets = []
    for discussion in ordered:
        body = discussion.get("body")
        if not isinstance(body, str) or not re.match(
            r"\A\s*TEST REVIEW PACKET(?:\s|\n|$)", body, flags=re.IGNORECASE
        ):
            continue
        workstream_id = discussion.get("workstreamId")
        story_ids = stories_by_stream.get(workstream_id, [])
        proposal = field(body, "Proposal ID")
        story_id = field(body, "Story")
        supplied_fingerprint = field(body, "Packet fingerprint").lower()
        computed_fingerprint = packet_fingerprint(body)
        identity_valid = bool(
            proposal and story_id and story_id in story_ids
            and supplied_fingerprint == computed_fingerprint
            and all(field(body, label) for label in fingerprint_labels)
        )
        # A malformed packet in a single-Story lane is still visible as
        # invalid evidence. Multi-Story packets must name their target; guessing
        # there would recreate the old fan-out bug.
        if not story_id and len(story_ids) == 1:
            story_id = story_ids[0]
        if story_id not in story_ids:
            continue
        node_index = node_indexes.get(story_id)
        if node_index is None:
            continue
        required_labels = (*canonical_labels, "Packet fingerprint")
        duplicate_field = any(len(re.findall(
            rf"(?:^|\n){re.escape(label)}:[ \t]*[^\r\n]+", body, flags=re.IGNORECASE
        )) != 1 for label in required_labels)
        risk_value = field(body, "Test Risk").upper()
        risk_valid = risk_value in {"A", "B", "C"}
        risk = risk_value if risk_valid else "C"
        design_state = field(body, "State", "under-review").lower()
        outcome = field(body, "Outcome", "pending").lower()
        proposal_author = str(discussion.get("author", "")).strip().casefold()
        executor_identity = field(body, "Executor").strip().casefold()
        matching_verdicts = [value for value in verdicts.get(
            (proposal, story_id, computed_fingerprint), []
        ) if proposal_author and executor_identity and value["reviewer"].strip().casefold()
             and value["reviewer"].strip().casefold() != proposal_author
             and value["reviewer"].strip().casefold() != executor_identity]
        review = matching_verdicts[-1] if matching_verdicts else None
        verdict_value = review["verdict"] if review else "PENDING"
        effective_state = design_state
        valid_states = {"preparing", "under-review", "ready", "running", "finished",
                        "snagged", "invalidated"}
        valid_outcomes = {"pending", "pass", "expected-red", "unexpected-fail",
                          "partial", "inconclusive", "infrastructure-failure",
                          "cancelled", "invalidated"}
        if (not identity_valid or duplicate_field or not risk_valid
                or design_state not in valid_states or outcome not in valid_outcomes):
            effective_state = "invalidated"
            outcome = "invalidated"
        elif risk in {"B", "C"} and verdict_value != "PASS":
            effective_state = (
                "unauthorized-execution"
                if design_state in {"running", "finished"}
                else "under-review" if design_state == "ready" else design_state
            )
        packets.append({
                "id": str(discussion.get("id", ""))[:300],
                "proposal": proposal[:200],
                "fingerprint": computed_fingerprint,
                "n": node_index,
                "storyId": story_id,
                "workstreamId": str(workstream_id or "")[:300],
                "risk": risk,
                "verdict": verdict_value,
                "state": effective_state,
                "designState": design_state,
                "outcome": outcome,
                "snag": field(body, "Snag")[:1000],
                "goal": field(body, "Goal"),
                "selectors": field(body, "Selectors"),
                "bounds": field(body, "Bounds"),
                "evidence": field(body, "Evidence"),
                "defect": field(body, "Defect"),
                "challenge": field(body, "Challenge"),
                "opportunity": field(body, "Opportunity"),
                "author": str(discussion.get("author", ""))[:300],
                "reviewer": review["reviewer"] if review else "",
                "reviewerSession": review["reviewerSession"] if review else "",
                "reviewedAt": review["reviewedAt"] if review else "",
                "executor": field(body, "Executor"),
                "sourceBoundary": field(body, "Source boundary"),
                "falsifiers": field(body, "Falsifiers"),
                "environment": field(body, "Environment"),
                "phase": field(body, "Phase"),
                "elapsed": field(body, "Elapsed"),
                "createdAt": str(discussion.get("createdAt", ""))[:40],
                "body": body[:20000],
                "bodyTruncated": len(body) > 20000,
            })
    return packets

def _feedback_counts(cfg: Config, root: Path) -> dict:
    """Feedback per capability tail for the rail; nothing when there is none."""
    from ..feedback import feedback_by_capability, ledger_path
    try:
        if not cfg.feedback_sources() and not ledger_path(cfg, root).exists():
            return {}
        counts = feedback_by_capability(cfg, root)
    except (OSError, UnicodeError, ValueError, RecursionError):
        return {}  # the feedback page reports an unreadable ledger
    return {capability.split(":", 1)[-1]: entry for capability, entry in counts.items()}


def _friction_patterns(cfg: Config, root: Path) -> list[dict]:
    """Latest recorded pattern evidence, if the optional feedback ledger is readable."""
    from ..feedback import latest_patterns, read_ledger
    try:
        patterns = latest_patterns(read_ledger(cfg, root))
    except (OSError, UnicodeError, ValueError, RecursionError):
        return []
    return [patterns[pattern_id] for pattern_id in sorted(patterns)
            if patterns[pattern_id]["active"]]


def render(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    # Manual highlights remain supported; deterministic recommendations augment
    # them when the priority engine is enabled.
    recommended = set(cfg.get("render.recommended", []))
    recommended.update(item.id for item in priority_items(graph))
    assessment_items = graph.assessment.get("items", {})
    portfolio = graph.assessment.get("portfolio", {})
    portfolio_lane = {}
    if isinstance(portfolio, dict):
        for lane in ("small", "anchors", "defects", "questions", "occupied", "blocked"):
            for item_id in portfolio.get(lane, []):
                portfolio_lane.setdefault(item_id, lane)
    nodes, idx = [], {}
    cluster_level = cfg.get("sources.spec_tree.cluster_level", "")
    cluster_titles: dict[str, str] = {}
    items = sorted(graph.items, key=lambda i: i.id)
    story_aliases, historical_question_ids, historical_questions, alias_warnings = \
        load_story_aliases(root, cfg, {item.id for item in items})
    provide_detail = object_detail_provider(root)
    for it in items:
        if it.id in idx:
            continue
        idx[it.id] = len(nodes)
        cap_tail, epic_title = _top_group(graph, it.group)
        epic_key = ""
        if cluster_level:
            cap_tail, cluster_title = _cluster_group(graph, it.group, cluster_level)
            cluster_titles.setdefault(cap_tail, cluster_title)
            epic_key, epic_title = _epic_group(graph, it.group, cluster_level)
        raw_assessment = assessment_items.get(it.id, {}) \
            if isinstance(assessment_items, dict) else {}
        assessment = _assessment_profile(raw_assessment)
        assessed_band = assessment.get("band")
        if assessment:
            # Unknown assessed size must look unknown, not silently inherit an
            # M-ish default or the authored estimate that failed assessment.
            w = ASSESSED_W.get(assessed_band, ASSESSED_W["XS"])
        else:
            w = APPETITE_W.get(it.appetite or "", DEFAULT_W)
        detail = provide_detail(it)
        node = {
            "id": it.id,
            "s": it.id.split(":", 1)[1].split("/")[-1],
            "t": it.title,
            "summary": (it.one_liner or "")[:240],
            "st": it.status,
            # codex-sequence-2026-08-08: one lifecycle role map across views.
            "g": _visual_group(cfg, it.status),
            "c": cap_tail,
            "e": epic_title[:40],
            **({"ek": epic_key} if cluster_level else {}),
            "r": it.release or "",
            "role": it.role,
            "tags": list(it.tags),
            "facets": {name: list(values) for name, values in it.facets.items()},
            "stage": next(iter(it.facets.get("stage", [])), ""),
            # Keep structural ownership intact for hierarchy views. ``c`` and
            # ``e`` are compact display labels; neither can reconstruct a
            # deep or project-configured group tree after rendering.
            "group": it.group or "",
            "p": it.source.get("path", ""),
            # Renderer-neutral dossier data is the same contract consumed by
            # Developer Flow. Compact legacy fields may project from this
            # object, but they may not become a second source of truth.
            "detail": detail,
            "rs": detail["sections"].get("reviewSteps"),
            "acx": detail["sections"].get("acceptance"),
            "dod": detail["sections"].get("definitionOfDone"),
            "blockers": detail["sections"].get("blockers"),
            "nextAction": detail["sections"].get("nextAction"),
            # codex-sequence-2026-08-08: visible canonical on-drive story link.
            "h": _source_href(root, cfg, it.source.get("path")),
            "w": round(0.72 + 0.36 * w, 2),
            # Activity comes from a checked-in file a human may have edited, and these
            # values are interpolated into the page — coerce to ints, never pass through.
            "ac": _int(it.activity.get("commits")),
            "am": _int(it.activity.get("mentions")),
            "ts": _int(it.activity.get("last_touched")),
            # codex-sequence-2026-08-08: one portable, renderer-owned search
            # index covers authored item text and the full group ancestry. Live
            # activity is appended below after its graph records are resolved.
            "q": " ".join(str(value) for value in (
                it.title,
                it.id,
                it.one_liner or "",
                it.status,
                it.release or "",
                it.role,
                " ".join(it.tags),
                " ".join(
                    value for values in it.facets.values() for value in values
                ),
                _group_search_text(graph, it.group),
                it.source.get("path", ""),
            ) if value),
        }
        progress = _progress(it.progress)
        if progress:
            node["pg"] = progress
            node["q"] += " " + " ".join(
                event["detail"] + " " + event["source"]
                for event in progress.get("events", [])
            )
        if it.id in recommended:
            node["rec"] = 1
        if assessment:
            node["assess"] = dict(assessment, lane=portfolio_lane.get(it.id, ""))
        if it.priority:
            node["pr"] = it.priority.get("rank")
            node["ps"] = it.priority.get("score")
            node["pw"] = it.priority.get("rationale", "")
            node["pu"] = it.priority.get("components", {}).get(
                "target_dependents", 0
            )
            defect = it.priority.get("defect")
            if isinstance(defect, dict):
                components = defect.get("components", {})
                node["dr"] = defect.get("rank")
                node["dw"] = defect.get("rationale", "")
                node["dt"] = components.get("target_impact", 0)
                node["dd"] = components.get("total_dependents", 0)
                node["dl"] = defect.get("lineage", "story-only")
                node["q"] += " " + str(defect.get("rationale", ""))
        nodes.append(node)

    # codex-sequence-2026-08-08: Foundation groups are explicit non-work nodes.  They deliberately have
    # no status, activity, hard edges, or priority; their only purpose is to
    # make the DAG's declared structural-root relationships inspectable.
    foundations = sorted(
        (group for group in graph.groups if group.kind == "foundation"),
        key=lambda group: group.id,
    )
    for group in foundations:
        source = group.meta.get("source", {}) if isinstance(group.meta, dict) else {}
        source_path = source.get("path", "") if isinstance(source, dict) else ""
        summary = group.meta.get("summary", "") if isinstance(group.meta, dict) else ""
        idx[group.id] = len(nodes)
        nodes.append({
            "id": group.id,
            "s": group.id.split(":", 1)[1],
            "t": group.title[:80],
            "summary": str(summary)[:240],
            "st": "foundation",
            "g": "foundation",
            "c": "foundations",
            "e": "Structural root",
            "r": "",
            "role": "reference",
            "tags": [],
            "facets": {},
            "stage": "",
            "p": source_path,
            "h": _source_href(root, cfg, source_path) if source_path else "",
            "w": 1.35,
            "ac": 0,
            "am": 0,
            "ts": 0,
            "foundation": 1,
            "q": f"{group.id} {group.title} {summary} foundation Structural root",
        })

    edges = []
    for it in items:
        j = idx[it.id]
        for dep in it.deps:
            i = idx.get(dep)
            if i is not None:
                edges.append([i, j])

    # codex-sequence-2026-08-08: typed lineage is visible but deliberately not
    # included in DATA.edges, which remains the hard-prerequisite readiness graph.
    relations = []
    for it in items:
        source = idx[it.id]
        for relation in it.relations:
            target = idx.get(relation.target)
            if target is not None:
                relations.append([source, target, relation.kind])

    # codex-sequence-2026-08-08: activity stays a switchable overlay. Explicit
    # relatedStoryIds create work-link pulses; ordinary graph edges only receive
    # one/both-active emphasis and never claim that the relation itself is edited.
    work = []
    work_links = []
    for entry in sorted(
        graph.active_work,
        key=lambda value: (value.story_id, value.agent, value.task),
    ):
        node_index = idx.get(entry.story_id)
        if node_index is None:
            continue
        work_index = len(work)
        queue_entry = {
            "n": node_index,
            "agent": entry.agent,
            "task": entry.task,
            "state": entry.state,
            "done": entry.completed,
            "total": entry.total,
            "startedAt": entry.started_at or "",
            "updatedAt": entry.updated_at,
            "staleAt": entry.stale_at,
            "checkpoint": entry.checkpoint or "",
            "blockedBy": entry.blocked_by,
        }
        if entry.team_members:
            queue_entry["team"] = [{
                "name": member.name,
                "vendor": member.vendor or "",
                "tier": member.model_tier or "",
                "local": member.local,
            } for member in entry.team_members]
        if entry.vendor:
            queue_entry["vendor"] = entry.vendor
        if entry.model_tier:
            queue_entry["tier"] = entry.model_tier
        if entry.local:
            queue_entry["local"] = True
        if entry.tests_run is not None:
            queue_entry["testsRun"] = entry.tests_run
            queue_entry["testsPassed"] = entry.tests_passed
        if entry.progress_done is not None:
            queue_entry["progressDone"] = entry.progress_done
            queue_entry["progressTotal"] = entry.progress_total
        work.append(queue_entry)
        nodes[node_index].setdefault("aw", []).append(work_index)
        # codex-sequence-2026-08-08: activity is searchable without becoming
        # lifecycle or priority truth. Keep every human-facing text field.
        nodes[node_index]["q"] += " " + " ".join(filter(None, (
            entry.agent,
            entry.task,
            entry.state,
            entry.checkpoint or "",
            entry.updated_at,
            entry.started_at or "",
            entry.stale_at,
            " ".join(entry.blocked_by),
        )))
        for related_id in entry.related_story_ids:
            related_index = idx.get(related_id)
            if related_index is not None:
                work_links.append([work_index, related_index])

    # Explicit checkpoint chronology is the only authority for an agent trail.
    # Dependency proximity and layout adjacency are intentionally ignored: a
    # pretty inferred route would be a fabricated work record.
    trail_limit = cfg.get("activity.trail_rounds", 5)
    activity_by_agent: dict[str, list] = {}
    for entry in graph.active_work:
        if entry.story_id in idx:
            activity_by_agent.setdefault(entry.agent, []).append(entry)
    agent_trails = []
    for agent, entries in sorted(activity_by_agent.items()):
        checkpoints = []
        for entry in sorted(
            entries,
            key=lambda value: (
                value.updated_at, value.story_id, value.task, value.state,
            ),
        ):
            point = {
                "n": idx[entry.story_id],
                "at": entry.updated_at,
                "state": entry.state,
                "task": entry.task,
            }
            if checkpoints and checkpoints[-1]["n"] == point["n"]:
                checkpoints[-1] = point
            else:
                checkpoints.append(point)
        checkpoints = checkpoints[-trail_limit:]
        if len(checkpoints) >= 2:
            agent_trails.append({"agent": agent, "points": checkpoints})

    test_reviews = _test_review_packets(graph.workstreams, idx)
    for packet_index, packet in enumerate(test_reviews):
        node = nodes[packet["n"]]
        node.setdefault("tr", []).append(packet_index)
        node["q"] += " " + " ".join(filter(None, (
            "test review", packet["proposal"], packet["risk"],
            packet["verdict"], packet["state"], packet["outcome"],
            packet["snag"], packet["goal"], packet["selectors"], packet["defect"],
        )))

    # Questions are explicit researched decisions, not a spelling of "blocked".
    # Keeping them separate lets a question survive stale/completed work and lets
    # operational blockers remain honest.
    questions = []
    historical_question_payloads = []
    historical_by_id = {item["id"]: item for item in historical_questions}
    for entry in sorted(graph.owner_questions, key=lambda value: value.id):
        candidate_disposition = historical_by_id.get(entry.id)
        disposition = (candidate_disposition
                       if candidate_disposition
                       and candidate_disposition["story_id"] == entry.story_id else None)
        target_story = (disposition["canonical_target"] if disposition
                        else story_aliases.get(entry.story_id, entry.story_id))
        node_index = idx.get(target_story)
        if node_index is None:
            continue
        if disposition is not None:
            historical = _question_payload(entry, node_index)
            historical.update({"canonicalTarget": target_story, "status": "historical",
                               "sourceReason": disposition["source_reason"]})
            historical_question_payloads.append(historical)
            continue
        question_index = len(questions)
        questions.append(_question_payload(entry, node_index))
        nodes[node_index].setdefault("oq", []).append(question_index)
        nodes[node_index]["q"] += " " + _question_search_text(entry)

    # Accepted decisions are repo-authoritative history, not open questions.
    # Keep the question snapshot in the static payload so a reader can judge an
    # answer without relying on a mutable activity feed that may have moved on.
    decisions = []
    for entry in sorted(
        graph.owner_decisions,
        key=lambda value: (value.question.id, value.revision),
    ):
        question = entry.question
        node_index = idx.get(story_aliases.get(question.story_id, question.story_id))
        if node_index is None:
            continue
        decision_index = len(decisions)
        serialized = _question_payload(question, node_index)
        serialized.update({
            "fingerprint": entry.fingerprint,
            "revision": entry.revision,
            "answeredAt": entry.answered_at,
            "answeredBy": entry.answered_by,
            "kind": entry.kind,
            "optionId": entry.option_id,
            "text": entry.text,
            **({"supersedes": entry.supersedes} if entry.supersedes is not None else {}),
            **({"superseded": entry.superseded} if entry.superseded else {}),
            **({"includedCaseIds": entry.included_case_ids} if question.testing_plan else {}),
            **({"comment": entry.comment} if entry.comment else {}),
            **({"optionComments": entry.option_comments} if entry.option_comments else {}),
        })
        decisions.append(serialized)
        nodes[node_index].setdefault("od", []).append(decision_index)
        nodes[node_index]["q"] += " " + " ".join(filter(None, (
            _question_search_text(question),
            entry.fingerprint,
            str(entry.revision),
            entry.answered_at,
            entry.answered_by,
            entry.kind,
            entry.option_id,
            entry.text,
            entry.comment,
            " ".join((entry.option_comments or {}).values()),
        )))

    caps: dict[str, dict] = {}
    done = cfg.done_statuses()
    for it in (item for item in items if item.role == "delivery"):
        cap_tail, _ = _cluster_group(graph, it.group, cluster_level)
        caps.setdefault(cap_tail, {"total": 0, "shipped": 0})
        caps[cap_tail]["total"] += 1
        if it.status in done:
            caps[cap_tail]["shipped"] += 1
    # codex-sequence-2026-08-08: foundation nodes are Structure-lens relation
    # targets, not deliverable capabilities with a fake 0/N progress bar.

    planning = dict(graph.priority.get("planning", {}))
    if bool(cfg.get("planning.enabled", False)):
        planning["enabled"] = True
        planning["ranked"] = bool(cfg.get("priority.enabled", False))
    planning["baseTargets"] = graph.priority.get("base_targets", [])
    planning["effectiveTargets"] = graph.priority.get("effective_targets", [])
    foundation_tiers = {}
    tier_path = cfg.get("render.foundation_tiers_path", "")
    if tier_path:
        tier_file = (root / tier_path).resolve()
        if not tier_file.is_relative_to(root.resolve()):
            raise ValueError("foundation tiers path escapes repository")
        tiers = json.loads(tier_file.read_text(encoding="utf-8"))
        if not isinstance(tiers, dict):
            raise ValueError("foundation tiers must be an object")
        for tier, epics in tiers.items():
            if tier.startswith("_"):
                continue
            if not isinstance(epics, list) or any(not isinstance(epic, str) for epic in epics):
                raise ValueError("foundation tiers must map tier names to epic IDs")
            for epic in epics:
                foundation_tiers[epic if epic.startswith("epic:") else "epic:" + epic] = tier
    rendered_groups = []
    for group in sorted(graph.groups, key=lambda value: value.id):
        entry = {
            "id": group.id,
            "kind": group.kind,
            "title": group.title,
            "parent": group.parent or "",
        }
        if isinstance(group.meta, dict) and (group.meta.get("foundational") is True
                or any(str(tag).lower() in {"foundation", "foundational"}
                       for tag in (group.meta.get("tags") if isinstance(group.meta.get("tags"), list) else []))):
            entry["foundational"] = True
        source = group.meta.get("source", {}) if isinstance(group.meta, dict) else {}
        source_path = source.get("path", "") if isinstance(source, dict) else ""
        if group.id in foundation_tiers:
            entry["foundationTier"] = foundation_tiers[group.id]
        if source_path:
            source_file = (root / source_path).resolve()
            if source_file.is_relative_to(root.resolve()):
                try:
                    entry["purpose"] = source_file.read_text(encoding="utf-8")
                    plans_file = source_file.parent / "planning" / "plans.md"
                    if plans_file.resolve().is_relative_to(root.resolve()) and plans_file.is_file():
                        entry["plans"] = plans_file.read_text(encoding="utf-8")
                except (OSError, UnicodeError):
                    pass
            entry["p"] = source_path
            entry["h"] = _source_href(root, cfg, source_path)
        summary = group.meta.get("summary") if isinstance(group.meta, dict) else None
        if isinstance(summary, str) and summary:
            entry["summary"] = summary[:240]
        rendered_groups.append(entry)

    data = {
        "projectId": project_identity(graph, cfg),
        "projectIdConfigured": project_identity_is_configured(cfg),
        "storyAliases": story_aliases,
        "historicalQuestions": historical_question_payloads,
        "warnings": list(graph.warnings) + alias_warnings,
        "engineVersion": __version__,
        "renderId": _current_render_id(),
        "nodes": nodes,
        "orderedStageLayout": cfg.get("render.ordered_stage_layout", False),
        "stageOrder": [stage["id"] for stage in cfg.stages()],
        "journeys": load_journeys(root, nodes, story_aliases),
        "projectDocuments": [
            item.id for path in cfg.get("render.project_documents", [])
            for item in items
            if item.role == "reference" and item.source.get("path") == path
        ],
        "tagColors": cfg.get("render.tag_colors", {}),
        "feedback": _feedback_counts(cfg, root),
        "groups": rendered_groups,
        "edges": edges,
        "relations": relations,
        "work": work,
        "workLinks": work_links,
        "agentTrails": agent_trails,
        "testReviews": test_reviews,
        "questions": questions,
        "unlistedQuestions": unlisted_questions(graph),
        "questionAttention": question_attention_summary(graph),
        "decisions": decisions,
        # Accepted owner planning course is inspectable in static mode. Writes
        # remain available only through the guarded loopback service.
        "planning": planning,
        "workstreams": graph.workstreams,
        "caps": caps,
        "areas": cfg.areas() or ([
            {"id": level, "title": level.replace("-", " ").title(), "facet": level,
             "values": sorted({value for item in items for value in item.facets.get(level, [])})}
            for level in cfg.get("sources.spec_tree.levels", [])
            [:cfg.get("sources.spec_tree.levels", []).index(cluster_level)]
        ] if cluster_level else []),
        "sourceAreas": cfg.source_areas(),
        # deterministic "now": the newest activity in the graph, never wall clock
        "now": max((n["ts"] for n in nodes), default=0),
        "velocity": velocity_payload(velocity_summary(graph, cfg, root)),
    }
    friction_patterns = _friction_patterns(cfg, root)
    if friction_patterns:
        data["friction"] = {"patterns": friction_patterns}
    if cluster_level:
        data["clusterTitles"] = cluster_titles
        data["clusterLevel"] = cluster_level
    if cfg.get("radar.enabled", False):
        from .radar import summary
        data["radar"] = summary(root)
    if graph.assessment:
        data["assessment"] = {
            "schema": graph.assessment.get("schema"),
            "method": graph.assessment.get("method"),
            "portfolio": portfolio if isinstance(portfolio, dict) else {},
        }
    # codex-sequence-2026-08-08: Default output is portable and root-free.
    # The documented Obsidian integration remains an explicit local-vault opt-in.
    if cfg.get("render.obsidian_links", False):
        data["root"] = str(root)
    repo_url = cfg.get("render.repo_url", "")
    if repo_url:
        data["repo"] = repo_url

    title = cfg.get("render.title", "") or f"{cfg.get('project.name', 'project')} — constellation"
    payload = json.dumps(data, separators=(",", ":"), ensure_ascii=False)
    payload = (
        payload.replace("</", "<\\/")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )
    # Substitute in ONE pass. Replacing sequentially lets the first substitution's
    # output be re-scanned by the second: a title containing the literal "__DATA__"
    # smuggled the whole JSON payload into the HTML body, outside the script element,
    # where node titles are not HTML-escaped.
    substitutions = {
        "__TITLE__": html.escape(title, quote=True),
        "__DATA__": payload,
        "@@BOOT_BUNDLE@@": _script_safe(_frontend_text("web/constellation-boot.js")),
        "@@REACT_BUNDLE@@": _script_safe(_frontend_text("web/constellation.js")),
    }
    rendered = re.sub(
        "|".join(re.escape(token) for token in substitutions),
        lambda match: substitutions[match.group(0)],
        _template_text(cfg),
    )
    return {"constellation.html": rendered}

"""vizzer.toml loading via a bundled TOML-subset parser (stdlib-only, py3.10-safe).

Supported subset — this is the config contract, full TOML is deliberately out:
  comments (#), [section] / [a.b], [[array-of-tables]] (single-segment name),
  key = "string" | true | false | integer | ["strings", ...].
"""
from __future__ import annotations

import copy
import re
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from .model import ITEM_ROLES


COPY_AUTHOR = re.compile(r"[A-Za-z0-9._-]{1,64}")
SOURCE_AREA_ROLES = {"delivery", "knowledge", "planning", "evidence", "operations"}
SOURCE_AREA_ADAPTERS = {
    "spec_tree", "loose_docs", "ledgers", "todos", "conflicts", "none",
}
REVIEW_OPERATION_ACTIONS = {"launch", "check"}
REVIEW_OPERATION_FIELDS = {
    "adapter", "operation", "action", "argv", "fixture_input", "liveness",
    "build_identity", "timeout_seconds",
}
_REVIEW_ID_RE = re.compile(r"[a-z0-9][a-z0-9._-]{0,79}")
_REVIEW_INPUT_RE = re.compile(r"[A-Za-z][A-Za-z0-9_-]{0,79}")
_REVIEW_PLACEHOLDER_RE = re.compile(
    r"\{(?:fixture|brief|launch|inputs\.([A-Za-z][A-Za-z0-9_-]{0,79}))\}"
)


def is_automated_reviewer(name: str) -> bool:
    return name.endswith(".auto")


class ConfigError(Exception):
    pass


DEFAULT_STATUSES = [
    # codex-sequence-2026-08-08: roles make dashboard lifecycle buckets data.
    {"name": "idea", "emoji": "💡", "done": False, "role": "ready"},
    {"name": "backlog", "emoji": "📋", "done": False, "role": "ready"},
    {"name": "specced", "emoji": "📝", "done": False, "role": "ready"},
    {"name": "ready", "emoji": "🟢", "done": False, "role": "ready"},
    {"name": "building", "emoji": "🔧", "done": False, "role": "active"},
    {"name": "in-flight", "emoji": "✈️", "done": False, "role": "active"},
    {"name": "bug-gap", "emoji": "🐛", "done": False, "role": "active"},
    {"name": "shipped", "emoji": "✅", "done": True, "role": "done"},
    {"name": "verified", "emoji": "🏁", "done": True, "role": "done"},
    {"name": "parked", "emoji": "⏸️", "done": False, "role": "hold"},
    {"name": "unknown", "emoji": "❔", "done": False, "role": "ready"},
]

DEFAULTS = {
    "agent_time": {"enabled": True, "test_log": "~/.claude/test-run-log.jsonl"},
    "sizes": {"enabled": True, "path": "vizzer/story-sizes.json",
              "model": "claude-sonnet-5-5", "per_request": 15, "daily_limit": 200},
    "story_chat": {"enabled": True, "agent": "claude",
                   "claude_model": "claude-sonnet-5-5", "codex_model": "gpt-6.1-terra"},
    "radar": {"enabled": False},
    "project": {"name": "project", "id": ""},
    "vision": {"path": ""},
    # Zero preserves portable ephemeral binding; projects may pin a bookmarkable
    # loopback port without teaching every invocation the number.
    "server": {"port": 0},
    "ci": {"github": True},
    # LocalCluster is intentionally a local, read-only observation source.
    "cluster_load_url": "http://127.0.0.1:8089/_llm-switcher/machines",
    "sources": {
        "spec_tree": {"enabled": False, "glob": "", "levels": [],
                      "item_kind": "story", "cluster_level": "", "dag_import": "",
                      "foundation_index": "",
                      "product_tags": []},
        "ledgers": {"enabled": False, "glob": "thoughts/ledgers/CONTINUITY_*.md"},
        "loose_docs": {"enabled": False, "globs": [], "item_role": "reference"},
        "todos": {"enabled": False, "globs": ["TODO.md"]},
        "conflicts": {"enabled": False, "path": "vizzer/conflicts.json"},
    },
    "velocity": {"timezone": "UTC", "window_days": 28, "rolling_days": 7,
                 "visible_roots": ["src/"],
                 "log_path": "vizzer/velocity-log.jsonl",
                 "owner_builds_path": "vizzer/owner-builds.jsonl",
                 "merges_path": "vizzer/velocity-merges.json"},
    "friction": {"attempts_path": "", "sessions_path": "vizzer/session-touches.json"},
    "render": {"output_dir": "vizzer/views", "foundation_tiers_path": "",
               "releases": ["R0", "R1", "R2", "R3"],
               "story_aliases": "", "background_project_id": "",
               "recommended": [], "project_documents": [],
               "obsidian_links": False, "ordered_stage_layout": False, "title": ""},
    # Optional precompiled developer-object graph. Core has no Node/React runtime.
    "developer_flow": {
        "enabled": False,
        "materialization_cap": 1_200,
        "direction": "RIGHT",
        "views_path": "vizzer/developer-views.json",
    },
    "reconcile": {"precedence": [
                      "spec_tree", "dag_import", "ledgers", "todos", "conflicts",
                      "loose_docs",
                  ],
                  # codex-sequence-2026-08-08: optional field-specific migration seam.
                  "dependency_authority": "", "group_parent_authority": "",
                  "retire_empty_groups": [],
                  "mention_globs": [], "staleness_days": 14},
    "archive": {"adapters": ["todos"]},
    # codex-sequence-2026-08-08: target-scoped, explainable uptake; opt-in.
    "priority": {
        "enabled": False,
        "target_manifest": "",
        "target_items": [],
        "target_milestones": [],
        "target_releases": [],
        "limit": 10,
        "eligible_roles": ["ready", "active", "regression"],
        "exclude_flags": ["blocked", "triage", "needs-triage", "stale"],
        "role_bias": {"regression": 80, "active": 50, "ready": 0},
    },
    # Delivery assessment is orthogonal to uptake priority. It normalizes the
    # authored appetite, records uncertainty/evidence, and proposes a feasible
    # mixed-size portfolio without inventing an AI productivity multiplier.
    "assessment": {
        "enabled": False,
        "signals_path": "vizzer/assessment-signals.json",
        "small_limit": 4,
        "anchor_limit": 2,
        "question_limit": 1,
        "verification_globs": ["tests/**/*", "test/**/*", "tests-ui/**/*"],
    },
    # Accepted owner course changes compose over target authority; they never
    # rewrite story headers, lifecycle, releases, or dependency edges.
    "planning": {"enabled": False,
                 "overlay_path": "vizzer/planning-overlay.json"},
    # Accepted owner answers are source input in a separate audited ledger.
    "questions": {
        "enabled": True,
        "answers_path": "vizzer/question-answers.json",
        "age_budget_hours": 72,
        "age_budget_hard_fail": False,
    },
    "feedback": {
        "ledger_path": "vizzer/feedback-ledger.json",
        "cache_dir": "vizzer/.feedback-cache",
        "theme_ledger_path": "vizzer/feedback-themes.json",
    },
    # Interface-copy tracking is opt-in: projects without an adapter retain the
    # lightweight core configuration and report the inventory as unavailable.
    "interface_copy": {
        "adapter": "",
        "catalog_path": "",
        "languages": [],
        "ref": "",
        "confirmation_ledger_path": "vizzer/interface-copy-confirmations.json",
        "register_path": "vizzer/interface-copy-register.jsonl",
    },
    "help_briefs": {
        "output_dir": "vizzer/help-briefs",
        "wiki_dir": "wiki",
    },
    # One explicit `autosync` run merges remote/branch into this checkout, and
    # only while it sits on checkout_branch. The host schedules the runs.
    "autosync": {"enabled": False, "remote": "origin", "branch": "main",
                 "checkout_branch": ""},
    # Provider lanes select which future agent session should discuss a Story.
    "discussions": {"queue_path": "vizzer/discussion-queue.json"},
    # codex-sequence-2026-08-08: optional live-work lens, isolated from priority.
    "activity": {"path": "", "stale_after_minutes": 120, "trail_rounds": 5},
    # Durable workstream intent is repo data; leased live sessions are local runtime.
    "workstreams": {
        "enabled": False,
        "definitions_path": "vizzer/workstreams.json",
        "runtime_path": ".vizzer/runtime/sessions.json",
        "lease_minutes": 30,
    },
    # Local public-session excerpts are opt-in because transcript discovery is
    # machine-local even though reasoning, tool arguments, and outputs are not
    # imported. Generated archives stay below vizzer/.
    "session_history": {"enabled": False, "checkout_roots": []},
    # Review plans are authored acceptance instructions. Agent and owner runs
    # are append-only evidence in separate per-plan ledgers.
    "reviews": {
        "enabled": False,
        "plans_dir": "vizzer/reviews/plans",
        "runs_dir": "vizzer/reviews/runs",
        "evidence_dir": "vizzer/reviews/evidence",
        "adapters_path": "vizzer/reviews/adapters.json",
        # Off: Vizzer never starts a program for a review. On: it may start the
        # programs declared in [[review_operation]], and nothing else.
        "run_operations": False,
        "staging_dir": "vizzer/reviews/staging",
        "staged_log": "vizzer/reviews/staged-builds.jsonl",
        "build_branches": [],
    },
    "review_operation": [],
    "release": [],
    "perspectives": {
        "enabled": False,
        "register_path": "",
    },
    "agent_ops": {
        "enabled": False,
        "ledger_path": "vizzer/agent-lanes.jsonl",
    },
    # Semantic project map. Folder names are user data, not Vizzer conventions.
    "source_area": [],
    # Optional named navigation slices over any item facet. Array-of-tables is
    # used because the bundled TOML subset deliberately avoids inline objects.
    "area": [],
    # Optional generated semantic history; prose and raw git timestamps are excluded.
    "progress": {"history_path": "", "hot_window_days": 7,
                 "stalled_after_days": 14, "stall_max_days": 90,
                 "backfill_days": 7, "backfill_max_commits_per_story": 48},
}

_KEY_RE = re.compile(r"^([A-Za-z0-9_-]+)\s*=\s*(.+)$")


# codex-sequence-2026-08-08: source-independent lifecycle validation boundary.
def _validate_statuses(statuses: object) -> None:
    """Validate optional lifecycle metadata without constraining source prose.

    A configured vocabulary is authoritative only for its own declarations.
    Source adapters may still encounter an unfamiliar status and record it as
    such; rejecting a whole refresh for a stray document label would break the
    graceful-degradation contract.  ``next`` is therefore validated here, at
    the configuration boundary, rather than while ingesting items.
    """
    if not isinstance(statuses, list) or not statuses:
        raise ConfigError("status vocabulary must be a non-empty table array")

    names: set[str] = set()
    by_name: dict[str, dict] = {}
    for index, status in enumerate(statuses, 1):
        label = f"status #{index}"
        if not isinstance(status, dict):
            raise ConfigError(f"{label} must be a table")
        name = status.get("name")
        if not isinstance(name, str) or not name.strip():
            raise ConfigError(f"{label} needs a non-empty name")
        if name in names:
            raise ConfigError(f"duplicate status name {name!r}")
        names.add(name)
        by_name[name] = status

        for field in ("emoji", "role", "description"):
            if field in status and (
                not isinstance(status[field], str) or not status[field].strip()
            ):
                raise ConfigError(f"status {name!r} {field} must be a non-empty string")
        if "done" in status and not isinstance(status["done"], bool):
            raise ConfigError(f"status {name!r} done must be true or false")

        transitions = status.get("next")
        if transitions is not None:
            if not isinstance(transitions, list) or not all(
                isinstance(target, str) and target.strip() for target in transitions
            ):
                raise ConfigError(
                    f"status {name!r} next must be an array of non-empty status names"
                )
            if len(set(transitions)) != len(transitions):
                raise ConfigError(f"status {name!r} next contains duplicate targets")
            if name in transitions:
                raise ConfigError(f"status {name!r} cannot transition to itself")

    for name, status in by_name.items():
        for target in status.get("next", []):
            if target not in by_name:
                raise ConfigError(
                    f"status {name!r} declares undefined next status {target!r}"
                )
            if status.get("done", False) and not by_name[target].get("done", False):
                raise ConfigError(
                    f"done status {name!r} cannot transition to unfinished {target!r}"
                )


def _validate_stages(stages: object) -> None:
    """Validate the optional ordered story-map backbone."""
    if not isinstance(stages, list):
        raise ConfigError("stage declarations must be a table array")

    ids: set[str] = set()
    for index, stage in enumerate(stages, 1):
        label = f"stage #{index}"
        if not isinstance(stage, dict):
            raise ConfigError(f"{label} must be a table")
        stage_id = stage.get("id")
        if not isinstance(stage_id, str) or not re.fullmatch(r"[a-z0-9-]{1,74}", stage_id):
            raise ConfigError(f"{label} id must be a lowercase slug of at most 74 characters")
        if stage_id in ids:
            raise ConfigError(f"duplicate stage id {stage_id!r}")
        if stage_id == "unstaged":
            raise ConfigError("stage id 'unstaged' is reserved for Stories without a stage")
        ids.add(stage_id)
        title = stage.get("title")
        if not isinstance(title, str) or not title.strip():
            raise ConfigError(f"stage {stage_id!r} title must be a non-empty string")
        if "exit" not in stage:
            continue
        exits = stage["exit"]
        if not isinstance(exits, list):
            raise ConfigError(f"stage {stage_id!r} exit must be a list")
        for condition in exits:
            if not isinstance(condition, str):
                raise ConfigError(f"stage {stage_id!r} exit conditions must be strings")
            text, separator, stories = condition.rpartition(" -> ")
            story_names = [name.strip() for name in stories.split(",")]
            if (not separator or not text.strip() or not stories.strip()
                    or not all(story_names)):
                raise ConfigError(
                    f"stage {stage_id!r} exit must name user terms and at least one Story"
                )


def _strip_comment(line: str) -> str:
    out, in_quotes = [], False
    for ch in line:
        if ch == '"':
            in_quotes = not in_quotes
        if ch == "#" and not in_quotes:
            break
        out.append(ch)
    return "".join(out)


# A quoted string; a backslash keeps the quote after it inside the string.
_QUOTED = r'"(?:\\.|[^"\\])*"'


def _parse_value(raw: str, n: int):
    raw = raw.strip()
    if raw in ("true", "false"):
        return raw == "true"
    if re.fullmatch(r"-?\d+", raw):
        return int(raw)
    if len(raw) >= 2 and raw.startswith('"') and raw.endswith('"'):
        return raw[1:-1]
    if raw.startswith("["):
        if not raw.endswith("]"):
            raise ConfigError(f"line {n}: unterminated array")
        inner = raw[1:-1].strip()
        if not inner:
            return []
        out = []
        # A comma inside quotes belongs to the string (a command argument may hold one).
        parts = re.findall(rf'(?:{_QUOTED}|[^,])+', inner)
        for part in (p.strip() for p in parts if p.strip()):
            if not re.fullmatch(_QUOTED, part):
                raise ConfigError(f"line {n}: arrays may contain only strings")
            out.append(part[1:-1])
        return out
    raise ConfigError(f"line {n}: unsupported value {raw!r}")


def parse_toml_subset(text: str) -> dict:
    root: dict = {}
    target = root
    for n, raw in enumerate(text.splitlines(), 1):
        line = _strip_comment(raw).strip()
        if not line:
            continue
        if line.startswith("[["):
            if not line.endswith("]]"):
                raise ConfigError(f"line {n}: bad table-array header")
            name = line[2:-2].strip()
            if not name or "." in name:
                raise ConfigError(f"line {n}: table arrays must be single-segment")
            arr = root.setdefault(name, [])
            if not isinstance(arr, list):
                raise ConfigError(f"line {n}: {name!r} already defined as a value")
            target = {}
            arr.append(target)
        elif line.startswith("["):
            if not line.endswith("]"):
                raise ConfigError(f"line {n}: bad section header")
            target = root
            for part in line[1:-1].strip().split("."):
                target = target.setdefault(part, {})
                if not isinstance(target, dict):
                    raise ConfigError(f"line {n}: section conflicts with a value")
        else:
            m = _KEY_RE.match(line)
            if not m:
                raise ConfigError(f"line {n}: cannot parse {line!r}")
            target[m.group(1)] = _parse_value(m.group(2), n)
    return root


def deep_merge(base: dict, over: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in over.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge(out[k], v)
        else:
            out[k] = copy.deepcopy(v)
    return out


@dataclass
class Config:
    data: dict
    path: Path | None = None

    def get(self, dotted: str, default=None):
        cur = self.data
        for part in dotted.split("."):
            if not isinstance(cur, dict) or part not in cur:
                return default
            cur = cur[part]
        return cur

    @property
    def vocab(self) -> dict:
        # Presence, rather than truthiness, distinguishes an omitted
        # vocabulary from an explicitly empty one.  The latter must not
        # silently resurrect the defaults after validation was bypassed by a
        # caller constructing Config(data=...) directly.
        statuses = self.data["status"] if "status" in self.data else DEFAULT_STATUSES
        return {"statuses": [dict(s) for s in statuses]}

    def validate(self) -> None:
        """Validate status metadata supplied by ``vizzer.toml``.

        Omitting ``[[status]]`` intentionally selects the built-in vocabulary;
        a present vocabulary replaces it, matching the existing configuration
        contract.
        """
        statuses = self.data["status"] if "status" in self.data else DEFAULT_STATUSES
        _validate_statuses(statuses)
        _validate_stages(self.data.get("stage", []))
        release_ids = self.get("render.releases", [])
        if not isinstance(release_ids, list):
            raise ConfigError("render.releases must be a list")
        if not isinstance(self.get("render.ordered_stage_layout"), bool):
            raise ConfigError("render.ordered_stage_layout must be true or false")
        duplicates = sorted({str(r) for r in release_ids if release_ids.count(r) > 1})
        if duplicates:
            raise ConfigError(f"render.releases lists {', '.join(duplicates)} more than once")
        declared_releases = self.data.get("release", [])
        if not isinstance(declared_releases, list):
            raise ConfigError("release declarations must be a table array")
        seen_releases: set[str] = set()
        for index, release in enumerate(declared_releases, 1):
            label = f"release #{index}"
            if not isinstance(release, dict):
                raise ConfigError(f"{label} must be a table")
            release_id = release.get("id")
            if not isinstance(release_id, str) or release_id not in release_ids:
                raise ConfigError(f"release id {release_id!r} is not in render.releases")
            if release_id in seen_releases:
                raise ConfigError(f"duplicate release id {release_id!r}")
            seen_releases.add(release_id)
            if set(release) - {"id", "target", "state"}:
                raise ConfigError(f"release {release_id!r} has unknown keys")
            target = release.get("target")
            if not isinstance(target, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", target):
                raise ConfigError(f"release {release_id!r} target must be YYYY-MM-DD")
            try:
                date.fromisoformat(target)
            except ValueError as exc:
                raise ConfigError(f"release {release_id!r} target must be a real date") from exc
            state = release.get("state", "proposed")
            if state not in {"proposed", "committed"}:
                raise ConfigError(f"release {release_id!r} state must be proposed or committed")
        if self.data.get("stage") and "unscheduled" in (self.get("render.releases") or []):
            raise ConfigError(
                "render.releases 'unscheduled' is reserved for the story map's unscheduled row")
        server_port = self.get("server.port", 0)
        if (isinstance(server_port, bool) or not isinstance(server_port, int)
                or not 0 <= server_port <= 65535):
            raise ConfigError("server.port must be an integer from 0 through 65535")
        if not isinstance(self.get("ci.github", True), bool) or not isinstance(self.get("ci", {}), dict):
            raise ConfigError("ci.github must be true or false")
        if not isinstance(self.get("cluster_load_url", ""), str):
            raise ConfigError("cluster_load_url must be a string")
        activity_path = self.get("activity.path", "")
        if not isinstance(activity_path, str):
            raise ConfigError("activity.path must be a string")
        vision_path = self.get("vision.path", "")
        if not isinstance(vision_path, str):
            raise ConfigError("vision.path must be a string")
        if not isinstance(self.get("questions.enabled"), bool):
            raise ConfigError("questions.enabled must be true or false")
        answers_path = self.get("questions.answers_path")
        if not isinstance(answers_path, str) or not answers_path:
            raise ConfigError("questions.answers_path must be a non-empty string")
        age_budget = self.get("questions.age_budget_hours")
        if (isinstance(age_budget, bool) or not isinstance(age_budget, int)
                or age_budget <= 0):
            raise ConfigError("questions.age_budget_hours must be a positive integer")
        if not isinstance(self.get("questions.age_budget_hard_fail"), bool):
            raise ConfigError("questions.age_budget_hard_fail must be true or false")
        for field in ("ledger_path", "cache_dir", "theme_ledger_path"):
            value = self.get(f"feedback.{field}")
            relative = Path(value) if isinstance(value, str) else None
            if (not isinstance(value, str) or not value.strip() or relative.is_absolute()
                    or ".." in relative.parts):
                raise ConfigError(f"feedback.{field} must stay inside the project")
        app_store_connect = self.get("feedback.app_store_connect")
        if app_store_connect is not None:
            expected = {"app_id", "issuer_id", "key_id", "key_path", "sources"}
            if not isinstance(app_store_connect, dict) or set(app_store_connect) != expected:
                raise ConfigError("feedback.app_store_connect has missing or unknown keys")
            for field in ("app_id", "issuer_id", "key_id", "key_path"):
                if (not isinstance(app_store_connect[field], str)
                        or not app_store_connect[field].strip()):
                    raise ConfigError(f"feedback.app_store_connect.{field} must be a non-empty string")
            if not re.fullmatch(r"[0-9]+", app_store_connect["app_id"]):
                raise ConfigError("feedback.app_store_connect.app_id must contain digits only")
            key_path = Path(app_store_connect["key_path"])
            if not key_path.is_absolute():
                raise ConfigError("feedback.app_store_connect.key_path must be absolute")
            asc_sources = app_store_connect["sources"]
            if (not isinstance(asc_sources, list) or not asc_sources
                    or set(asc_sources) - {"testflight", "reviews"}
                    or len(set(asc_sources)) != len(asc_sources)):
                raise ConfigError("feedback.app_store_connect.sources must contain testflight and/or reviews")
        copy_adapter = self.get("interface_copy.adapter", "")
        if copy_adapter not in {"", "xcstrings"}:
            raise ConfigError("interface_copy.adapter must be empty or 'xcstrings'")
        for field in ("catalog_path", "confirmation_ledger_path", "register_path"):
            value = self.get(f"interface_copy.{field}")
            if not isinstance(value, str):
                raise ConfigError(f"interface_copy.{field} must be a string")
            if value:
                relative = Path(value)
                if relative.is_absolute() or ".." in relative.parts:
                    raise ConfigError(f"interface_copy.{field} must stay inside the project")
        register_path = self.get("interface_copy.register_path", "")
        if not register_path or Path(register_path).suffix != ".jsonl":
            raise ConfigError("interface_copy.register_path must end in .jsonl")
        catalogs = self.data.get("copy_catalog", [])
        if not isinstance(catalogs, list):
            raise ConfigError("copy_catalog must be a table array")
        catalog_ids: set[str] = set()
        for index, catalog in enumerate(catalogs, 1):
            if not isinstance(catalog, dict):
                raise ConfigError(f"copy_catalog #{index} must be a table")
            catalog_id, title, catalog_path = (
                catalog.get("id"), catalog.get("title"), catalog.get("path"),
            )
            if not isinstance(catalog_id, str) or not re.fullmatch(r"[a-z0-9-]+", catalog_id):
                raise ConfigError(f"copy_catalog #{index} has invalid id")
            if catalog_id in catalog_ids:
                raise ConfigError(f"duplicate copy_catalog id {catalog_id!r}")
            catalog_ids.add(catalog_id)
            if not isinstance(title, str) or not title.strip():
                raise ConfigError(f"copy_catalog {catalog_id!r} title must be a non-empty string")
            relative = Path(catalog_path) if isinstance(catalog_path, str) else None
            if (not isinstance(catalog_path, str) or not catalog_path.strip()
                    or relative.is_absolute() or ".." in relative.parts):
                raise ConfigError(f"copy_catalog {catalog_id!r} path must stay inside the project")
        catalog_path = self.get("interface_copy.catalog_path", "")
        if catalog_path and catalogs:
            raise ConfigError("interface_copy.catalog_path cannot be combined with copy_catalog")
        rules = self.data.get("copy_rule", [])
        if not isinstance(rules, list):
            raise ConfigError("copy_rule must be a table array")
        if rules and not catalogs:
            raise ConfigError("copy_rule requires copy_catalog")
        for index, rule in enumerate(rules, 1):
            label = f"copy_rule #{index}"
            if not isinstance(rule, dict):
                raise ConfigError(f"{label} must be a table")
            matchers = {"note", "text", "key"}
            results = {"kind", "category"}
            if set(rule) - matchers - results:
                raise ConfigError(f"{label} has unknown fields")
            if not set(rule) & matchers:
                raise ConfigError(f"{label} needs a matcher")
            if not set(rule) & results:
                raise ConfigError(f"{label} needs a result")
            for field, value in rule.items():
                if not isinstance(value, str) or not value:
                    raise ConfigError(f"{label} {field} must be a non-empty string")
                if field in matchers:
                    try:
                        re.compile(value)
                    except re.error as exc:
                        raise ConfigError(f"{label} has invalid {field} pattern") from exc
        languages = self.get("interface_copy.languages", [])
        if (not isinstance(languages, list) or any(
                not isinstance(language, str) or not re.fullmatch(r"[A-Za-z0-9-]+", language)
                for language in languages)):
            raise ConfigError("interface_copy.languages must be a list of language codes")
        reviewers = self.data.get("copy_reviewer", [])
        if not isinstance(reviewers, list):
            raise ConfigError("copy_reviewer #1 must be a table in a table array")
        names = set()
        for index, reviewer in enumerate(reviewers, 1):
            label = f"copy_reviewer #{index}"
            if not catalogs:
                raise ConfigError(f"{label} requires copy_catalog")
            if not isinstance(reviewer, dict) or set(reviewer) != {"name", "languages"}:
                raise ConfigError(f"{label} needs only name and languages")
            name, codes = reviewer["name"], reviewer["languages"]
            if not isinstance(name, str) or not COPY_AUTHOR.fullmatch(name):
                raise ConfigError(f"{label} has an invalid name")
            if name in names:
                raise ConfigError(f"{label} repeats name {name!r}")
            names.add(name)
            if (not isinstance(codes, list) or not codes or any(
                    not isinstance(code, str) or not re.fullmatch(r"[A-Za-z0-9-]+", code)
                    for code in codes)):
                raise ConfigError(f"{label} needs a non-empty list of languages")
        copy_ref = self.get("interface_copy.ref", "")
        if not isinstance(copy_ref, str):
            raise ConfigError("interface_copy.ref must be a string")
        if copy_ref and (not re.fullmatch(r"[A-Za-z0-9._/-]+", copy_ref)
                         or copy_ref.startswith(("-", "/")) or ".." in copy_ref
                         or "@{" in copy_ref or ":" in copy_ref):
            raise ConfigError("interface_copy.ref is invalid")
        if copy_adapter == "xcstrings":
            if not (catalog_path.strip() or catalogs):
                raise ConfigError("interface_copy.catalog_path is required for the xcstrings adapter")
            if not self.get("interface_copy.confirmation_ledger_path", "").strip():
                raise ConfigError("interface_copy.confirmation_ledger_path is required for the xcstrings adapter")
        for field in ("output_dir", "wiki_dir"):
            value = self.get(f"help_briefs.{field}")
            relative = Path(value) if isinstance(value, str) else None
            if (not isinstance(value, str) or not value.strip() or relative == Path(".")
                    or relative.is_absolute() or ".." in relative.parts):
                raise ConfigError(f"help_briefs.{field} must stay inside the project")
        seen_feedback_sources: set[str] = set()
        for index, source in enumerate(self.data.get("feedback_source", []), 1):
            if not isinstance(source, dict):
                raise ConfigError(f"feedback source #{index} must be a table")
            source_id, adapter = source.get("id"), source.get("adapter")
            if not isinstance(source_id, str) or not re.fullmatch(r"[a-z0-9-]+", source_id):
                raise ConfigError(f"feedback source #{index} has invalid id {source_id!r}")
            if source_id in seen_feedback_sources:
                raise ConfigError(f"duplicate feedback source id {source_id!r}")
            seen_feedback_sources.add(source_id)
            if adapter not in {"github_issues", "manual"}:
                raise ConfigError(f"feedback source {source_id!r} has invalid adapter {adapter!r}")
            if "query" in source:
                if adapter != "github_issues" or not isinstance(source["query"], str):
                    raise ConfigError(f"feedback source {source_id!r} query is github_issues-only and must be a string")
        discussion_path = self.get("discussions.queue_path")
        if not isinstance(discussion_path, str) or not discussion_path.strip():
            raise ConfigError("discussions.queue_path must be a non-empty string")
        discussion_relative = Path(discussion_path)
        if discussion_relative.is_absolute() or ".." in discussion_relative.parts:
            raise ConfigError("discussions.queue_path must stay inside the project")
        retired_groups = self.get("reconcile.retire_empty_groups", [])
        if (not isinstance(retired_groups, list)
                or not all(isinstance(group_id, str) and group_id.strip()
                           for group_id in retired_groups)):
            raise ConfigError(
                "reconcile.retire_empty_groups must contain non-empty group ids"
            )
        if len(set(retired_groups)) != len(retired_groups):
            raise ConfigError("reconcile.retire_empty_groups contains duplicate group ids")
        loose_doc_role = self.get("sources.loose_docs.item_role")
        if loose_doc_role not in ITEM_ROLES:
            raise ConfigError(
                f"sources.loose_docs.item_role must be one of {sorted(ITEM_ROLES)}"
            )
        product_tags = self.get("sources.spec_tree.product_tags")
        if not isinstance(product_tags, list) or not all(
            isinstance(value, str) and value for value in product_tags
        ):
            raise ConfigError("sources.spec_tree.product_tags must be non-empty strings")
        levels = self.get("sources.spec_tree.levels", [])
        cluster_level = self.get("sources.spec_tree.cluster_level", "")
        if not isinstance(cluster_level, str):
            raise ConfigError("sources.spec_tree.cluster_level must be a string")
        if cluster_level and (not isinstance(levels, list) or cluster_level not in levels):
            raise ConfigError(
                f"sources.spec_tree.cluster_level {cluster_level!r} is not declared; "
                f"declared levels: {', '.join(levels) or '(none)'}"
            )
        conflict_path = self.get("sources.conflicts.path")
        if not isinstance(conflict_path, str) or not conflict_path.strip():
            raise ConfigError("sources.conflicts.path must be a non-empty string")
        conflict_relative = Path(conflict_path)
        if conflict_relative.is_absolute() or ".." in conflict_relative.parts:
            raise ConfigError("sources.conflicts.path must stay inside the project")
        seen_areas = set()
        for index, area in enumerate(self.data.get("area", []), 1):
            if not isinstance(area, dict):
                raise ConfigError(f"area #{index} must be a table")
            area_id, title, facet = area.get("id"), area.get("title"), area.get("facet")
            values = area.get("values")
            if not all(isinstance(value, str) and value for value in (area_id, title, facet)):
                raise ConfigError(f"area #{index} requires non-empty id, title, and facet")
            if area_id in seen_areas:
                raise ConfigError(f"duplicate area id {area_id!r}")
            seen_areas.add(area_id)
            if not isinstance(values, list) or not values or not all(
                isinstance(value, str) and value for value in values
            ):
                raise ConfigError(f"area {area_id!r} values must be non-empty strings")
        if not isinstance(self.get("agent_time.enabled"), bool):
            raise ConfigError("agent_time.enabled must be true or false")
        if not isinstance(self.get("agent_time.test_log"), str) or not self.get("agent_time.test_log").strip():
            raise ConfigError("agent_time.test_log must be a non-empty path")
        if not isinstance(self.get("sizes.enabled"), bool):
            raise ConfigError("sizes.enabled must be true or false")
        size_path = self.get("sizes.path")
        if (not isinstance(size_path, str) or not size_path or Path(size_path).is_absolute()
                or ".." in Path(size_path).parts or "\\" in size_path):
            raise ConfigError("sizes.path must stay inside the project")
        if not isinstance(self.get("sizes.model"), str) or not self.get("sizes.model").strip():
            raise ConfigError("sizes.model must be a non-empty string")
        for key in ("per_request", "daily_limit"):
            value = self.get("sizes." + key)
            if type(value) is not int or value < (1 if key == "per_request" else 0):
                raise ConfigError("sizes." + key + " must be a valid number")
        if not isinstance(self.get("story_chat.enabled"), bool):
            raise ConfigError("story_chat.enabled must be true or false")
        if self.get("story_chat.agent") not in ("claude", "codex"):
            raise ConfigError("story_chat.agent must be claude or codex")
        for key in ("claude_model", "codex_model"):
            value = self.get("story_chat." + key)
            if not isinstance(value, str) or not value.strip():
                raise ConfigError("story_chat." + key + " must be a non-empty string")
        if not isinstance(self.get("assessment.enabled"), bool):
            raise ConfigError("assessment.enabled must be true or false")
        if not isinstance(self.get("developer_flow.enabled"), bool):
            raise ConfigError("developer_flow.enabled must be true or false")
        developer_cap = self.get("developer_flow.materialization_cap")
        if (isinstance(developer_cap, bool) or not isinstance(developer_cap, int)
                or not 100 <= developer_cap <= 5_000):
            raise ConfigError(
                "developer_flow.materialization_cap must be an integer from 100 through 5000"
            )
        if self.get("developer_flow.direction") not in {"RIGHT", "DOWN"}:
            raise ConfigError("developer_flow.direction must be RIGHT or DOWN")
        developer_views = self.get("developer_flow.views_path")
        if not isinstance(developer_views, str) or not developer_views:
            raise ConfigError("developer_flow.views_path must be a non-empty string")
        developer_views_path = Path(developer_views)
        if (developer_views_path.is_absolute() or ".." in developer_views_path.parts
                or "." in developer_views_path.parts or "\\" in developer_views):
            raise ConfigError("developer_flow.views_path must stay inside the project")
        signals_path = self.get("assessment.signals_path")
        if not isinstance(signals_path, str) or not signals_path:
            raise ConfigError("assessment.signals_path must be a non-empty string")
        for key in ("small_limit", "anchor_limit", "question_limit"):
            value = self.get(f"assessment.{key}")
            if (isinstance(value, bool) or not isinstance(value, int)
                    or value < 0):
                raise ConfigError(f"assessment.{key} must be a non-negative integer")
        verification_globs = self.get("assessment.verification_globs")
        if (not isinstance(verification_globs, list)
                or not all(isinstance(value, str) and value
                           for value in verification_globs)):
            raise ConfigError(
                "assessment.verification_globs must be non-empty strings"
            )
        stale_minutes = self.get("activity.stale_after_minutes", 120)
        if (isinstance(stale_minutes, bool) or not isinstance(stale_minutes, int)
                or stale_minutes <= 0):
            raise ConfigError("activity.stale_after_minutes must be a positive integer")
        trail_rounds = self.get("activity.trail_rounds", 5)
        if (isinstance(trail_rounds, bool) or not isinstance(trail_rounds, int)
                or not 2 <= trail_rounds <= 8):
            raise ConfigError("activity.trail_rounds must be an integer from 2 through 8")
        history_path = self.get("progress.history_path", "")
        if not isinstance(history_path, str):
            raise ConfigError("progress.history_path must be a string")
        attempts_path = self.get("friction.attempts_path", "")
        if not isinstance(attempts_path, str):
            raise ConfigError("friction.attempts_path must be a string")
        if attempts_path:
            attempts_relative = Path(attempts_path)
            if attempts_relative.is_absolute() or ".." in attempts_relative.parts:
                raise ConfigError("friction.attempts_path must stay inside the project")
        sessions_path = self.get("friction.sessions_path", "")
        if not isinstance(sessions_path, str) or not sessions_path:
            raise ConfigError("friction.sessions_path must be a non-empty string")
        sessions_relative = Path(sessions_path)
        if sessions_relative.is_absolute() or ".." in sessions_relative.parts:
            raise ConfigError("friction.sessions_path must stay inside the project")
        for key in ("hot_window_days", "stalled_after_days", "stall_max_days",
                    "backfill_days", "backfill_max_commits_per_story"):
            value = self.get(f"progress.{key}")
            if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
                raise ConfigError(f"progress.{key} must be a positive integer")
        if self.get("progress.stall_max_days") < self.get("progress.stalled_after_days"):
            raise ConfigError("progress.stall_max_days must be at least stalled_after_days")
        seen_source_areas: set[str] = set()
        for index, area in enumerate(self.data.get("source_area", []), 1):
            if not isinstance(area, dict):
                raise ConfigError(f"source area #{index} must be a table")
            required = ("id", "title", "role", "path", "adapter")
            if not all(isinstance(area.get(field), str) and area[field].strip()
                       for field in required):
                raise ConfigError(
                    f"source area #{index} requires non-empty id, title, role, path, and adapter"
                )
            if area["id"] in seen_source_areas:
                raise ConfigError(f"duplicate source area id {area['id']!r}")
            seen_source_areas.add(area["id"])
            if area["role"] not in SOURCE_AREA_ROLES:
                raise ConfigError(
                    f"source area {area['id']!r} role must be one of "
                    f"{sorted(SOURCE_AREA_ROLES)}"
                )
            if area["adapter"] not in SOURCE_AREA_ADAPTERS:
                raise ConfigError(
                    f"source area {area['id']!r} adapter must be one of "
                    f"{sorted(SOURCE_AREA_ADAPTERS)}"
                )
            relative = Path(area["path"])
            if relative.is_absolute() or ".." in relative.parts:
                raise ConfigError(
                    f"source area {area['id']!r} path must stay inside the project"
                )
        if not isinstance(self.get("workstreams.enabled"), bool):
            raise ConfigError("workstreams.enabled must be true or false")
        if not isinstance(self.get("session_history.enabled"), bool):
            raise ConfigError("session_history.enabled must be true or false")
        checkout_roots = self.get("session_history.checkout_roots")
        if not isinstance(checkout_roots, list) or not all(
            isinstance(value, str) and value.strip() and Path(value).is_absolute()
            for value in checkout_roots
        ):
            raise ConfigError(
                "session_history.checkout_roots must be an array of absolute paths"
            )
        for field in ("definitions_path", "runtime_path"):
            value = self.get(f"workstreams.{field}")
            if not isinstance(value, str) or not value.strip():
                raise ConfigError(f"workstreams.{field} must be a non-empty string")
            relative = Path(value)
            if relative.is_absolute() or ".." in relative.parts:
                raise ConfigError(f"workstreams.{field} must stay inside the project")
        lease_minutes = self.get("workstreams.lease_minutes")
        if (isinstance(lease_minutes, bool) or not isinstance(lease_minutes, int)
                or lease_minutes <= 0):
            raise ConfigError("workstreams.lease_minutes must be a positive integer")
        if not isinstance(self.get("reviews.enabled"), bool):
            raise ConfigError("reviews.enabled must be true or false")
        review_paths = []
        for field in ("plans_dir", "runs_dir", "evidence_dir", "staging_dir"):
            value = self.get(f"reviews.{field}")
            if not isinstance(value, str) or not value.strip():
                raise ConfigError(f"reviews.{field} must be a non-empty string")
            relative = Path(value)
            if (relative == Path(".") or relative.is_absolute()
                    or ".." in relative.parts):
                raise ConfigError(f"reviews.{field} must stay inside the project")
            review_paths.append(relative)
        for index, first in enumerate(review_paths):
            for second in review_paths[index + 1:]:
                if first == second or first in second.parents or second in first.parents:
                    raise ConfigError(
                        "review plan, run, evidence, and staging directories must not overlap"
                    )
        staged_log = self.get("reviews.staged_log")
        if not isinstance(staged_log, str) or not staged_log.strip():
            raise ConfigError("reviews.staged_log must be a non-empty string")
        staged_log_path = Path(staged_log)
        if staged_log_path.is_absolute() or ".." in staged_log_path.parts:
            raise ConfigError("reviews.staged_log must stay inside the project")
        # prune empties staging, and plan/run/evidence files are read as JSON:
        # an appended log line in any of them loses or corrupts data.
        if any(folder == staged_log_path or folder in staged_log_path.parents
               for folder in review_paths):
            raise ConfigError("reviews.staged_log must stay outside the review plan, run, "
                              "evidence and staging directories")
        adapters_path = self.get("reviews.adapters_path")
        if not isinstance(adapters_path, str):
            raise ConfigError("reviews.adapters_path must be a string")
        if adapters_path:
            relative = Path(adapters_path)
            if (relative == Path(".") or relative.is_absolute()
                    or ".." in relative.parts):
                raise ConfigError("reviews.adapters_path must stay inside the project")
        self._validate_review_operations()
        if not isinstance(self.get("perspectives.enabled"), bool):
            raise ConfigError("perspectives.enabled must be true or false")
        for section, field in (
            ("perspectives", "register_path"), ("agent_ops", "ledger_path"),
        ):
            value = self.get(f"{section}.{field}")
            if not isinstance(value, str):
                raise ConfigError(f"{section}.{field} must be a string")
            if value:
                relative = Path(value)
                if relative.is_absolute() or ".." in relative.parts:
                    raise ConfigError(f"{section}.{field} must stay inside the project")
        if not isinstance(self.get("agent_ops.enabled"), bool):
            raise ConfigError("agent_ops.enabled must be true or false")

    def status_meta(self, name: str) -> dict:
        for s in self.vocab["statuses"]:
            if s.get("name") == name:
                return {"name": name, "emoji": s.get("emoji", "❔"),
                        "done": bool(s.get("done", False))}
        return {"name": name, "emoji": "❔", "done": False}

    def done_statuses(self) -> set[str]:
        return {s["name"] for s in self.vocab["statuses"] if s.get("done")}

    def status_role(self, name: str) -> str:
        """Return the configured dashboard bucket for a lifecycle status."""
        for status in self.vocab["statuses"]:
            if status.get("name") != name:
                continue
            role = status.get("role")
            if isinstance(role, str) and role:
                return role
            if status.get("done"):
                return "done"
            # Backwards compatibility for custom vocabularies written before roles.
            if name in {"idea", "backlog", "specced", "ready", "unknown"}:
                return "ready"
            if name == "parked":
                return "hold"
            return "active"
        return "unknown"

    def status_for_role(self, role: str, fallback: str = "unknown") -> str:
        """Pick the first configured lifecycle label for a semantic role."""
        for status in self.vocab["statuses"]:
            name = status.get("name")
            if isinstance(name, str) and self.status_role(name) == role:
                return name
        return fallback

    def transition_allowed(self, current: str, proposed: str) -> bool:
        """Whether configured lifecycle metadata permits a status change.

        ``next`` is opt-in: an omitted value preserves the prior unconstrained
        vocabulary behavior, while ``next = []`` is an explicit terminal state.
        Vizzer does not write status changes; this helper gives integrations and
        future source editors one shared semantic instead of each inventing one.
        """
        statuses = {status.get("name"): status for status in self.vocab["statuses"]}
        current_status = statuses.get(current)
        proposed_status = statuses.get(proposed)
        if current_status is None or proposed_status is None:
            return False
        if current_status.get("done", False) and not proposed_status.get("done", False):
            return False
        if "next" not in current_status:
            return True
        return proposed in current_status["next"]

    def gates(self) -> dict:
        return {g["item"]: g.get("reason", "") for g in self.data.get("gates", [])
                if isinstance(g, dict) and g.get("item")}

    def groups(self) -> list[dict]:
        groups = self.data.get("group", [])
        if not isinstance(groups, list):
            return []
        return [dict(group) for group in groups if isinstance(group, dict)]

    def stages(self) -> list[dict]:
        """Return declared story-map stages in authored order."""
        stages = []
        for stage in self.data.get("stage", []):
            result = {"id": stage["id"], "title": stage["title"]}
            if "exit" in stage:
                conditions = []
                for condition in stage["exit"]:
                    text, _, stories = condition.rpartition(" -> ")
                    conditions.append({
                        "text": text.strip(),
                        "stories": [
                            name if name.startswith("story:") else f"story:{name}"
                            for name in (name.strip() for name in stories.split(","))
                        ],
                    })
                result["exit"] = conditions
            stages.append(result)
        return stages

    def _validate_review_operations(self) -> None:
        """Check the programs a project allows Vizzer to start for a review."""
        if not isinstance(self.get("reviews.run_operations"), bool):
            raise ConfigError("reviews.run_operations must be true or false")
        branches = self.get("reviews.build_branches")
        if not isinstance(branches, list) or not all(
            isinstance(value, str) and value.strip() for value in branches
        ):
            raise ConfigError("reviews.build_branches must be an array of branch names")
        seen: set[tuple[str, str]] = set()
        for index, declared in enumerate(self.data.get("review_operation", []), 1):
            subject = f"review operation #{index}"
            if not isinstance(declared, dict):
                raise ConfigError(f"{subject} must be a table")
            unknown = sorted(set(declared) - REVIEW_OPERATION_FIELDS)
            if unknown:
                raise ConfigError(f"{subject} has an unknown field: {unknown[0]}")
            for field in ("adapter", "operation"):
                value = declared.get(field)
                if not isinstance(value, str) or not _REVIEW_ID_RE.fullmatch(value):
                    raise ConfigError(f"{subject} {field} must be a safe lowercase id")
            key = (declared["adapter"], declared["operation"])
            if key in seen:
                raise ConfigError(f"duplicate review operation {key[0]}/{key[1]}")
            seen.add(key)
            if declared.get("action") not in REVIEW_OPERATION_ACTIONS:
                raise ConfigError(
                    f"{subject} action must be one of {sorted(REVIEW_OPERATION_ACTIONS)}"
                )
            fixture_input = declared.get("fixture_input", "")
            if not isinstance(fixture_input, str) or (
                fixture_input and not _REVIEW_INPUT_RE.fullmatch(fixture_input)
            ):
                raise ConfigError(f"{subject} fixture_input must be an input name")
            for field in ("argv", "liveness", "build_identity"):
                argv = declared.get(field, [])
                if not isinstance(argv, list) or not all(
                    isinstance(value, str) and value and "\0" not in value for value in argv
                ):
                    raise ConfigError(f"{subject} {field} must be an array of arguments")
                if field == "argv" and not argv:
                    raise ConfigError(f"{subject} argv must name a program")
                if argv and "{" in argv[0]:
                    raise ConfigError(f"{subject} {field} must start with a fixed program")
                for value in argv:
                    match = _REVIEW_PLACEHOLDER_RE.fullmatch(value)
                    if match is None:
                        if "{" in value or "}" in value:
                            raise ConfigError(
                                f"{subject} {field} argument {value!r} is not a "
                                "supported whole-argument placeholder"
                            )
                        continue
                    if field == "build_identity":
                        raise ConfigError(f"{subject} build_identity takes no placeholders")
                    if value == "{fixture}" and not fixture_input:
                        raise ConfigError(f"{subject} uses {{fixture}} without fixture_input")
                    if fixture_input and match.group(1) == fixture_input:
                        raise ConfigError(
                            f"{subject} may not pass the original fixture; use {{fixture}}"
                        )
            timeout = declared.get("timeout_seconds", 120)
            if (isinstance(timeout, bool) or not isinstance(timeout, int)
                    or not 1 <= timeout <= 3600):
                raise ConfigError(f"{subject} timeout_seconds must be from 1 through 3600")
            if (branches and declared["action"] == "launch"
                    and not declared.get("build_identity")):
                raise ConfigError(
                    f"{subject} needs build_identity because reviews.build_branches is set"
                )

    def review_operations(self) -> dict[tuple[str, str], dict]:
        """Declared programs by (adapter, operation); empty while switched off."""
        if self.get("reviews.run_operations", False) is not True:
            return {}
        return {
            (declared["adapter"], declared["operation"]): declared
            for declared in self.data.get("review_operation", [])
        }

    def areas(self) -> list[dict]:
        return [
            {"id": area["id"], "title": area["title"],
             "facet": area["facet"], "values": list(area["values"])}
            for area in self.data.get("area", [])
            if isinstance(area, dict)
        ]

    def source_areas(self) -> list[dict]:
        return [
            {field: area[field] for field in ("id", "title", "role", "path", "adapter")}
            for area in self.data.get("source_area", [])
            if isinstance(area, dict)
        ]

    def feedback_sources(self) -> list[dict]:
        """Declared feedback adapters, in authored order."""
        return [
            {field: source[field] for field in ("id", "adapter", "query")
             if field in source}
            for source in self.data.get("feedback_source", [])
            if isinstance(source, dict)
        ]

    def source_area_ids_for(self, source_path: str) -> list[str]:
        """Return the most-specific semantic areas containing a source path.

        Areas may be nested (for example ``wiki/product-spec`` inside ``wiki``).
        The child is the source's meaning; the parent remains a useful map entry
        but must not relabel delivery work as generic knowledge.
        """
        try:
            candidate = Path(source_path)
            if candidate.is_absolute() or ".." in candidate.parts:
                return []
        except TypeError:
            return []
        matches: list[tuple[int, str]] = []
        for area in self.source_areas():
            root = Path(area["path"])
            if candidate == root or root in candidate.parents:
                matches.append((len(root.parts), area["id"]))
        if not matches:
            return []
        deepest = max(depth for depth, _ in matches)
        return [area_id for depth, area_id in matches if depth == deepest]

    @classmethod
    def load(cls, root: Path) -> "Config":
        path = Path(root) / "vizzer" / "vizzer.toml"
        data = copy.deepcopy(DEFAULTS)
        if path.is_file():
            data = deep_merge(data, parse_toml_subset(path.read_text(encoding="utf-8")))
        config = cls(data=data, path=path if path.is_file() else None)
        config.validate()
        return config

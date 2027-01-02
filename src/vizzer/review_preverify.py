"""Run a review row's declared check programs and record the agent's result.

Each ``check`` program gets one JSON request on standard input and answers with
one JSON object. It works on a staged copy and may hand back evidence files. The
result is an agent run in the normal ledger: it opens the row for the owner, and
it is never an owner verdict. A step that did not run is never called a pass.
"""
from __future__ import annotations

import hashlib
import os
import re
import secrets
from contextlib import nullcontext
from datetime import datetime, timezone
from pathlib import Path

from .config import Config
from .images import image_media_type
from .review_contract import (
    ReviewContractError, _contained_descriptor, _relative_path, plan_fingerprint,
    verify_evidence_file, run_identity,
)
from .review_launch import (
    find_row, launch_folder, operation_values, other_inputs, prune, stage_fixture, write_brief,
    write_record,
)
from .review_operations import (
    ReviewOperationError, build_identity, declared_operation, expand_argv, json_answer,
    run_bounded,
)
from .review_service import (
    _configured_directory, _ledger_path, _load_ledger, append_review_event, load_review_plan,
    review_paths,
)


_MAX_EVIDENCE_BYTES = 4 * 1024 * 1024
_EXTENSIONS = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _observation(text: str, root: Path) -> str:
    """Bound a message and keep this machine's checkout path out of the ledger."""
    return text.replace(str(root.resolve()), ".").strip()[:2000]


def _read_evidence(folder: Path, row: dict, step: dict, item: object) -> tuple[dict, bytes]:
    """Accept one evidence file a check program wrote into its evidence folder."""
    fields = {"requirementId", "file", "caption", "redaction"}
    if not isinstance(item, dict) or set(item) != fields:
        raise ReviewOperationError(f"each evidence entry needs exactly {sorted(fields)}")
    requirement = next(
        (entry for entry in row["evidenceRequirements"] if entry["id"] == item["requirementId"]),
        None,
    )
    if requirement is None or step["id"] not in requirement["afterStepIds"]:
        raise ReviewOperationError(
            f"evidence {item['requirementId']!r} is not asked for after this step"
        )
    if not isinstance(item["caption"], str) or not item["caption"].strip():
        raise ReviewOperationError("evidence needs a caption")
    if item["redaction"] not in ("not-needed", "reviewed"):
        raise ReviewOperationError("evidence redaction must be not-needed or reviewed")
    relative = _relative_path(item["file"], "evidence file")
    with _contained_descriptor(folder, relative, f"evidence file {relative}") as descriptor:
        with os.fdopen(os.dup(descriptor), "rb") as handle:
            payload = handle.read(_MAX_EVIDENCE_BYTES + 1)
    evidence = {
        "requirementId": requirement["id"], "path": relative,
        "sha256": hashlib.sha256(payload).hexdigest(), "bytes": len(payload),
        "caption": item["caption"].strip()[:500],
        "capture": {"adapter": step["adapter"], "observedAt": _now(),
                    "redaction": item["redaction"]},
    }
    return verify_evidence_file(folder, evidence, kind=requirement["kind"]), payload


def _check_step(cfg: Config, root: Path, row: dict, step: dict, declared: dict, *,
                folder: Path, record: dict, brief: Path, fixture: Path | None,
                plan: dict) -> tuple[str, str, list[tuple[dict, bytes]]]:
    """Run one check program and return (outcome, observation, evidence)."""
    fixture_input = declared.get("fixture_input", "")
    inputs = other_inputs(cfg, root, row, step, fixture_input)
    operation = {"adapter": step["adapter"], "operation": step["operation"], "inputs": inputs}
    request_inputs = dict(inputs)
    if fixture is not None:
        operation["fixture"] = fixture.relative_to(folder).as_posix()
        request_inputs[fixture_input] = str(fixture)
    record["operations"].append(operation)
    write_record(folder, record)

    def started(group: int) -> None:
        record["processGroups"].append(group)
        write_record(folder, record)

    evidence_folder = folder / "evidence"
    request = {
        "schema": 1, "launchId": record["launchId"], "planId": plan["id"], "rowId": row["id"],
        "stepId": step["id"], "instruction": step["instruction"], "expected": step["expected"],
        "inputs": request_inputs, "evidenceDir": str(evidence_folder),
        "evidenceRequirements": [
            entry for entry in row["evidenceRequirements"] if step["id"] in entry["afterStepIds"]
        ],
    }
    argv = expand_argv(declared["argv"], operation_values(
        step, launch_id=record["launchId"], brief=brief, fixture=fixture
    ))
    answer = json_answer(argv, *run_bounded(
        argv, root, timeout=declared.get("timeout_seconds", 120), request=request,
        on_start=started,
    ))
    if (answer.get("schema") != 1
            or set(answer) - {"schema", "outcome", "observation", "evidence"}
            or answer.get("outcome") not in ("pass", "fail", "blocked")
            or not isinstance(answer.get("observation", ""), str)
            or not isinstance(answer.get("evidence", []), list)):
        raise ReviewOperationError(f"{argv[0]} did not answer in the check format")
    evidence = [_read_evidence(evidence_folder, row, step, item)
                for item in answer.get("evidence", [])]
    return answer["outcome"], answer.get("observation", ""), evidence


def _same_build(identity: dict, built: str) -> None:
    """The project's own answer wins over what was typed, as far as the two can be compared."""
    number, commit = identity.get("build"), identity.get("commit")
    if (number is not None and built.isdigit() and int(built) != number
            or commit is not None and re.fullmatch(r"[0-9a-f]{40}", built) and built != commit):
        raise ReviewOperationError(f"the check would run on build {built}, which is not the build you named")


def _check_row(cfg: Config, root: Path, plan: dict, row: dict, identity: dict) -> tuple[list, dict]:
    """Run the row in authored order, stopping at the first step that is not a pass."""
    checks = {}
    for step in row["steps"]:
        declared = declared_operation(cfg, step)
        if declared is not None and declared["action"] == "check":
            checks[step["id"]] = declared
    if not checks:
        raise ReviewOperationError(f"no check program is declared for review row {row['id']!r}")
    prune(cfg, root)
    builds = {step_id: build_identity(cfg, root, declared, enforce=False)
              for step_id, declared in checks.items()}
    for built in builds.values():
        if built is not None:
            _same_build(identity, built["id"])
    results: list[dict] = []
    collected: dict[str, tuple[dict, bytes]] = {}
    with launch_folder(cfg, root, plan, row, "checking") as (folder, record):
        (folder / "evidence").mkdir()
        # Steps that name the same fixture share one copy, so a later step sees
        # what an earlier one did, exactly as a person following them would.
        copies: dict[str, Path] = {}
        fixtures: dict[str, Path] = {}
        for step in row["steps"]:
            name = checks.get(step["id"], {}).get("fixture_input", "")
            if not name:
                continue
            value = step["inputs"].get(name)
            if not isinstance(value, str):
                raise ReviewOperationError(f"review fixture input {name} must be a path")
            if value not in copies:
                copies[value], _ = stage_fixture(
                    cfg, root, value, folder, slot=f"fixture-{len(copies) + 1}"
                )
            fixtures[step["id"]] = copies[value]
        build = next((value for value in builds.values() if value is not None), None)
        brief = write_brief(folder, record, plan, row, fixtures=fixtures, build=build)
        stopped = ""
        for step in row["steps"]:
            declared = checks.get(step["id"])
            if stopped or declared is None:
                reason = stopped or "no check program is declared for this step"
                results.append({"stepId": step["id"], "outcome": "skipped",
                                "observation": f"Not run: {reason}."})
                stopped = stopped or "an earlier step was not checked"
                continue
            try:
                outcome, observation, evidence = _check_step(
                    cfg, root, row, step, declared, folder=folder, record=record, plan=plan,
                    brief=brief, fixture=fixtures.get(step["id"]),
                )
                ids = [item["requirementId"] for item, _ in evidence]
                if len(set(ids)) != len(ids) or set(ids) & set(collected):
                    raise ReviewOperationError("the same evidence was handed back twice")
                collected.update(zip(ids, evidence))
            except ReviewContractError as exc:
                outcome, observation = "blocked", str(exc)
            result = {"stepId": step["id"], "outcome": outcome}
            if observation.strip():
                result["observation"] = _observation(observation, root)
            results.append(result)
            if outcome != "pass":
                stopped = "an earlier step did not pass"
        missing = sorted(entry["id"] for entry in row["evidenceRequirements"]
                         if entry["required"] and entry["id"] not in collected)
        if missing and all(result["outcome"] == "pass" for result in results):
            results[-1] = {
                "stepId": results[-1]["stepId"], "outcome": "blocked",
                "observation": f"Required evidence is missing: {', '.join(missing)}.",
            }
    prune(cfg, root)
    return results, collected


def _keep_evidence(cfg: Config, root: Path, plan: dict, event_id: str, collected: dict,
                   written: list[Path]) -> list[dict]:
    """Create each file exclusively below evidence_dir; never replace one."""
    if not collected:
        return []
    home = _configured_directory(cfg, root, "evidence_dir") / plan["id"] / event_id
    if home.parent.is_symlink():
        raise ReviewOperationError("the evidence folder may not be a link")
    home.mkdir(parents=True)
    written.append(home)
    kept = []
    for requirement_id, (evidence, payload) in collected.items():
        target = home / (requirement_id + _EXTENSIONS.get(image_media_type(payload) or "", ".dat"))
        with target.open("xb") as handle:
            written.append(target)
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        kept.append({**evidence, "path": target.relative_to(root.resolve()).as_posix()})
    return kept


def preverify(cfg: Config, root: Path, *, plan_id: str, row_id: str,
              actor_id: str = "preverify", guard=nullcontext, identity=None) -> dict:
    """Check one row and append the agent run; return its revision and event."""
    identity = run_identity(identity or {})
    if cfg.get("reviews.run_operations", False) is not True:
        raise ReviewOperationError("reviews.run_operations is off in vizzer.toml")
    plan = load_review_plan(cfg, root, plan_id)
    row = find_row(plan, row_id)
    revision = _load_ledger(_ledger_path(review_paths(cfg, root), plan), plan)["revision"]
    results, collected = _check_row(cfg, root, plan, row, identity)
    event_id = f"agent-{datetime.now(timezone.utc):%Y%m%dt%H%M%Sz}-{secrets.token_hex(4)}"
    event = {
        **identity, "eventId": event_id, "recordedAt": _now(), "actor": {"kind": "agent", "id": actor_id},
        "planId": plan["id"], "rowId": row["id"], "planFingerprint": plan_fingerprint(plan),
        "stepResults": results,
        "verdict": next((result["outcome"] for result in results
                         if result["outcome"] != "pass"), "pass"),
    }
    written: list[Path] = []
    with guard():
        try:
            event["evidence"] = _keep_evidence(cfg, root, plan, event_id, collected, written)
            ledger = append_review_event(
                cfg, root, plan["id"], event, expected_revision=revision, allow_owner=False
            )
        except BaseException:
            # Only files this call created: the run they belong to was not recorded.
            for path in reversed(written):
                path.rmdir() if path.is_dir() else path.unlink()
            raise
    return {"planId": plan["id"], "revision": ledger["revision"], "event": ledger["events"][-1]}

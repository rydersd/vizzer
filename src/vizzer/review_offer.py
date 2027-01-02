"""Offer review rows to the owner once the machine has done its part of them."""
from __future__ import annotations

from datetime import datetime, timezone
import secrets
from pathlib import Path

from .config import Config
from .review_adapters import load_adapter_registry
from .review_contract import ReviewContractError, append_run, plan_fingerprint
from .review_service import _index_runs, _ledger_path, _load_ledger, _load_plan_file, _plan_candidates, review_paths
from .testing_facts import ResultIndex, machine_selectors, passed_on

ACTOR = "test-run"


def _passed(row, index, results, target, commit) -> bool:
    return "machineCheck" in row or passed_on(machine_selectors(row.get("tests", []), index, results)[1], target, commit)


def _event(plan, row, commit, target):
    now = datetime.now(timezone.utc)
    said = ("No machine can check this row." if "machineCheck" in row else "The tests of this row passed.") + " This step is yours."
    # The steps were not done, so this is never a pass: it only says which build is ready for the owner.
    return {"eventId": f"tests-{now:%Y%m%dt%H%M%Sz}-{secrets.token_hex(4)}", "recordedAt": f"{now:%Y-%m-%dT%H:%M:%SZ}",
            "actor": {"kind": "agent", "id": ACTOR}, "planId": plan["id"], "rowId": row["id"],
            "planFingerprint": plan_fingerprint(plan), "commit": commit, "target": target, "evidence": [], "verdict": "skipped",
            "stepResults": [{"stepId": step["id"], "outcome": "skipped", "observation": said} for step in row["steps"]]}


def offer(root: Path, commit: str, target: str) -> int:
    """Record the tested build for every row whose own tests passed on it. Rows that need evidence wait for an agent."""
    from .render.testing import _test_index
    from .test_results import read_record

    cfg = Config.load(root)
    if not cfg.get("reviews.enabled", False):
        return 0
    paths = review_paths(cfg, root)
    registry = load_adapter_registry(cfg, root)
    index, results = _test_index(root), ResultIndex(read_record(root))
    offered = 0
    for path in _plan_candidates(paths):
        try:
            plan = _load_plan_file(path, registry, root)
            ledger_path = _ledger_path(paths, plan)
            ledger = _load_ledger(ledger_path, plan)
        except ReviewContractError:
            continue  # The testing page says so.
        targets, revision = _index_runs(ledger["events"])[1], ledger["revision"]
        for row in plan["rows"]:
            last = targets.get(row["id"], {}).get(target, {}).get("agent", {})
            if last.get("commit") == commit or any(need["required"] for need in row["evidenceRequirements"]):
                continue
            if _passed(row, index, results, target, commit):
                append_run(ledger_path, plan, _event(plan, row, commit, target), project_root=root,
                           expected_revision=revision, allow_owner=False)
                revision += 1
                offered += 1
    return offered

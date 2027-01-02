"""Offer review rows to the owner once the machine has done its part of them."""
from __future__ import annotations

from datetime import datetime, timezone
import secrets
from pathlib import Path

from .config import Config
from .record_identity import TEST_RUN
from .review_adapters import load_adapter_registry
from .review_contract import ReviewContractError, StaleRevision, append_run, plan_fingerprint
from .review_service import _index_runs, _ledger_path, _load_ledger, _load_plan_file, _plan_candidates, review_paths
from .testing_facts import ResultIndex, machine_selectors, passed_on
from .velocity import parse_stamp

TRIES = 5


def _passed(row, index, results, target, commit) -> bool:
    return "machineCheck" in row or passed_on(machine_selectors(row.get("tests", []), index, results)[1], target, commit)


def _event(plan, row, commit, target):
    now = datetime.now(timezone.utc)
    said = ("No machine can check this row." if "machineCheck" in row else "The tests of this row passed.") + " This step is yours."
    # The steps were not done, so this is never a pass: it only says which build is ready for the owner.
    return {"eventId": f"tests-{now:%Y%m%dt%H%M%Sz}-{secrets.token_hex(4)}", "recordedAt": f"{now:%Y-%m-%dT%H:%M:%SZ}",
            "actor": {"kind": "agent", "id": TEST_RUN}, "planId": plan["id"], "rowId": row["id"],
            "planFingerprint": plan_fingerprint(plan), "commit": commit, "target": target, "evidence": [], "verdict": "skipped",
            "stepResults": [{"stepId": step["id"], "outcome": "skipped", "observation": said} for step in row["steps"]]}


def _waiting(plan, ledger, target, commit, tested, ready):
    """The rows this run has something new to say about. A later run of a real agent stays the newest."""
    runs = _index_runs(ledger["events"])[1]
    for row in plan["rows"]:
        last = runs.get(row["id"], {}).get(target, {}).get("agent")
        if last and (last.get("commit") == commit or last["actor"]["id"] != TEST_RUN
                     and parse_stamp(last["recordedAt"]) >= parse_stamp(tested["at"])):
            continue
        if row["id"] in ready:
            yield row


def offer(root: Path, commit: str, target: str) -> int:
    """Record the tested build for every row whose own tests passed on it. Rows that need evidence wait for an agent."""
    from .render.testing import _test_index
    from .test_results import read_record

    cfg = Config.load(root)
    if not cfg.get("reviews.enabled", False):
        return 0
    paths = review_paths(cfg, root)
    registry = load_adapter_registry(cfg, root)
    index, offered = _test_index(root), 0
    for path in _plan_candidates(paths):
        try:
            plan = _load_plan_file(path, registry, root)
        except ReviewContractError:
            continue  # The testing page says so.
        ledger_path = _ledger_path(paths, plan)
        for attempt in range(TRIES):
            try:
                ledger = _load_ledger(ledger_path, plan)
            except ReviewContractError:
                break  # The testing page says so.
            # Read after the ledger: whoever records a newer commit writes its results first and its offers second.
            results = ResultIndex(read_record(root))
            tested = results.newest.get(target)
            if tested is None or tested["commit"] != commit:
                return offered  # The owner has a newer build to look at.
            ready = {row["id"] for row in plan["rows"] if not any(need["required"] for need in row["evidenceRequirements"])
                     and _passed(row, index, results, target, commit)}
            revision = ledger["revision"]
            try:
                for row in _waiting(plan, ledger, target, commit, tested, ready):
                    append_run(ledger_path, plan, _event(plan, row, commit, target), project_root=root,
                               expected_revision=revision, allow_owner=False)
                    revision += 1
                    offered += 1
                break
            except StaleRevision:  # The owner or another run wrote in between: look again at what is still open.
                if attempt == TRIES - 1:
                    raise
    return offered

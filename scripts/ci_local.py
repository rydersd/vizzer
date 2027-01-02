#!/usr/bin/env python3
"""Run vizzer's CI on this machine against the committed HEAD.

The jobs mirror the former GitHub Actions workflow: React views, the full test
suite on every supported Python, and the zipapp build. Each run checks HEAD out
into a fresh temporary worktree, so uncommitted edits never affect the result.

With --post, each job's result is published as a commit status on HEAD, under
the context names the main-branch ruleset requires ("test (3.9)" ... "pyz"),
so a pull request merges only on a passing local run of its exact head commit.

Usage: python3 scripts/ci_local.py [--post] [--keep] [--serial] [--jobs N]
Needs: git, uv (Pythons 3.9-3.13), node/npm, gh (only for --post).
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Optional

PYTHONS = ("3.9", "3.10", "3.11", "3.12", "3.13")
MIN_NODE_MAJOR = 24  # the former workflow pinned Node 24
# pytest ("12 passed in 3s"), vitest ("Tests  3 passed (3)") and Playwright ("4 passed (2.1s)").
COUNT_LINE = re.compile(r"\b\d+ (passed|failed|skipped)\b")
REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "src"))
from vizzer import checks, test_results  # noqa: E402


def _git(*args: str) -> str:
    return subprocess.run(["git", "-C", str(REPO), *args], check=True,
                          capture_output=True, text=True).stdout.strip()


class Runner:
    def __init__(self, src: Path, logs: Path) -> None:
        self.src = src
        self.logs = logs
        self.env = dict(os.environ,
                        GIT_AUTHOR_NAME="CI", GIT_AUTHOR_EMAIL="ci@example.com",
                        GIT_COMMITTER_NAME="CI", GIT_COMMITTER_EMAIL="ci@example.com")

    def steps(self, name: str, commands: list[list[str]]) -> tuple[bool, float]:
        """Run commands in order into one log; stop at the first failure."""
        log = self.logs / f"{name.replace(' ', '_').replace('(', '').replace(')', '')}.log"
        start = time.monotonic()
        with log.open("w", encoding="utf-8") as out:
            for command in commands:
                out.write(f"$ {' '.join(command)}\n")
                out.flush()
                code = subprocess.run(command, cwd=self.src, env=self.env,
                                      stdout=out, stderr=subprocess.STDOUT).returncode
                if code != 0:
                    out.write(f"exit {code}\n")
                    break
            else:
                code = 0
        seconds = time.monotonic() - start
        if code == 0:
            print(f"PASS  {name}  ({seconds:.0f}s)", flush=True)
            # A pass shows what ran, since logs are removed after a green run.
            for line in log.read_text(encoding="utf-8", errors="replace").splitlines():
                if COUNT_LINE.search(line):
                    print(f"      {line.strip()}", flush=True)
        else:
            print(f"FAIL  {name}  ({seconds:.0f}s)  log: {log}", flush=True)
            tail = log.read_text(encoding="utf-8", errors="replace").splitlines()[-25:]
            print("\n".join(f"      {line}" for line in tail), flush=True)
        return code == 0, seconds


def _node_version() -> str:
    try:
        return subprocess.run(["node", "--version"], check=True, capture_output=True,
                              text=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return ""


def _post(sha: str, results: dict[str, tuple[bool, float]], node: str) -> None:
    for context, (ok, seconds) in results.items():
        state = "success" if ok else "failure"
        subprocess.run(
            ["gh", "api", "-X", "POST", f"repos/{{owner}}/{{repo}}/statuses/{sha}",
             "-f", f"state={state}", "-f", f"context={context}",
             "-f", f"description=local CI {state} in {seconds:.0f}s (node {node})"],
            cwd=REPO, check=True, stdout=subprocess.DEVNULL)
    print(f"posted {len(results)} commit statuses on {sha[:7]}")


def _record_results(sha: str, logs: Path) -> None:
    try:
        files = sorted(logs.glob("*.xml"))
        if not files:
            return
        system = platform.system()
        target = os.environ.get("VIZZER_TEST_TARGET") or {"Darwin": "mac", "Linux": "linux", "Windows": "windows"}.get(
            system, system.lower())
        counts, unmatched = test_results.add(REPO, files, sha, target)
        print(test_results.summary(counts, unmatched), flush=True)
    except Exception as error:
        # Reporting cannot change the outcome of the jobs, even on an unexpected error.
        print("test results not recorded: " + " ".join(str(error).splitlines()), file=sys.stderr)


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--post", action="store_true",
                        help="publish each job result as a commit status on HEAD")
    parser.add_argument("--keep", action="store_true",
                        help="keep the temporary worktree for debugging")
    parser.add_argument("--serial", action="store_true",
                        help="run Python test jobs one at a time")
    parser.add_argument("--jobs", type=int, default=len(PYTHONS), metavar="N",
                        help="maximum concurrent Python test jobs (default: all)")
    args = parser.parse_args(argv)
    if args.jobs < 1:
        parser.error("--jobs must be at least 1")

    node = _node_version()
    try:
        node_major = int(node.lstrip("v").split(".")[0])
    except ValueError:
        node_major = 0
    if node_major < MIN_NODE_MAJOR:
        print(f"refusing: Node {MIN_NODE_MAJOR}+ required, found {node or 'none'}",
              file=sys.stderr)
        return 2

    sha = _git("rev-parse", "HEAD")
    if _git("status", "--porcelain", "--untracked-files=no"):
        print("note: uncommitted edits are not tested; CI runs committed HEAD", flush=True)
    if args.post:
        branch_heads = _git("branch", "-r", "--contains", sha)
        if not branch_heads:
            print("refusing --post: HEAD is not pushed to any remote branch", file=sys.stderr)
            return 2

    root = Path(tempfile.mkdtemp(prefix="vizzer-ci-"))
    src, logs = root / "src", root / "logs"
    logs.mkdir()
    (root / "dist").mkdir()
    results: dict[str, tuple[bool, float]] = {}
    contexts = ["react-views", "test setup", *[f"test ({v})" for v in PYTHONS], "pyz"]

    def report(call, *values):
        # A report that cannot be written never decides what the checks say.
        try:
            return call(REPO, *values)
        except (OSError, ValueError) as error:
            print(f"checks not reported: {error}", file=sys.stderr)

    report_id = report(checks.start, sha, contexts)

    def reported(runner, name, commands):
        report(checks.set_check, report_id, name, "running")
        stopped = threading.Event()

        def heartbeat():
            started = time.monotonic()
            while not stopped.wait(300):
                report(checks.set_check, report_id, name, "running", time.monotonic() - started)

        thread = threading.Thread(target=heartbeat, daemon=True)
        thread.start()
        try:
            ok, seconds = runner.steps(name, commands)
        finally:
            stopped.set()
            thread.join()
        report(checks.set_check, report_id, name, "passed" if ok else "failed", seconds)
        return ok, seconds

    try:
        _git("worktree", "add", "--detach", str(src), sha)
        print(f"local CI on {sha[:7]} with node {node}  (logs: {logs})", flush=True)
        run = Runner(src, logs)
        run.env["PLAYWRIGHT_JUNIT_OUTPUT_FILE"] = str(logs / "playwright.xml")
        results["react-views"] = reported(run, "react-views", [
            ["npm", "--prefix", "web", "ci"],
            ["npx", "--prefix", "web", "playwright", "install", "chromium"],
            ["uv", "run", "-q", "--python", "3.12", "--with", "pytest",
             "python", "-m", "pytest", "-q", "-p", "no:cacheprovider", "tests/test_web_bundles.py", f"--junitxml={logs / 'bundles.xml'}"],
            ["npm", "--prefix", "web", "run", "test:views", "--", "--reporter=default", "--reporter=junit",
             f"--outputFile.junit={logs / 'vitest.xml'}"],
            ["npm", "--prefix", "web", "run", "test:parity", "--", "--reporter=list,junit"],
        ])
        setup_ok, setup_s = reported(run, "test setup", [
            ["npm", "ci", "--prefix", "tools/developer-flow", "--ignore-scripts"],
            ["npm", "ci", "--prefix", "tools/markdown-editor", "--ignore-scripts"],
            ["npm", "run", "build", "--prefix", "tools/markdown-editor"],
            ["git", "diff", "--exit-code", "--",
             "src/vizzer/render/constellation/third-party",
             "tools/markdown-editor/bundle-inputs.json"],
        ])
        venvs = root / "venvs"
        venvs.mkdir()

        def run_test(version: str) -> tuple[str, tuple[bool, float]]:
            context = f"test ({version})"
            test_run = Runner(src, logs)
            test_run.env["UV_PROJECT_ENVIRONMENT"] = str(venvs / version)
            return context, reported(test_run, context, [
                ["uv", "run", "-q", "--python", version, "--with", "pytest",
                 "python", "-m", "pytest", "-q", "-p", "no:cacheprovider",
                 # Vite allows one build per project at a time and these jobs share
                 # a worktree; the react-views job already checks the bundles.
                 "--ignore=tests/test_web_bundles.py", "tests/", f"--junitxml={logs / ('pytest-' + version + '.xml')}"],
            ])
        if not setup_ok:
            for version in PYTHONS:
                results[f"test ({version})"] = (False, setup_s)
                report(checks.set_check, report_id, f"test ({version})", "skipped")
        elif args.serial:
            for version in PYTHONS:
                context, result = run_test(version)
                results[context] = result
        else:
            max_workers = min(args.jobs, len(PYTHONS))
            with ThreadPoolExecutor(max_workers=max_workers) as executor:
                futures = {version: executor.submit(run_test, version) for version in PYTHONS}
                # Resolve in context order even though each job prints on completion.
                for version in PYTHONS:
                    context, result = futures[version].result()
                    results[context] = result
        if all(results[f"test ({v})"][0] for v in PYTHONS):
            results["pyz"] = reported(run, "pyz", [
                ["uv", "run", "-q", "--python", "3.12", "python",
                 "scripts/build_pyz.py", str(root / "dist" / "vizzer.pyz")],
            ])
        else:
            results["pyz"] = (False, 0.0)
            report(checks.set_check, report_id, "pyz", "skipped")
            print("SKIP  pyz  (needs every test job to pass)", flush=True)
    finally:
        try:
            _record_results(sha, logs)
            report(checks.finish, report_id)
        finally:
            if not args.keep:
                subprocess.run(["git", "-C", str(REPO), "worktree", "remove", "--force", str(src)],
                               check=False, stderr=subprocess.DEVNULL)
                subprocess.run(["git", "-C", str(REPO), "worktree", "prune"], check=False)
                shutil.rmtree(src, ignore_errors=True)
                shutil.rmtree(root / "dist", ignore_errors=True)

    passed = bool(results) and all(ok for ok, _ in results.values())
    total = sum(seconds for _, seconds in results.values())
    print(f"{'PASSED' if passed else 'FAILED'}  {sha[:7]}  "
          f"{sum(ok for ok, _ in results.values())}/{len(results)} jobs  ({total:.0f}s)")
    if args.post:
        _post(sha, results, node)
    if passed and not args.keep:
        shutil.rmtree(root, ignore_errors=True)
    elif not passed:
        print(f"logs kept: {logs}")
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())

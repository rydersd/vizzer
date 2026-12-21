"""Local CI runs every React view's behaviour tests, not a hand-kept list."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]


def test_local_ci_runs_the_view_tests_script():
    source = (ROOT / "scripts/ci_local.py").read_text(encoding="utf-8")
    assert '"npm", "--prefix", "web", "run", "test:views"' in source


def test_view_tests_script_covers_every_vitest_file_and_skips_playwright():
    script = json.loads((ROOT / "web/package.json").read_text(encoding="utf-8"))["scripts"]["test:views"]
    assert not re.search(r"\.test\.tsx?\b", script), "no hand-kept file list"
    node = shutil.which("node")
    if node is None or not (ROOT / "web/node_modules/.bin/vitest").exists():
        pytest.skip("web dependencies are not installed")
    assert script.startswith("vitest run")
    listed = subprocess.run(
        [str(ROOT / "web/node_modules/.bin/vitest"), "list", "--filesOnly", *script.split()[2:]],
        cwd=ROOT / "web", capture_output=True, text=True, timeout=120,
    )
    assert listed.returncode == 0, listed.stderr
    files = {Path(line.strip()).name for line in listed.stdout.splitlines() if line.strip()}
    expected = {p.name for p in (ROOT / "web/tests").glob("*.test.ts*")}
    assert expected and expected <= files
    assert "parity.spec.ts" not in files


def test_view_tests_skip_every_playwright_spec():
    # Playwright specs (*.spec.ts) beyond parity, such as the work-queue and
    # perf specs, must never be collected by Vitest.
    script = json.loads((ROOT / "web/package.json").read_text(encoding="utf-8"))["scripts"]["test:views"]
    excluded = re.findall(r"--exclude[ =]['\"]?([^'\" ]+)", script)
    assert any(pattern.endswith("*.spec.ts") for pattern in excluded), script

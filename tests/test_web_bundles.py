"""React view platform bundle contract.

Story: product-spec/stories/react-view-platform.md.  Committed browser bundles
must be reproducible from ``web/`` so Vizzer users never need Node at runtime.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest


REPO_ROOT = Path(__file__).resolve().parents[1]
WEB_ROOT = REPO_ROOT / "web"
COMMITTED_BUNDLES = REPO_ROOT / "src" / "vizzer" / "render" / "web"


def _missing_web_tooling() -> str | None:
    if shutil.which("node") is None:
        return "Node is not installed; install the pinned web toolchain to check bundles"
    if not (WEB_ROOT / "node_modules").is_dir():
        return "web/node_modules is absent; run `npm ci --prefix web` to check bundles"
    return None


def test_every_browser_test_file_is_on_one_list():
    """A file that is on no list never runs, and nobody notices."""
    scripts = json.loads((WEB_ROOT / "package.json").read_text(encoding="utf-8"))["scripts"]
    listed = [name for script in ("test:parity", "test:speed")
              for name in re.findall(r"tests/(\S+\.spec\.ts)", scripts[script])]
    assert sorted(listed) == sorted(path.name for path in (WEB_ROOT / "tests").glob("*.spec.ts"))


def test_no_browser_test_uses_a_name_that_does_not_exist():
    """A merge can rename a helper; a test that still calls the old name fails only when it runs."""
    missing = _missing_web_tooling()
    if missing is not None:
        pytest.skip(missing)
    checked = subprocess.run(["npx", "--no-install", "tsc", "--noEmit", "-p", "tsconfig.tests.json"],
                             cwd=WEB_ROOT, capture_output=True, text=True, timeout=120)
    # The tests are not written for strict types; only names nobody defines are looked for.
    assert "error TS5" not in checked.stdout, checked.stdout
    assert [line for line in checked.stdout.splitlines() if re.search(r"error TS(2304|2552)\b", line)] == []


def test_committed_bundles_match_source():
    missing = _missing_web_tooling()
    if missing is not None:
        pytest.skip(missing)

    # Deliberately imported after the contributor-tooling skip: Vizzer remains
    # stdlib-only for users, while CI installs web dependencies before pytest.
    from vizzer.render.web_bundles import verify_committed_bundles

    mismatches = verify_committed_bundles(
        source_dir=WEB_ROOT,
        committed_dir=COMMITTED_BUNDLES,
    )

    assert mismatches == [], (
        "committed React bundles differ from `npm run build`; rebuild and commit: "
        + ", ".join(mismatches)
    )

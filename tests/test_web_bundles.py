"""React view platform bundle contract.

Story: product-spec/stories/react-view-platform.md.  Committed browser bundles
must be reproducible from ``web/`` so Vizzer users never need Node at runtime.
"""
from __future__ import annotations

import shutil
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

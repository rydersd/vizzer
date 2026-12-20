"""Reproducibility checks for committed React view bundles."""
from __future__ import annotations

import os
from pathlib import Path
import subprocess
import tempfile


def _relative_files(root: Path) -> set[str]:
    if not root.is_dir():
        return set()
    return {
        path.relative_to(root).as_posix()
        for path in root.rglob("*")
        if path.is_file()
    }


def verify_committed_bundles(
    *, source_dir: Path, committed_dir: Path,
) -> list[str]:
    """Build into isolation and return byte-different committed bundle paths."""
    source_dir = Path(source_dir).resolve()
    committed_dir = Path(committed_dir).resolve()
    with tempfile.TemporaryDirectory(prefix="vizzer-web-build-") as temporary:
        built_dir = Path(temporary)
        environment = os.environ.copy()
        environment.update({
            "VIZZER_BUILD_OUT_DIR": str(built_dir),
            "VIZZER_SKIP_COMMITTED_SYNC": "1",
        })
        subprocess.run(
            ["npm", "run", "build"],
            cwd=source_dir,
            env=environment,
            check=True,
            capture_output=True,
            text=True,
        )

        paths = _relative_files(built_dir) | _relative_files(committed_dir)
        differing = []
        for relative in sorted(paths):
            built = built_dir / relative
            committed = committed_dir / relative
            if not built.is_file() or not committed.is_file():
                differing.append(relative)
            elif built.read_bytes() != committed.read_bytes():
                differing.append(relative)
        return differing

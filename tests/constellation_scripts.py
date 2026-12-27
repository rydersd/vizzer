"""The map page's scripts as plain JavaScript, whether or not they have moved to TypeScript."""
from functools import lru_cache
from pathlib import Path
import subprocess

LOADER = Path(__file__).with_name("constellation_node_loader.cjs")


@lru_cache(maxsize=None)
def script(name: str) -> str:
    done = subprocess.run(["node", str(LOADER), name], capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stderr
    return done.stdout

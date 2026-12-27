"""The map page's modules as plain JavaScript, for tests that run them in Node."""
import atexit
from functools import lru_cache
from pathlib import Path
import shutil
import subprocess
import tempfile

LOADER = Path(__file__).with_name("constellation_node_loader.cjs")


@lru_cache(maxsize=None)
def map_script(name: str) -> str:
    done = subprocess.run(["node", str(LOADER), name], capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stderr
    return done.stdout


@lru_cache(maxsize=None)
def _folder() -> Path:
    folder = Path(tempfile.mkdtemp(prefix="vizzer-map-scripts-"))
    atexit.register(shutil.rmtree, folder, ignore_errors=True)
    return folder


def script_file(name: str) -> Path:
    """The same source as a file, for a test that hands Node a path."""
    path = _folder() / name
    path.write_text(map_script(name), encoding="utf-8")
    return path


def readable_page(html: str) -> str:
    """The page with its engine bundle replaced by the modules it was built from, in order.

    Tests can then run the page, in Node or a browser, and reach its functions by name.
    React's bundle stays as it ships. A page that is already readable is returned as it is.
    """
    if "<script data-vizzer-engine>" not in html and "globalThis.VizzerTestDriver=" in html:
        return html
    head, rest = html.split("<script data-vizzer-engine>", 1)
    _bundle, tail = rest.split("</script>", 1)
    assert head.rstrip().endswith("</script>")
    return head.rstrip()[:-len("</script>")] + "\n" + map_script("--page") + "\n</script>" + tail

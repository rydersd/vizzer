"""Projects that opt in run the hub's Vizzer instead of their own copy.

These start the real engine, so the version check that guards answers is exercised.
"""
import hashlib
import http.client
import json
import shutil
import subprocess
import sys
import time

import pytest

from test_question_http import _question, _request, _write_feed
from vizzer import hub_engine, hub_refresh, hub_registry, hub_servers, hub_watch
from vizzer.cli import main
from vizzer.install import _vendor

pytestmark = pytest.mark.skipif(
    sys.platform == "win32" or not shutil.which("lsof"), reason="needs ps and lsof")


@pytest.fixture
def project(tmp_path, make_repo):
    """A project whose own copy differs from the hub's Vizzer by one edited file."""
    root = make_repo(tmp_path, "mixed_proj")
    config = root / "vizzer/vizzer.toml"
    config.write_text(config.read_text() + '\n[activity]\npath = "vizzer/active-work.json"\n')
    _write_feed(root, _question())
    shutil.rmtree(root / "vizzer/engine", ignore_errors=True)
    _vendor(root / "vizzer/engine")
    copied = root / "vizzer/engine/vizzer/hub_page.py"
    copied.write_text(copied.read_text() + "\n# edited in this project\n")
    refresh_with_own_copy(root)
    return root


@pytest.fixture
def shared():
    return hub_engine.SharedEngine()


def refresh_with_own_copy(root):
    subprocess.run([sys.executable, str(root / "vizzer/engine"), "refresh", "--root", str(root)],
                   check=True, capture_output=True, timeout=60)


def share(root):
    assert main(["hub", "add", str(root), "--name", "Mine"]) == 0
    assert main(["hub", "engine", "Mine", "shared", "--drop-local-changes"]) == 0
    return hub_registry.load()[0]


def copy_of(root):
    return {p: p.read_bytes() for p in (root / "vizzer/engine").rglob("*") if p.suffix == ".py"}


def test_a_shared_project_runs_the_hub_vizzer_and_saves_its_answers(project, shared):
    before = copy_of(project)
    row = share(project)
    refresher = hub_refresh.Refresher(engine=shared.for_root(hub_registry.load))
    supervisor = hub_servers.Supervisor(hub_registry.load, refresher=refresher, shared=shared)
    try:
        supervisor.open(row)
        end = time.monotonic() + 60
        while (status := supervisor.status(row)).state == "starting" and time.monotonic() < end:
            time.sleep(0.1)
        assert status.state == "running", status.detail
        assert hub_engine.drawn_by(project) == shared.id, "the page is the shared Vizzer's"
        found = hub_servers.discover([row], shared)
        assert found == {row.id: status.port}, "a later check still knows this server"

        connection = http.client.HTTPConnection("127.0.0.1", status.port, timeout=20)
        _, context = _request(connection, "GET", "/api/questions")
        code, body = _request(
            connection, "POST", "/api/questions/question%3Aroute/answer",
            {"expectedRevision": 0, "expectedFingerprint": context["questions"][0]["fingerprint"],
             "answer": {"kind": "freeform", "text": "Shared it is."}},
            {"Origin": f"http://127.0.0.1:{status.port}", "X-Vizzer-CSRF": context["csrfToken"]})
        connection.close()
        assert code == 200, body
        ledger = json.loads((project / "vizzer/question-answers.json").read_text())
        assert ledger["answers"][-1]["text"] == "Shared it is."

        # Switching back stops the server the hub started, without a hub restart.
        assert main(["hub", "engine", "Mine", "own"]) == 0
        supervisor.rescan()
        assert supervisor.status(row).state == "stopped"
    finally:
        supervisor.close()
    assert copy_of(project) == before, "the project's own copy is untouched"


def test_switching_refuses_to_lose_what_only_the_project_has(
        project, tmp_path, monkeypatch, capsys):
    assert main(["hub", "add", str(project), "--name", "Mine"]) == 0
    package = project / "vizzer/engine/vizzer"
    (package / "adapters/catalog_table.py").write_text("# only here\n")
    assert main(["hub", "engine", "Mine", "shared"]) != 0
    said = capsys.readouterr()
    assert "adapters/catalog_table.py" in said.out + said.err
    assert "hub_page.py" in said.out + said.err
    assert hub_registry.load()[0].engine == "own"

    # A file that is merely old loses nothing.
    (package / "adapters/catalog_table.py").unlink()
    old = (package / "hub_page.py").read_bytes()
    recorded = hashlib.sha1(b"blob %d\0" % len(old) + old).hexdigest()
    monkeypatch.setattr(hub_engine, "_recorded_blobs", lambda: {recorded})
    assert main(["hub", "engine", "Mine", "shared"]) == 0
    assert hub_registry.load()[0].engine == "shared"
    assert hub_registry.set_watch("Mine", False).engine == "shared", "other settings keep it"

    # A project without a copy needs none.
    bare = tmp_path / "bare"
    (bare / "vizzer").mkdir(parents=True)
    (bare / "vizzer/vizzer.toml").write_text('[project]\nname = "Bare"\n')
    assert hub_registry.add(bare).engine == "shared"
    assert main(["hub", "engine", "Bare", "own"]) != 0, "it has no copy to go back to"


def test_pages_drawn_by_another_version_are_redrawn_once(project, shared):
    share(project)
    now, runs = [0.0], []
    refresher = hub_refresh.Refresher(engine=shared.for_root(hub_registry.load))

    def refresh(root):
        runs.append(root)
        return refresher.run(root)

    watcher = hub_watch.Watcher(hub_registry.load, refresh=refresh,
                                clock=lambda: now[0], shared=shared)

    def pass_time():
        for _ in range(4):
            watcher.tick()
            now[0] += 4

    assert hub_engine.drawn_by(project) != shared.id
    pass_time()
    assert (hub_engine.drawn_by(project), len(runs)) == (shared.id, 1)
    refresh_with_own_copy(project)  # an agent follows the project's own instructions
    assert hub_engine.drawn_by(project) != shared.id
    pass_time()
    assert (hub_engine.drawn_by(project), len(runs)) == (shared.id, 2)
    pass_time()
    assert len(runs) == 2, "a page that is already right is left alone"

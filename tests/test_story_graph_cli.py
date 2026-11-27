import contextlib
import io
import json
import os
import shutil
from pathlib import Path

import pytest

from vizzer.cli import main

FIXTURE = Path(__file__).parent / "fixtures" / "mixed_proj"
STORE = "story-graph"


def _project(tmp_path, configured=True):
    repo = tmp_path / "proj"
    shutil.copytree(FIXTURE, repo)
    if configured:
        toml = repo / "vizzer" / "vizzer.toml"
        toml.write_text(toml.read_text() + f'\n[story_graph]\nstore = "{STORE}"\n')
    return repo


def _run(*argv):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = main(list(argv))
    return code, out.getvalue(), err.getvalue()


def _ops_file(tmp_path, ops, expected_revision=None, name="ops.json"):
    path = tmp_path / name
    path.write_text(json.dumps({"expected_revision": expected_revision, "ops": ops}))
    return str(path)


def _add(title="Opening"):
    return {"op": "add_node", "level": "movement", "title": title, "parent": None}


def _synced(repo):
    assert _run("sync", "--root", str(repo))[0] == 0
    assert _run("render", "--root", str(repo))[0] == 0


def test_story_apply_adds_node(tmp_path):
    repo = _project(tmp_path)
    code, out, err = _run("story", "apply", "--root", str(repo),
                          "--file", _ops_file(tmp_path, [_add()]))
    assert (code, out.strip(), err) == (0, "story graph revision 1", "")
    graph = json.loads((repo / STORE / "graph.json").read_text())
    assert [n["title"] for n in graph["nodes"].values()] == ["Opening"]
    code, out, _ = _run("story", "undo", "--root", str(repo))
    assert (code, out.strip()) == (0, "story graph revision 2")


def test_story_apply_refuses_owner_only_op(tmp_path):
    repo = _project(tmp_path)
    _run("story", "apply", "--root", str(repo), "--file", _ops_file(tmp_path, [_add()]))
    node_id = next(iter(json.loads((repo / STORE / "graph.json").read_text())["nodes"]))
    ops = [{"op": "set_state", "id": node_id, "state": "approved"}]
    code, out, err = _run("story", "apply", "--root", str(repo),
                          "--file", _ops_file(tmp_path, ops, name="owner.json"))
    assert code == 2
    assert "set_state" in err and "owner-only" in err
    assert out == ""


def test_story_apply_conflict_exit_3(tmp_path):
    repo = _project(tmp_path)
    code, _, err = _run("story", "apply", "--root", str(repo),
                        "--file", _ops_file(tmp_path, [_add()], expected_revision=5))
    assert code == 3
    assert "revision" in err


def test_story_commands_need_configuration(tmp_path):
    repo = _project(tmp_path, configured=False)
    ops = _ops_file(tmp_path, [_add()])
    for argv in (["story", "apply", "--root", str(repo), "--file", ops],
                 ["story", "undo", "--root", str(repo)]):
        code, out, err = _run(*argv)
        assert code == 2
        assert "story graph is not configured" in err
    assert not (repo / STORE).exists()


def test_check_reports_foreign_folder(tmp_path):
    repo = _project(tmp_path)
    _synced(repo)
    assert _run("story", "apply", "--root", str(repo),
                "--file", _ops_file(tmp_path, [_add()]))[0] == 0
    assert _run("check", "--root", str(repo))[0] == 0
    foreign = repo / STORE / "nodes" / "stray-folder"
    foreign.mkdir()
    code, out, _ = _run("check", "--root", str(repo))
    assert code != 0
    assert "unowned-folder" in out and "stray-folder" in out


def test_check_unchanged_when_story_mode_disabled(tmp_path):
    repo = _project(tmp_path, configured=False)
    _synced(repo)
    code, out, err = _run("check", "--root", str(repo))
    assert (code, out.strip()) == (0, "check: up to date")
    assert "story" not in out + err


def test_damaged_graph_fails_check_and_is_not_rewritten(tmp_path):
    repo = _project(tmp_path)
    _synced(repo)
    _run("story", "apply", "--root", str(repo), "--file", _ops_file(tmp_path, [_add()]))
    graph = repo / STORE / "graph.json"
    graph.write_text("{ not json")
    damaged = graph.read_bytes()
    code, out, err = _run("check", "--root", str(repo))
    assert code != 0 and (out + err).strip()
    code, out, err = _run("story", "apply", "--root", str(repo),
                          "--file", _ops_file(tmp_path, [_add("Second")], name="two.json"))
    assert code != 0 and err.strip()
    assert graph.read_bytes() == damaged


def test_check_reports_unwritable_store_without_traceback(tmp_path):
    if os.geteuid() == 0:
        pytest.skip("root ignores file permissions")
    repo = _project(tmp_path)
    _synced(repo)
    assert _run("story", "apply", "--root", str(repo), "--file", _ops_file(tmp_path, [_add()]))[0] == 0
    store = repo / STORE
    (store / ".lock").unlink()
    store.chmod(0o555)
    try:
        code, out, err = _run("check", "--root", str(repo))
    finally:
        store.chmod(0o755)
    assert code == 2
    assert "check: story graph: " in out and "Permission denied" in out
    assert "Traceback" not in out + err


def test_story_seed_prints_copy_errors_and_exits_2(tmp_path):
    from vizzer import story_graph_seed
    repo = tmp_path / "lantern"
    shutil.copytree(Path(__file__).parent / "fixtures" / "story_project", repo)
    real, calls = story_graph_seed._write, []

    def flaky(folder, name, data):
        calls.append(name)
        if len(calls) in (2, 5):
            raise OSError("disk full")
        return real(folder, name, data)

    story_graph_seed._write = flaky
    try:
        code, out, err = _run("story", "seed", "--root", str(repo))
    finally:
        story_graph_seed._write = real
    assert code == 2
    assert out.count("copy failed:") == 2 and "disk full" in out
    assert "created 28 nodes" in out
    assert (repo / "Lantern Road - viz" / "graph.json").exists()

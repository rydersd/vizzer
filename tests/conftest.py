import os
import shutil
import socket
import subprocess
import json
import re
from pathlib import Path

import pytest


FIXTURES = Path(__file__).parent / "fixtures"
FIXTURE_DATE = "2026-01-02T03:04:05Z"


def feedback_page_props(html: str) -> dict:
    """Decode the React feedback view props without inspecting its bundle."""
    match = re.search(
        r'<script id="vizzer-props" type="application/json">(.*?)</script>',
        html,
        re.DOTALL,
    )
    assert match, "feedback page did not embed React props"
    return json.loads(match.group(1))


@pytest.fixture(scope="session")
def _closed_loopback_port():
    # Bound but never listening: connections are refused, and nothing else can take the port.
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    yield sock.getsockname()[1]
    sock.close()


@pytest.fixture(autouse=True)
def _no_private_themes(monkeypatch, tmp_path_factory):
    """Never read or publish the private themes and fonts of whoever runs the tests."""
    monkeypatch.setenv("VIZZER_HOME", str(tmp_path_factory.mktemp("vizzer-home")))


@pytest.fixture(autouse=True)
def _isolate_cluster_load(monkeypatch, _closed_loopback_port):
    """Keep served pages off the machine's live LocalCluster feed.

    Projects that leave cluster_load_url at its default would otherwise read
    whatever LocalCluster runs locally, so results would depend on the machine.
    Tests that need a feed set cluster_load_url in their own vizzer.toml.
    """
    from vizzer import config

    monkeypatch.setitem(config.DEFAULTS, "cluster_load_url",
                        f"http://127.0.0.1:{_closed_loopback_port}/_llm-switcher/machines")


def run_git(repo, *args, env=None):
    return subprocess.run(
        ["git", "-C", str(repo), "-c", "user.name=Fixture",
         "-c", "user.email=fx@example.com", *args],
        check=True,
        capture_output=True,
        text=True,
        env={**os.environ, **(env or {})},
    )


@pytest.fixture
def make_repo():
    def _make_repo(tmp_path, fixture: str) -> Path:
        repo = tmp_path / "proj"
        shutil.copytree(FIXTURES / fixture, repo)
        run_git(repo, "init", "-b", "main")
        run_git(repo, "add", "-A")
        run_git(
            repo,
            "commit",
            "-m",
            "fixture",
            env={"GIT_AUTHOR_DATE": FIXTURE_DATE,
                 "GIT_COMMITTER_DATE": FIXTURE_DATE},
        )
        return repo

    return _make_repo

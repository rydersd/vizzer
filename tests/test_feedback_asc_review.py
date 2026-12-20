"""Security regressions for App Store Connect feedback capture."""
from __future__ import annotations

import json
import subprocess

import pytest

from vizzer import feedback
from vizzer.config import Config, ConfigError
from test_feedback_asc import _fetcher


def _configure_asc(repo, key_path, *, app_id="123456789"):
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + "\n[feedback.app_store_connect]\n"
                      f"app_id = {json.dumps(app_id)}\n"
                      'issuer_id = "issuer-id"\n'
                      'key_id = "key-id"\n'
                      f"key_path = {json.dumps(str(key_path))}\n"
                      'sources = ["testflight", "reviews"]\n')


def test_asc_fetch_refuses_redirects(monkeypatch):
    """A redirect must never reach a target with the bearer credential."""
    target_requests = []

    class RedirectingOpener:
        def __init__(self, handler):
            self.handler = handler

        def open(self, request, timeout):
            self.handler.redirect_request(
                request, None, 302, "Found", {}, "https://redirected.example/private"
            )

    def build_opener(handler):
        return RedirectingOpener(handler)

    def legacy_urlopen(request, timeout):
        target_requests.append("https://redirected.example/private")
        return type("Response", (), {
            "__enter__": lambda self: self,
            "__exit__": lambda self, *unused: False,
            "read": lambda self: b"{}",
        })()

    monkeypatch.setattr(feedback, "app_store_token", lambda cfg, root: "test-token")
    monkeypatch.setattr(feedback.urllib.request, "build_opener", build_opener)
    monkeypatch.setattr(feedback.urllib.request, "urlopen", legacy_urlopen)

    fetch = feedback._default_app_store_fetcher(None, None)
    with pytest.raises(ValueError, match=r"redirect.*302") as error:
        fetch("/v1/apps/123/customerReviews")
    assert "test-token" not in str(error.value)
    assert target_requests == []


def test_asc_fetch_caps_response_size(monkeypatch):
    class OversizedResponse:
        def __enter__(self):
            return self

        def __exit__(self, *unused):
            return False

        def read(self, limit=None):
            assert limit == feedback._ASC_MAX_RESPONSE_BYTES + 1
            return b"x" * limit

    class Opener:
        def open(self, request, timeout):
            return OversizedResponse()

    monkeypatch.setattr(feedback, "app_store_token", lambda cfg, root: "test-token")
    monkeypatch.setattr(feedback.urllib.request, "build_opener", lambda handler: Opener())
    monkeypatch.setattr(feedback.urllib.request, "urlopen", lambda request, timeout: OversizedResponse())

    with pytest.raises(ValueError, match="response exceeds"):
        feedback._default_app_store_fetcher(None, None)("/v1/apps/123/customerReviews")


def test_theme_label_refused_when_cache_text_missing(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + "\n[[feedback_source]]\n"
                      'id = "notes"\nadapter = "manual"\n')
    cfg = Config.load(repo)
    item = feedback.add_manual(cfg, repo, "notes", "Private report", today="2026-12-20")
    (feedback._cache_dir(cfg, repo) / "notes" / f"{item['sourceId']}.json").unlink()

    with pytest.raises(ValueError, match="could not load raw feedback"):
        feedback.add_theme_proposal(
            cfg, repo, item=item["id"], capability="capability:drawing",
            label="independent category", by="theme-agent", today="2026-12-20",
        )


def test_key_path_inside_project_refused_even_through_symlinks(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    outside_dir = tmp_path / "outside-keys"
    outside_dir.mkdir()
    (outside_dir / "AuthKey.p8").write_text("test-only external key reference")
    # A symlinked leaf and a symlinked ancestor both resolve outside the project,
    # but git could track either link, so both are refused as inside the project.
    leaf = repo / "keys-leaf" / "AuthKey.p8"
    leaf.parent.mkdir()
    leaf.symlink_to(outside_dir / "AuthKey.p8")
    (repo / "keys").symlink_to(outside_dir, target_is_directory=True)
    for key_path in (leaf, repo / "keys" / "AuthKey.p8"):
        config = repo / "vizzer" / "vizzer.toml"
        original = config.read_text()
        _configure_asc(repo, key_path)
        with pytest.raises(ValueError, match="must not be inside the project"):
            feedback._app_store_key_path(Config.load(repo), repo)
        config.write_text(original)


def test_theme_proposal_checks_asc_attribute_text(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    key_path = tmp_path / "private" / "AuthKey-outside.p8"
    key_path.parent.mkdir()
    key_path.write_text("test-only external key reference")
    _configure_asc(repo, key_path)
    cfg = Config.load(repo)
    feedback.capture(cfg, repo, app_store_fetcher=_fetcher([]), today="2026-12-20")

    for item in ("app-store-reviews:review-33", "app-store-testflight:beta-17"):
        feedback.add_theme_proposal(cfg, repo, item=item, capability="capability:drawing",
                                    label="input latency", by="theme-agent", today="2026-12-20")
    with pytest.raises(ValueError, match="copied from raw feedback"):
        feedback.add_theme_proposal(cfg, repo, item="app-store-reviews:review-33",
                                    capability="capability:drawing",
                                    label="The pen line is behind my hand.", by="theme-agent",
                                    today="2026-12-20")

def test_asc_endpoints_are_scoped_to_app_id(tmp_path, make_repo):
    key_path = tmp_path / "outside-key-reference"
    key_path.write_text("test-only external key reference")

    def captured_paths(parent, app_id):
        parent.mkdir()
        repo = make_repo(parent, "mixed_proj")
        _configure_asc(repo, key_path, app_id=app_id)
        calls = []

        def fetch(endpoint):
            calls.append(endpoint)
            return {"data": []}

        feedback.capture(Config.load(repo), repo, app_store_fetcher=fetch, today="2026-12-20")
        return calls

    first = captured_paths(tmp_path / "first", "123456789")
    second = captured_paths(tmp_path / "second", "987654321")
    assert first == [
        "/v1/apps/123456789/betaFeedbackScreenshotSubmissions",
        "/v1/apps/123456789/betaFeedbackCrashSubmissions",
        "/v1/apps/123456789/customerReviews",
    ]
    assert second == [path.replace("123456789", "987654321") for path in first]

    invalid_parent = tmp_path / "invalid"
    invalid_parent.mkdir()
    invalid = make_repo(invalid_parent, "mixed_proj")
    _configure_asc(invalid, key_path, app_id="not-digits")
    with pytest.raises(ConfigError, match="app_id.*digits"):
        Config.load(invalid)

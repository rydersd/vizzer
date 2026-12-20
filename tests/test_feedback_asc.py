"""App Store Connect feedback: product-spec/stories/feedback-app-store-connect.md.

The optional App Store Connect source reports an absent configuration as not
configured, not as zero feedback.  Its read-only capture and an offline export
import normalize the same API documents into the existing private cache and
tracked id-only ledger.  Keys and raw feedback must never escape either safe
location.  Theme proposals become reusable only after an owner confirms them.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest

from vizzer.config import Config
from vizzer.feedback import add_manual, capture, ledger_path, read_ledger


KEY_TEXT = "-----BEGIN PRIVATE KEY-----\nprivate-key-must-not-leak\n-----END PRIVATE KEY-----\n"
API_DOCUMENTS = {
    "/v1/apps/123456789/betaFeedbackScreenshotSubmissions": {
        "data": [{
            "id": "beta-17",
            "type": "betaFeedbackScreenshotSubmission",
            "attributes": {
                "comment": "The brush lags after a long stroke.",
                "email": "testflight-person@example.test",
                "createdDate": "2026-12-20T12:00:00Z",
                "screenshots": [{"url": "https://private.example/beta-17.png"}],
            },
        }],
    },
    "/v1/apps/123456789/betaFeedbackCrashSubmissions": {
        "data": [{
            "id": "crash-18",
            "type": "betaFeedbackCrashSubmission",
            "attributes": {
                "comment": "The app stopped after opening a large canvas.",
                "createdDate": "2026-12-20T12:30:00Z",
            },
        }],
    },
    "/v1/apps/123456789/customerReviews": {
        "data": [{
            "id": "review-33",
            "type": "customerReviews",
            "attributes": {
                "title": "Latency",
                "body": "The pen line is behind my hand.",
                "reviewerNickname": "StorePerson",
                "createdDate": "2026-12-20T13:00:00Z",
                "screenshots": [{"url": "https://private.example/review-33.png"}],
            },
        }],
    },
}


def _fetcher(calls):
    """A network-free App Store Connect client substitute."""
    def fetch(endpoint: str) -> dict:
        calls.append(endpoint)
        return json.loads(json.dumps(API_DOCUMENTS[endpoint]))
    return fetch


def _configure_asc(repo: Path, key_path: Path) -> None:
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + "\n[feedback.app_store_connect]\n"
                      'app_id = "123456789"\n'
                      'issuer_id = "issuer-id"\n'
                      'key_id = "key-id"\n'
                      f"key_path = {json.dumps(str(key_path))}\n"
                      'sources = ["testflight", "reviews"]\n')


def _tracked_text(repo: Path) -> str:
    """Return all committed and currently-trackable text, excluding ignores."""
    names = subprocess.run(
        ["git", "-C", str(repo), "ls-files", "--cached", "--others", "--exclude-standard"],
        check=True, capture_output=True, text=True,
    ).stdout.splitlines()
    return "\n".join((repo / name).read_text(errors="ignore") for name in names
                     if (repo / name).is_file())


def _entry_ids(cfg, repo: Path) -> list[str]:
    return [entry["id"] for entry in read_ledger(cfg, repo)["entries"]]


def test_unconfigured_source_is_not_zero(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    calls = []
    statuses = capture(Config.load(repo), repo, app_store_fetcher=_fetcher(calls),
                       today="2026-12-20")

    by_id = {status["id"]: status for status in statuses}
    for source in ("testflight", "reviews"):
        status = by_id[f"app-store-connect:{source}"]
        assert status["adapter"] == "app_store_connect"
        assert status["state"] == "not configured"
        assert status["captured"] is None
    assert calls == []


def test_key_inside_project_is_refused(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    inside = repo / "AuthKey-inside.p8"
    inside.write_text(KEY_TEXT)
    _configure_asc(repo, inside)
    with pytest.raises(ValueError, match="inside.*project"):
        capture(Config.load(repo), repo, app_store_fetcher=_fetcher([]), today="2026-12-20")

    tracked_parent = tmp_path / "tracked-key-case"
    tracked_parent.mkdir()
    tracked_repo = make_repo(tracked_parent, "mixed_proj")
    tracked = tracked_repo / "AuthKey-tracked.p8"
    tracked.write_text(KEY_TEXT)
    subprocess.run(["git", "-C", str(tracked_repo), "add", tracked.name], check=True)
    _configure_asc(tracked_repo, tracked)
    with pytest.raises(ValueError):
        capture(Config.load(tracked_repo), tracked_repo, app_store_fetcher=_fetcher([]),
                today="2026-12-20")


def test_private_text_stays_in_cache(tmp_path, make_repo, capsys):
    repo = make_repo(tmp_path, "mixed_proj")
    key_path = tmp_path / "private" / "AuthKey-outside.p8"
    key_path.parent.mkdir()
    key_path.write_text(KEY_TEXT)
    _configure_asc(repo, key_path)
    cfg = Config.load(repo)

    capsys.readouterr()
    statuses = capture(cfg, repo, app_store_fetcher=_fetcher([]), today="2026-12-20")
    stdout = capsys.readouterr().out
    assert {status["id"] for status in statuses} >= {
        "app-store-connect:testflight", "app-store-connect:reviews"}
    assert _entry_ids(cfg, repo) == [
        "app-store-testflight:beta-17", "app-store-testflight:crash-18",
        "app-store-reviews:review-33"]

    cache_text = "\n".join(path.read_text() for path in
                           (repo / cfg.get("feedback.cache_dir")).rglob("*.json"))
    ledger_text = ledger_path(cfg, repo).read_text()
    for private in ("The brush lags after a long stroke.",
                    "The app stopped after opening a large canvas.",
                    "testflight-person@example.test", "StorePerson",
                    "https://private.example/review-33.png"):
        assert private in cache_text
        assert private not in ledger_text
        assert private not in _tracked_text(repo)
    for destination in (cache_text, ledger_text, stdout, _tracked_text(repo)):
        assert KEY_TEXT not in destination


def test_manual_import_matches_api_shape(tmp_path, make_repo):
    from vizzer.feedback import import_app_store_export

    api_parent = tmp_path / "api"
    api_parent.mkdir()
    api_repo = make_repo(api_parent, "mixed_proj")
    key_path = tmp_path / "AuthKey-outside.p8"
    key_path.write_text(KEY_TEXT)
    _configure_asc(api_repo, key_path)
    api_cfg = Config.load(api_repo)
    capture(api_cfg, api_repo, app_store_fetcher=_fetcher([]), today="2026-12-20")

    export_parent = tmp_path / "export"
    export_parent.mkdir()
    imported_repo = make_repo(export_parent, "mixed_proj")
    imported_cfg = Config.load(imported_repo)
    imported = import_app_store_export(
        imported_cfg, imported_repo, documents=API_DOCUMENTS, today="2026-12-20")

    assert [entry["id"] for entry in imported] == _entry_ids(api_cfg, api_repo)
    assert read_ledger(imported_cfg, imported_repo) == read_ledger(api_cfg, api_repo)
    imported_cache = "\n".join(path.read_text() for path in
                                 (imported_repo / imported_cfg.get("feedback.cache_dir")).rglob("*.json"))
    assert "The brush lags after a long stroke." in imported_cache
    assert "StorePerson" in imported_cache


def test_confirmed_themes_match_new_items(tmp_path, make_repo):
    from vizzer.feedback import add_theme_proposal, confirm_theme, match_confirmed_themes

    repo = make_repo(tmp_path, "mixed_proj")
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + "\n[[feedback_source]]\n"
                      'id = "notes"\n'
                      'adapter = "manual"\n')
    cfg = Config.load(repo)
    first = add_manual(cfg, repo, "notes", "First report", today="2026-12-20")["id"]
    proposal = add_theme_proposal(
        cfg, repo, item=first, capability="capability:drawing", label="stroke latency",
        by="theme-agent", today="2026-12-20")
    confirmed = confirm_theme(cfg, repo, proposal_id=proposal["id"], by="owner",
                              today="2026-12-20")
    assert confirmed["capability"] == "capability:drawing"
    later = add_manual(cfg, repo, "notes", "Later report", today="2026-12-21")["id"]

    assert match_confirmed_themes(
        cfg, repo, item=later, capability="capability:drawing",
        candidates=["stroke latency"],
    ) == [{"id": confirmed["id"], "label": "stroke latency", "state": "matched"}]


def test_api_token_is_signed_without_reading_the_key_into_vizzer(tmp_path, make_repo):
    """ES256 JWT signed by the system openssl from the key path; the key never enters a tracked file."""
    import base64
    import shutil
    if not shutil.which("openssl"):
        pytest.skip("openssl not installed")
    from vizzer.feedback import app_store_token

    key_path = tmp_path / "private" / "AuthKey-test.p8"
    key_path.parent.mkdir()
    subprocess.run(["openssl", "genpkey", "-algorithm", "EC", "-pkeyopt",
                    "ec_paramgen_curve:P-256", "-out", str(key_path)], check=True,
                   capture_output=True)
    repo = make_repo(tmp_path, "mixed_proj")
    _configure_asc(repo, key_path)
    token = app_store_token(Config.load(repo), repo, now=1_800_000_000)

    def part(value):
        return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    header, claims, signature = token.split(".")
    assert json.loads(part(header)) == {"alg": "ES256", "kid": "key-id", "typ": "JWT"}
    body = json.loads(part(claims))
    assert body["iss"] == "issuer-id" and body["aud"] == "appstoreconnect-v1"
    assert body["iat"] == 1_800_000_000 and 0 < body["exp"] - body["iat"] <= 1200
    raw = part(signature)
    assert len(raw) == 64  # JOSE r||s, not DER
    # verify with the public half: convert r||s back to DER for openssl
    def der_int(value):
        value = value.lstrip(b"\0") or b"\0"
        if value[0] & 0x80:
            value = b"\0" + value
        return b"\x02" + bytes([len(value)]) + value
    seq = der_int(raw[:32]) + der_int(raw[32:])
    (tmp_path / "sig.der").write_bytes(b"\x30" + bytes([len(seq)]) + seq)
    (tmp_path / "signed.txt").write_text(f"{header}.{claims}")
    pub = tmp_path / "pub.pem"
    subprocess.run(["openssl", "pkey", "-in", str(key_path), "-pubout", "-out", str(pub)],
                   check=True, capture_output=True)
    verified = subprocess.run(["openssl", "dgst", "-sha256", "-verify", str(pub), "-signature",
                               str(tmp_path / "sig.der"), str(tmp_path / "signed.txt")],
                              capture_output=True, text=True)
    assert verified.returncode == 0, verified.stdout + verified.stderr
    assert key_path.read_text() not in _tracked_text(repo)


def test_owner_can_merge_a_proposed_theme_into_a_confirmed_one(tmp_path, make_repo):
    from vizzer.feedback import add_theme_proposal, confirm_theme, match_confirmed_themes

    repo = make_repo(tmp_path, "mixed_proj")
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + "\n[[feedback_source]]\n"
                      'id = "notes"\n'
                      'adapter = "manual"\n')
    cfg = Config.load(repo)
    first = add_manual(cfg, repo, "notes", "First report", today="2026-12-20")["id"]
    second = add_manual(cfg, repo, "notes", "Second report", today="2026-12-20")["id"]
    kept = confirm_theme(cfg, repo, by="owner", today="2026-12-20", proposal_id=add_theme_proposal(
        cfg, repo, item=first, capability="capability:drawing", label="stroke latency",
        by="theme-agent", today="2026-12-20")["id"])
    duplicate = add_theme_proposal(cfg, repo, item=second, capability="capability:drawing",
                                   label="pen lag", by="theme-agent", today="2026-12-20")
    merged = confirm_theme(cfg, repo, proposal_id=duplicate["id"], by="owner",
                           today="2026-12-20", merge_into=kept["id"])
    assert merged["id"] == kept["id"]
    # the merged phrasing now finds the kept theme
    assert match_confirmed_themes(cfg, repo, item=second, capability="capability:drawing",
                                  candidates=["pen lag"]) == [
        {"id": kept["id"], "label": "stroke latency", "state": "matched"}]

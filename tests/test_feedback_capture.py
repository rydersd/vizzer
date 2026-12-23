"""Feedback capture: product-spec/stories/feedback-capture.md.

Feedback sources are adapters declared in config. Raw text, authors and links
stay in a local, self-ignoring cache; the tracked ledger holds only source,
id and date (plus a summary the capturing person wrote). The ledger merges by
union. A failing source reports its reason, never "no feedback".
"""
import http.client
import http.server
import json
import os
import stat
import subprocess
import threading
from pathlib import Path

import pytest

from conftest import feedback_page_props
from vizzer.cli import main
from vizzer.config import Config, ConfigError
from vizzer.feedback import (
    add_manual, capture, ledger_path, read_ledger, union_feedback_ledgers,
)

SOURCES = '''
[[feedback_source]]
id = "issues"
adapter = "github_issues"
query = "label:feedback"
[[feedback_source]]
id = "notes"
adapter = "manual"
'''

ISSUES = [
    {"number": 12, "title": "Brush lags on big canvas",
     "body": "When I paint on a 8k canvas the brush trails behind my pen.",
     "author": {"login": "sasha-reviewer"}, "url": "https://github.com/o/r/issues/12",
     "updatedAt": "2026-12-18T10:00:00Z"},
    {"number": 15, "title": "Export loses layers",
     "body": "PSD export flattens everything.",
     "author": {"login": "kim-tester"}, "url": "https://github.com/o/r/issues/15",
     "updatedAt": "2026-12-19T10:00:00Z"},
]


def _repo(tmp_path, make_repo) -> Path:
    repo = make_repo(tmp_path, "mixed_proj")
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + SOURCES)
    return repo


def _runner(issues):
    calls = []

    def run(argv):
        calls.append(argv)
        return json.dumps(issues)
    run.calls = calls
    return run


def _tracked_text(repo: Path) -> str:
    """Every file git would track: committed or not ignored."""
    listed = subprocess.run(
        ["git", "-C", str(repo), "ls-files", "--cached", "--others", "--exclude-standard"],
        check=True, capture_output=True, text=True).stdout.split()
    return "\n".join((repo / name).read_text(errors="ignore") for name in listed
                     if (repo / name).is_file())


def test_adapters_declared_in_config(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    sources = Config.load(repo).feedback_sources()
    assert [(s["id"], s["adapter"]) for s in sources] == [
        ("issues", "github_issues"), ("notes", "manual")]
    assert sources[0]["query"] == "label:feedback"
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + '[[feedback_source]]\nid = "x"\nadapter = "carrier-pigeon"\n')
    with pytest.raises(ConfigError, match="carrier-pigeon"):
        Config.load(repo)
    toml.write_text(toml.read_text().replace('id = "x"', 'id = "notes"')
                    .replace("carrier-pigeon", "manual"))
    with pytest.raises(ConfigError, match="notes"):
        Config.load(repo)


def test_github_issue_recapture_updates_not_duplicates(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    run = _runner(ISSUES)
    statuses = capture(cfg, repo, runner=run, today="2026-12-20")
    assert {s["id"]: s["ok"] for s in statuses}["issues"] is True
    assert run.calls and run.calls[0][:3] == ["gh", "issue", "list"]
    assert "label:feedback" in run.calls[0]
    entries = read_ledger(cfg, repo)["entries"]
    assert [e["id"] for e in entries] == ["issues:12", "issues:15"]

    edited = [dict(ISSUES[0], body="Now it also stutters."), ISSUES[1]]
    capture(cfg, repo, runner=_runner(edited), today="2026-12-21")
    again = read_ledger(cfg, repo)["entries"]
    assert [e["id"] for e in again] == ["issues:12", "issues:15"]
    assert again[0]["captured"] == "2026-12-20"  # first capture date is kept
    raw = json.dumps(sorted(
        (p.read_text() for p in (repo / Config.load(repo).get("feedback.cache_dir")).rglob("*.json"))))
    assert "Now it also stutters." in raw


def test_raw_text_and_authors_never_in_tracked_files(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    capture(cfg, repo, runner=_runner(ISSUES), today="2026-12-20")
    tracked = _tracked_text(repo)
    for secret in ("sasha-reviewer", "kim-tester", "trails behind my pen",
                   "PSD export flattens", "https://github.com/o/r/issues/12"):
        assert secret not in tracked
    assert ledger_path(cfg, repo).exists()
    assert "issues:12" in tracked  # the ledger itself is tracked


def test_no_summary_text_from_raw_in_ledger(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    capture(cfg, repo, runner=_runner(ISSUES), today="2026-12-20")
    for entry in read_ledger(cfg, repo)["entries"]:
        assert set(entry) == {"id", "source", "sourceId", "captured"}
    ledger_text = ledger_path(cfg, repo).read_text()
    for raw in ("Brush lags", "Export loses layers", "8k canvas"):
        assert raw not in ledger_text


def test_ledger_merge_keeps_both_sides(tmp_path, make_repo):
    ours = json.dumps({"schema": 1, "entries": [
        {"id": "issues:12", "source": "issues", "sourceId": "12", "captured": "2026-12-20"}]})
    theirs = json.dumps({"schema": 1, "entries": [
        {"id": "notes:a1", "source": "notes", "sourceId": "a1", "captured": "2026-12-20",
         "summary": "Wants a pressure curve per brush."},
        {"id": "issues:12", "source": "issues", "sourceId": "12", "captured": "2026-12-20"}]})
    merged = json.loads(union_feedback_ledgers(ours, theirs))
    assert [e["id"] for e in merged["entries"]] == ["issues:12", "notes:a1"]

    repo = _repo(tmp_path, make_repo)
    (repo / "vizzer" / "engine").mkdir(parents=True, exist_ok=True)
    assert main(["answers", "install-merge", "--root", str(repo)]) == 0
    attributes = (repo / ".gitattributes").read_text()
    assert "/vizzer/feedback-ledger.json merge=vizzer-feedback" in attributes
    driver = subprocess.run(["git", "-C", str(repo), "config", "merge.vizzer-feedback.driver"],
                            capture_output=True, text=True).stdout
    assert "feedback merge %A %B" in driver


def test_failed_source_shows_reason_not_empty(tmp_path, make_repo, capsys):
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)

    def broken(argv):
        raise RuntimeError("gh: not logged in to github.com")
    statuses = capture(cfg, repo, runner=broken, today="2026-12-20")
    issues = next(s for s in statuses if s["id"] == "issues")
    assert issues["ok"] is False and "not logged in" in issues["reason"]
    assert read_ledger(cfg, repo)["entries"] == []

    # refresh reads sources too, through a real `gh` on PATH, and reports the failure
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    gh = bin_dir / "gh"
    gh.write_text("#!/bin/sh\necho 'gh: HTTP 403 rate limit exceeded' >&2\nexit 1\n")
    gh.chmod(gh.stat().st_mode | stat.S_IEXEC)
    old = os.environ["PATH"]
    os.environ["PATH"] = f"{bin_dir}{os.pathsep}{old}"
    try:
        capsys.readouterr()
        main(["refresh", "--root", str(repo)])
    finally:
        os.environ["PATH"] = old
    out = capsys.readouterr().out
    line = next(l for l in out.splitlines() if "feedback" in l and "issues" in l)
    assert "failed" in line and "rate limit" in line


def _serve(repo):
    from vizzer.cli import _serve_handler
    cfg = Config.load(repo)
    handler = _serve_handler(repo, None, repo, cfg, "test-token")
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, thread, f"127.0.0.1:{server.server_port}"


def _post(host, path, payload, headers):
    connection = http.client.HTTPConnection(host)
    connection.request("POST", path, body=json.dumps(payload),
                       headers={"Content-Type": "application/json", **headers})
    response = connection.getresponse()
    result = (response.status, json.loads(response.read() or b"{}"))
    connection.close()
    return result


def test_manual_add_cli_and_paste_box(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    assert main(["feedback", "add", "--root", str(repo), "--source", "notes",
                 "--text", "Told me at the meetup the eraser is too small.",
                 "--summary", "Eraser too small."]) == 0
    entries = read_ledger(cfg, repo)["entries"]
    assert len(entries) == 1 and entries[0]["source"] == "notes"
    assert entries[0]["summary"] == "Eraser too small."
    assert "meetup" not in ledger_path(cfg, repo).read_text()

    entry = add_manual(cfg, repo, "notes", "Second note, no summary.", today="2026-12-20")
    assert "summary" not in entry

    server, thread, host = _serve(repo)
    try:
        status, data = _post(host, "/api/feedback",
                             {"source": "notes", "text": "Pasted from an email."},
                             {"Origin": f"http://{host}", "X-Vizzer-CSRF": "test-token"})
        assert status == 200 and data["id"].startswith("notes:")
    finally:
        server.shutdown(); server.server_close(); thread.join()
    assert len(read_ledger(cfg, repo)["entries"]) == 3


def test_paste_box_refuses_cross_origin_write(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    server, thread, host = _serve(repo)
    try:
        payload = {"source": "notes", "text": "x"}
        assert _post(host, "/api/feedback", payload, {})[0] == 403
        assert _post(host, "/api/feedback", payload,
                     {"Origin": "http://evil.example", "X-Vizzer-CSRF": "test-token"})[0] == 403
        assert _post(host, "/api/feedback", payload,
                     {"Origin": f"http://{host}", "X-Vizzer-CSRF": "wrong"})[0] == 403
        # only manual sources accept pasted feedback
        assert _post(host, "/api/feedback", {"source": "issues", "text": "x"},
                     {"Origin": f"http://{host}", "X-Vizzer-CSRF": "test-token"})[0] == 400
    finally:
        server.shutdown(); server.server_close(); thread.join()
    assert read_ledger(cfg, repo)["entries"] == []


def test_poll_at_autosync_interval(tmp_path, make_repo):
    """Sources are read on refresh, which autosync runs after each merge."""
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    gh = bin_dir / "gh"
    gh.write_text("#!/bin/sh\ncat <<'JSON'\n" + json.dumps(ISSUES) + "\nJSON\n")
    gh.chmod(gh.stat().st_mode | stat.S_IEXEC)
    old = os.environ["PATH"]
    os.environ["PATH"] = f"{bin_dir}{os.pathsep}{old}"
    try:
        assert main(["refresh", "--root", str(repo)]) == 0
    finally:
        os.environ["PATH"] = old
    assert [e["id"] for e in read_ledger(cfg, repo)["entries"]] == ["issues:12", "issues:15"]


def test_gh_timeout_is_a_reported_failure(tmp_path, make_repo, monkeypatch):
    """Review 2026-12-20: a hung `gh` must not crash capture."""
    import vizzer.feedback as feedback
    repo = _repo(tmp_path, make_repo)

    def hung(*args, **kwargs):
        raise subprocess.TimeoutExpired(cmd="gh", timeout=60)
    monkeypatch.setattr(feedback.subprocess, "run", hung)
    statuses = capture(Config.load(repo), repo, today="2026-12-20")
    issues = next(s for s in statuses if s["id"] == "issues")
    assert issues["ok"] is False and "timed out" in issues["reason"]


def test_refresh_survives_a_corrupt_feedback_ledger(tmp_path, make_repo, capsys):
    """Review 2026-12-20: a broken ledger is reported; the graph still refreshes."""
    repo = _repo(tmp_path, make_repo)
    path = ledger_path(Config.load(repo), repo)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("{not json")
    capsys.readouterr()
    assert main(["refresh", "--root", str(repo)]) == 0
    out = capsys.readouterr().out
    assert "refresh: feedback capture failed:" in out


def test_served_feedback_page_has_paste_box(tmp_path, make_repo):
    """Review PR #58: the served view carries the paste box, not only the endpoint."""
    from vizzer.model import Graph
    from vizzer.render import render_all
    repo = _repo(tmp_path, make_repo)
    assert main(["refresh", "--root", str(repo)]) == 0
    graph = Graph.from_dict(json.loads((repo / "vizzer" / "vizzer-graph.json").read_text()))
    html = render_all(graph, Config.load(repo), repo, only={"feedback"})["feedback.html"]
    # The React feedback view always shows the paste box (web/tests/feedback.test.tsx
    # checks it on screen); here the served page must be that view, built from its data.
    assert 'data-vizzer-view="feedback"' in html and 'id="vizzer-root"' in html
    feedback_page_props(html)
    assert "/api/feedback" in html and "X-Vizzer-CSRF" in html

    server, thread, host = _serve(repo)
    try:
        connection = http.client.HTTPConnection(host)
        connection.request("GET", "/api/feedback")
        response = connection.getresponse()
        data = json.loads(response.read())
        connection.close()
    finally:
        server.shutdown(); server.server_close(); thread.join()
    assert response.status == 200
    assert data["sources"] == ["notes"] and data["csrfToken"] == "test-token"


def test_cache_dir_with_tracked_files_is_refused(tmp_path, make_repo):
    """Review PR #58: a self-ignore cannot untrack files git already tracks."""
    repo = _repo(tmp_path, make_repo)
    cache = repo / "vizzer" / ".feedback-cache" / "issues"
    cache.mkdir(parents=True)
    (cache / "12.json").write_text("{}")
    subprocess.run(["git", "-C", str(repo), "add", "-f", "."], check=True)
    subprocess.run(["git", "-C", str(repo), "commit", "-qm", "track cache"], check=True)
    statuses = capture(Config.load(repo), repo, runner=_runner(ISSUES), today="2026-12-20")
    issues = next(s for s in statuses if s["id"] == "issues")
    assert issues["ok"] is False and "tracked" in issues["reason"]
    assert (cache / "12.json").read_text() == "{}"
    with pytest.raises(ValueError, match="tracked"):
        add_manual(Config.load(repo), repo, "notes", "x", today="2026-12-20")


def test_symlinked_cache_outside_project_is_refused(tmp_path, make_repo):
    """Review PR #58: path checks resolve symlinks."""
    repo = _repo(tmp_path, make_repo)
    outside = tmp_path / "outside"
    outside.mkdir()
    (repo / "private-cache").symlink_to(outside)
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + '\n[feedback]\ncache_dir = "private-cache"\n')
    with pytest.raises(ValueError, match="inside the project"):
        add_manual(Config.load(repo), repo, "notes", "x", today="2026-12-20")
    assert list(outside.iterdir()) == []


def test_concurrent_manual_adds_all_survive(tmp_path, make_repo):
    """Review PR #58: ledger read-modify-write is locked."""
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    errors = []

    def add(n):
        try:
            add_manual(cfg, repo, "notes", f"note {n}", today="2026-12-20")
        except Exception as exc:  # pragma: no cover - reported below
            errors.append(exc)
    threads = [threading.Thread(target=add, args=(n,)) for n in range(16)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []
    assert len(read_ledger(cfg, repo)["entries"]) == 16


def test_identical_manual_notes_are_distinct_items(tmp_path, make_repo):
    """Review PR #58: two people saying the same thing are two reports."""
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    first = add_manual(cfg, repo, "notes", "Same words.", today="2026-12-20")
    second = add_manual(cfg, repo, "notes", "Same words.", summary="Second.",
                        today="2026-12-20")
    assert first["id"] != second["id"]
    assert len(read_ledger(cfg, repo)["entries"]) == 2


def test_issue_limit_reached_is_reported(tmp_path, make_repo):
    """Review PR #58: hitting gh's limit is not a silent success."""
    import vizzer.feedback as feedback
    repo = _repo(tmp_path, make_repo)
    many = [dict(ISSUES[0], number=n) for n in range(1, feedback.ISSUE_LIMIT + 1)]
    statuses = capture(Config.load(repo), repo, runner=_runner(many), today="2026-12-20")
    issues = next(s for s in statuses if s["id"] == "issues")
    assert issues["ok"] is False and "limit" in issues["reason"]
    assert len(read_ledger(Config.load(repo), repo)["entries"]) == feedback.ISSUE_LIMIT


def test_cache_check_treats_path_literally_and_fails_closed(tmp_path, make_repo, monkeypatch):
    """Review round 2: glob characters are literal; a git error inside a repo refuses."""
    import vizzer.feedback as feedback
    repo = _repo(tmp_path, make_repo)
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + '\n[feedback]\ncache_dir = "cache[1]"\n')
    cache = repo / "cache[1]" / "notes"
    cache.mkdir(parents=True)
    (cache / "x.json").write_text("{}")
    subprocess.run(["git", "-C", str(repo), "add", "-f", "--", ":(literal)cache[1]"], check=True)
    subprocess.run(["git", "-C", str(repo), "commit", "-qm", "track"], check=True)
    with pytest.raises(ValueError, match="tracked"):
        add_manual(Config.load(repo), repo, "notes", "x", today="2026-12-20")

    real_run = feedback.subprocess.run

    def broken_ls_files(argv, *a, **k):
        if "ls-files" in argv:
            return subprocess.CompletedProcess(argv, 128, b"", b"fatal: index file corrupt")
        return real_run(argv, *a, **k)
    monkeypatch.setattr(feedback.subprocess, "run", broken_ls_files)
    toml.write_text(toml.read_text().replace('cache_dir = "cache[1]"', 'cache_dir = "fresh-cache"'))
    with pytest.raises(ValueError, match="index file corrupt"):
        add_manual(Config.load(repo), repo, "notes", "x", today="2026-12-20")


def test_symlink_inside_cache_is_refused(tmp_path, make_repo):
    """Review round 2: a child symlink cannot redirect raw writes out of the cache."""
    repo = _repo(tmp_path, make_repo)
    target = repo / "docs"
    before = sorted(p.name for p in target.iterdir())
    cache = repo / "vizzer" / ".feedback-cache"
    cache.mkdir(parents=True)
    (cache / "notes").symlink_to(target)
    with pytest.raises(ValueError, match="inside the feedback cache"):
        add_manual(Config.load(repo), repo, "notes", "x", today="2026-12-20")
    assert sorted(p.name for p in target.iterdir()) == before


def test_manual_id_collision_is_retried(tmp_path, make_repo, monkeypatch):
    """Review round 2: a colliding random id never overwrites an earlier report."""
    import vizzer.feedback as feedback
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    ids = iter(["aaaaaaaaaaaaaaaa", "aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"])
    monkeypatch.setattr(feedback.secrets, "token_hex", lambda n: next(ids))
    first = add_manual(cfg, repo, "notes", "first", today="2026-12-20")
    second = add_manual(cfg, repo, "notes", "second", today="2026-12-20")
    assert first["id"] != second["id"]
    cache = repo / "vizzer" / ".feedback-cache" / "notes"
    assert json.loads((cache / "aaaaaaaaaaaaaaaa.json").read_text())["text"] == "first"


def test_feedback_text_cannot_break_out_of_the_page_data(tmp_path, make_repo, monkeypatch):
    # Draft summaries and item ids come from feedback; embedded as page data they
    # must never close the data script or open an HTML comment.
    from vizzer.render import feedback as feedback_render
    hostile = '</script><script>alert(1)</script><!-- </SCRIPT >'
    repo = _repo(tmp_path, make_repo)
    props = {
        "watcherStatus": hostile, "problem": "", "untriaged": [],
        "rulings": {"Awaiting ruling": [{"item": hostile}], "Parked": [], "Accepted": [], "Declined": []},
        "drafts": [{"item": hostile, "fields": [{"label": "Summary", "value": hostile}]}],
        "messages": {},
    }
    monkeypatch.setattr(feedback_render, "_page_props", lambda cfg, root: props)
    html = feedback_render.render(None, Config.load(repo), repo)["feedback.html"]
    data_block = html.split('<script id="vizzer-props" type="application/json">', 1)[1].split("</script>", 1)[0]
    assert "</script" not in data_block.lower() and "<!--" not in data_block
    assert feedback_page_props(html) == props

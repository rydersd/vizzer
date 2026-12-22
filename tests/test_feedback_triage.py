"""Feedback triage drafts: product-spec/stories/feedback-triage-drafts.md.

vizzer never calls a model. A desktop watcher reads the untriaged queue with
`vizzer feedback queue`, then writes one draft per item with `vizzer feedback
draft`. Drafts are appended to the tracked feedback ledger's `drafts` list and
are shown as proposed, never as fact. The page reports when a drafting agent
was last seen; it never claims one is working.
"""
import json
import subprocess
import urllib.request
from pathlib import Path

import pytest

from conftest import feedback_page_props
from vizzer.cli import main
from vizzer.config import Config
from vizzer.feedback import (
    add_manual, add_draft, read_ledger, triage_queue, union_feedback_ledgers,
)
from vizzer.model import Graph
from vizzer.render import render_all

VISION = """# Demo vision

## Intent

A drawing tool for limited-palette illustration.

## Users and workflows

- Illustrators inking finished pieces.

## Pillars

- `pillar:pen-feel` Strokes feel like a real pen.

## Anti-patterns

- `anti:3d` Illustrator-style 3D.

## Non-goals

- `non:photo` Photo editing.
"""

CONFIG = '''
[vision]
path = "product-spec/vision.md"

[[feedback_source]]
id = "notes"
adapter = "manual"
'''


def _repo(tmp_path, make_repo) -> Path:
    repo = make_repo(tmp_path, "mixed_proj")
    (repo / "product-spec").mkdir(exist_ok=True)
    (repo / "product-spec" / "vision.md").write_text(VISION)
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + CONFIG)
    assert main(["refresh", "--root", str(repo)]) == 0
    return repo


def _graph(repo) -> Graph:
    return Graph.from_dict(json.loads((repo / "vizzer" / "vizzer-graph.json").read_text()))


def _draft_args(repo, item, **over):
    values = {"capability": "capability:drawing", "verdict": "fits",
              "clause": "pillar:pen-feel", "spec": "defect",
              "reason": "Pen lag breaks the pen-feel pillar.",
              "summary": "Brush trails behind the pen on large canvases.",
              "by": "desktop-watcher"}
    values.update(over)
    args = ["feedback", "draft", "--root", str(repo), "--item", item]
    for key, value in values.items():
        args += [f"--{key}", value]
    return args


def test_new_item_untriaged_no_model_call(tmp_path, make_repo, monkeypatch, capsys):
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    calls = []
    real_run, real_popen = subprocess.run, subprocess.Popen

    def record_run(argv, *a, **k):
        calls.append(list(argv))
        return real_run(argv, *a, **k)

    def record_popen(argv, *a, **k):
        calls.append(list(argv))
        return real_popen(argv, *a, **k)

    def no_network(*a, **k):
        raise AssertionError("vizzer must not open network connections during triage")
    monkeypatch.setattr(subprocess, "run", record_run)
    monkeypatch.setattr(subprocess, "Popen", record_popen)
    monkeypatch.setattr(urllib.request, "urlopen", no_network)

    entry = add_manual(cfg, repo, "notes", "The brush lags on an 8k canvas.",
                       today="2026-12-20")
    assert main(["refresh", "--root", str(repo)]) == 0
    capsys.readouterr()
    assert main(["feedback", "queue", "--root", str(repo)]) == 0
    queue = json.loads(capsys.readouterr().out)

    assert [item["id"] for item in queue["untriaged"]] == [entry["id"]]
    # the watcher gets the raw text from the local cache, through stdout only
    assert queue["untriaged"][0]["text"] == "The brush lags on an 8k canvas."
    assert queue["vision"]["clauses"] and "pillar:pen-feel" in queue["vision"]["clauses"]
    assert "capability:drawing" in queue["capabilities"]
    model_words = ("claude", "codex", "openai", "anthropic", "ollama", "llm")
    for argv in calls:
        assert not any(word in " ".join(map(str, argv)).lower() for word in model_words), argv
    assert read_ledger(cfg, repo).get("drafts", []) == []


def test_draft_verdict_marked_proposed_and_cites_clause(tmp_path, make_repo, capsys):
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    item = add_manual(cfg, repo, "notes", "The brush lags.", today="2026-12-20")["id"]

    # a verdict must cite a clause that exists in the vision file
    assert main(_draft_args(repo, item, clause="pillar:missing")) == 1
    assert "pillar:missing" in capsys.readouterr().out
    # and only the four verdicts and two spec checks are accepted
    with pytest.raises(SystemExit):
        main(_draft_args(repo, item, verdict="great"))
    with pytest.raises(SystemExit):
        main(_draft_args(repo, item, spec="maybe"))
    # the capability must exist in the graph, or be "none"
    assert main(_draft_args(repo, item, capability="capability:nope")) == 1
    capsys.readouterr()
    # an unknown item is refused
    assert main(_draft_args(repo, "notes:0000000000")) == 1
    capsys.readouterr()

    assert main(_draft_args(repo, item)) == 0
    drafts = read_ledger(cfg, repo)["drafts"]
    assert len(drafts) == 1
    draft = drafts[0]
    assert draft["item"] == item and draft["verdict"] == "fits"
    assert draft["clause"] == "pillar:pen-feel" and draft["spec"] == "defect"
    assert draft["by"] == "desktop-watcher" and draft["drafted"]

    assert main(_draft_args(repo, item, capability="none", verdict="outside",
                            clause="non:photo", spec="new")) == 0
    assert len(read_ledger(cfg, repo)["drafts"]) == 2  # append-only; latest is shown
    capsys.readouterr()
    assert main(["feedback", "queue", "--root", str(repo)]) == 0
    assert json.loads(capsys.readouterr().out)["untriaged"] == []

    html = render_all(_graph(repo), cfg, repo,
                      only={"feedback"})["feedback.html"]
    assert "Proposed" in html and "non:photo" in html and "outside" in html
    # the raw text never reaches the regenerable view; the drafted summary does
    assert "The brush lags." not in html
    assert "Brush trails behind the pen" in html


def test_draft_summary_is_neutral_not_copied_from_raw(tmp_path, make_repo, capsys):
    """Summaries are written by the drafter, never copied from raw text."""
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    text = "My name is Sam Doe and the export at sam@example.com flattened layers."
    item = add_manual(cfg, repo, "notes", text, today="2026-12-20")["id"]
    assert main(_draft_args(repo, item, summary=text)) == 1
    assert "copied" in capsys.readouterr().out
    assert read_ledger(cfg, repo).get("drafts", []) == []


def test_drafts_merge_by_union(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    item = add_manual(cfg, repo, "notes", "Lag.", today="2026-12-20")["id"]
    base = read_ledger(cfg, repo)
    ours = dict(base, drafts=[add_draft(cfg, repo, item, capability="none",
                                        verdict="extends", clause="pillar:pen-feel",
                                        spec="new", reason="r1", summary="s1",
                                        by="a", today="2026-12-20", write=False)])
    theirs = dict(base, drafts=[add_draft(cfg, repo, item, capability="none",
                                          verdict="conflicts", clause="anti:3d",
                                          spec="new", reason="r2", summary="s2",
                                          by="b", today="2026-12-20", write=False)])
    merged = json.loads(union_feedback_ledgers(json.dumps(ours), json.dumps(theirs)))
    assert {d["verdict"] for d in merged["drafts"]} == {"extends", "conflicts"}
    assert len(merged["entries"]) == 1


def test_page_never_claims_agent_working(tmp_path, make_repo, capsys):
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    add_manual(cfg, repo, "notes", "Lag.", today="2026-12-20")
    graph = _graph(repo)

    props = feedback_page_props(render_all(graph, cfg, repo, only={"feedback"})["feedback.html"])
    lowered = json.dumps(props).lower()
    assert "no drafting agent has been seen" in lowered
    assert len(props["untriaged"]) == 1  # the page shows "1 untriaged" (web/tests/feedback.test.tsx)
    for claim in ("working", "triaging now", "in progress", "drafting now", "running"):
        assert claim not in lowered, claim

    # the watcher reports itself when it reads the queue; the page then names
    # the time it was last seen, still without claiming it is working now
    assert main(["feedback", "queue", "--root", str(repo), "--by", "desktop-watcher"]) == 0
    capsys.readouterr()
    props = feedback_page_props(render_all(graph, cfg, repo, only={"feedback"})["feedback.html"])
    lowered = json.dumps(props).lower()
    assert "drafting agent desktop-watcher last seen" in lowered
    for claim in ("working", "triaging now", "in progress", "drafting now", "running"):
        assert claim not in lowered, claim
    # the sighting is local state, never written to a tracked file
    assert "desktop-watcher" not in (repo / "vizzer" / "feedback-ledger.json").read_text()


def test_concurrent_drafts_and_adds_all_survive(tmp_path, make_repo):
    """Every ledger write path holds the ledger lock."""
    import threading
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    item = add_manual(cfg, repo, "notes", "Lag.", today="2026-12-20")["id"]
    errors = []

    def draft(n):
        try:
            add_draft(cfg, repo, item, capability="none", verdict="fits",
                      clause="pillar:pen-feel", spec="new", reason=f"r{n}",
                      summary=f"s{n}", by="watcher", today="2026-12-20")
        except Exception as exc:  # pragma: no cover - reported below
            errors.append(exc)

    def add(n):
        try:
            add_manual(cfg, repo, "notes", f"note {n}", today="2026-12-20")
        except Exception as exc:  # pragma: no cover - reported below
            errors.append(exc)
    threads = [threading.Thread(target=fn, args=(n,)) for n in range(10) for fn in (draft, add)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []
    ledger = read_ledger(cfg, repo)
    assert len(ledger["drafts"]) == 10 and len(ledger["entries"]) == 11


def test_ledger_source_ids_cannot_reach_outside_the_cache(tmp_path, make_repo):
    """Review PR #59: the tracked ledger is input; its ids cannot steer cache reads."""
    from vizzer.feedback import ledger_path
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    (repo / "secrets.json").write_text(json.dumps({"text": "TOP SECRET"}))
    ledger_path(cfg, repo).write_text(json.dumps({"schema": 1, "entries": [
        {"id": "../..:secrets", "source": "../..", "sourceId": "secrets",
         "captured": "2026-12-20"}]}))
    with pytest.raises(ValueError):
        triage_queue(cfg, repo)


def test_copied_summary_check_ignores_punctuation(tmp_path, make_repo, capsys):
    """Review PR #59: punctuation changes do not disguise copied raw text."""
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    item = add_manual(cfg, repo, "notes", "My name is Sam Doe and export failed.",
                      today="2026-12-20")["id"]
    assert main(_draft_args(repo, item, summary="My name is Sam Doe, and export failed!")) == 1
    assert "copied" in capsys.readouterr().out


def test_named_capability_needs_a_graph(tmp_path, make_repo, capsys):
    """Review PR #59: without a graph a named capability cannot be checked, so it is refused."""
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    item = add_manual(cfg, repo, "notes", "Lag.", today="2026-12-20")["id"]
    (repo / "vizzer" / "vizzer-graph.json").unlink()
    assert main(_draft_args(repo, item, capability="capability:not-real")) == 1
    assert "graph" in capsys.readouterr().out
    assert main(_draft_args(repo, item, capability="none")) == 0


def test_latest_draft_is_by_time_not_merge_order(tmp_path, make_repo):
    """Review PR #59: after a union merge the newest draft is shown, whatever its side."""
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    item = add_manual(cfg, repo, "notes", "Lag.", today="2026-12-20")["id"]
    base = read_ledger(cfg, repo)
    newer = add_draft(cfg, repo, item, capability="none", verdict="fits",
                      clause="pillar:pen-feel", spec="new", reason="newer",
                      summary="Newer summary.", by="a", today="2026-12-20", write=False)
    older = add_draft(cfg, repo, item, capability="none", verdict="outside",
                      clause="non:photo", spec="new", reason="older",
                      summary="Older summary.", by="b", today="2026-12-19", write=False)
    merged = union_feedback_ledgers(json.dumps(dict(base, drafts=[newer])),
                                    json.dumps(dict(base, drafts=[older])))
    from vizzer.feedback import ledger_path
    ledger_path(cfg, repo).write_text(merged)
    html = render_all(_graph(repo), cfg, repo, only={"feedback"})["feedback.html"]
    assert "Newer summary." in html and "Older summary." not in html


def test_feedback_routes_refuse_a_stale_engine(tmp_path, make_repo, monkeypatch):
    """Review PR #59: the token GET and the write POST both check the running engine."""
    import http.client
    import http.server
    import threading
    import vizzer.cli as cli
    repo = _repo(tmp_path, make_repo)
    monkeypatch.setattr(cli, "_serve_version_error", lambda root: "engine out of date")
    handler = cli._serve_handler(repo, None, repo, Config.load(repo), "test-token")
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    host = f"127.0.0.1:{server.server_port}"
    try:
        for method, body in (("GET", None), ("POST", {"source": "notes", "text": "x"})):
            connection = http.client.HTTPConnection(host)
            connection.request(method, "/api/feedback",
                               body=None if body is None else json.dumps(body),
                               headers={"Content-Type": "application/json",
                                        "Origin": f"http://{host}",
                                        "X-Vizzer-CSRF": "test-token"})
            response = connection.getresponse()
            response.read()
            connection.close()
            assert response.status == 409, method
    finally:
        server.shutdown(); server.server_close(); thread.join()
    assert read_ledger(Config.load(repo), repo)["entries"] == []

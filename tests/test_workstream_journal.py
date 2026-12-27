"""A long workstream discussion continues in a new segment linked to sealed ones.

Story: product-spec/stories/workstream-journal.md
"""
import copy
import hashlib
import json
import os
from pathlib import Path

import pytest

from vizzer import workstreams
from vizzer.cli import main
from vizzer.config import DEFAULTS, Config
from vizzer.model import Graph, Item
from vizzer.render.constellation import _test_review_packets
from vizzer.workstreams import (
    WorkstreamConflict, WorkstreamError, append_discussion, apply_workstreams,
    load_workstream_overlay, read_discussion_journal, read_workstreams, rollover_workstreams,
)

LABELS = ("Proposal ID", "Story", "Test Risk", "Goal", "Selectors", "Bounds", "Evidence", "Defect",
          "Challenge", "Opportunity", "Source boundary", "Falsifiers", "Environment", "Executor")


def packet_fingerprint(fields):
    return hashlib.sha256(json.dumps(fields, ensure_ascii=False, sort_keys=True,
                                     separators=(",", ":")).encode("utf-8")).hexdigest()


def packet(state="ready"):
    fields = {label: "bounded fixture" for label in LABELS}
    fields |= {"Proposal ID": "proposal-1", "Story": "story:a", "Test Risk": "B"}
    lines = "\n".join(f"{label}: {value}" for label, value in fields.items())
    return (f"TEST REVIEW PACKET\n{lines}\nPacket fingerprint: {packet_fingerprint(fields)}\n"
            f"State: {state}\nOutcome: pending\nPhase: source\nElapsed: 0s"), packet_fingerprint(fields)


def lane(**changes):
    return dict(id="lane", title="Lane", objective="Bounded work", status="active", lead="author",
                reviewer="reviewer", storyIds=["story:a"], dependsOn=[], allowedPaths=[], sharedPaths=[],
                checkpoint="Check", completed=0, total=1) | changes


class Journal:
    def __init__(self, root):
        self.root = root
        data = json.loads(json.dumps(DEFAULTS))
        data["workstreams"]["enabled"] = True
        self.cfg = Config(data=data)
        self.graph = Graph(items=[Item(id="story:a", title="A")])
        self.path = root / "vizzer/workstreams.json"
        apply_workstreams(self.cfg, root, self.graph, {"workstreams": [lane()], "discussions": []},
                          expected_revision=0, actor="author", rationale="Fixture")

    def current(self):
        return read_workstreams(self.cfg, self.root, self.graph)[0]

    def ids(self):
        return [entry["id"] for entry in read_discussion_journal(self.cfg, self.root, self.graph)]

    def post(self, name, body="response", author="author", reply=None):
        return append_discussion(self.cfg, self.root, self.graph,
                                 expected_revision=self.current()["revision"], workstream_id="lane",
                                 discussion_id=name, author=author, kind="response",
                                 scope="implementation", body=body, reply_to=reply)

    def seal(self, revision=None):
        return rollover_workstreams(
            self.cfg, self.root, self.graph, actor="author", rationale="Continue in a new segment",
            expected_revision=self.current()["revision"] if revision is None else revision)

    def sealed(self):
        return self.root / json.loads(self.path.read_bytes())["previous"]["path"]


@pytest.fixture
def journal(tmp_path):
    made = Journal(tmp_path)
    made.post("first")
    made.post("second", reply="first")
    return made


def test_sealing_keeps_the_exact_file_and_a_reply_can_cross_segments(journal):
    before, lanes = journal.path.read_bytes(), journal.current()["state"]["workstreams"]
    rolled = journal.seal()
    sealed = journal.sealed()
    assert sealed.read_bytes() == before
    digest = hashlib.sha256(before).hexdigest()
    assert sealed.name == f"revision-{rolled['revision'] - 1}-{digest}.json"
    assert rolled["schema"] == 2 and rolled["previous"]["sha256"] == digest
    assert rolled["state"] == {"workstreams": lanes, "discussions": []}
    after = journal.post("third", reply="second")
    assert after["schema"] == 2 and after["previous"] == rolled["previous"]
    assert journal.ids() == ["first", "second", "third"]
    assert sealed.read_bytes() == before


def test_every_segment_reaches_the_graph_the_api_and_the_view_in_order(journal):
    journal.seal()
    journal.post("third")
    first = journal.sealed()
    frozen = first.read_bytes()
    journal.seal()
    journal.post("fourth", reply="first")
    assert load_workstream_overlay(journal.graph, journal.cfg, journal.root) == []
    assert [entry["id"] for entry in journal.graph.workstreams["discussions"]] \
        == ["first", "second", "third", "fourth"]
    assert first.read_bytes() == frozen


def test_a_full_segment_holds_1500_discussions_and_the_file_keeps_20_history_entries(journal):
    state = copy.deepcopy(journal.current()["state"])
    state["discussions"] += [dict(state["discussions"][0], id=f"entry-{index}") for index in range(1498)]
    apply_workstreams(journal.cfg, journal.root, journal.graph, state, actor="author",
                      expected_revision=journal.current()["revision"], rationale="Full")
    with pytest.raises(WorkstreamError):
        journal.post("one-too-many")
    journal.seal()
    assert len(journal.ids()) == 1500
    for index in range(22):
        journal.post(f"later-{index}")
    assert len(json.loads(journal.path.read_bytes())["history"]) == 20


def test_a_stale_or_empty_rollover_writes_nothing(journal):
    before = journal.path.read_bytes()
    with pytest.raises(WorkstreamConflict):
        journal.seal(revision=0)
    assert journal.path.read_bytes() == before
    assert not (journal.root / "vizzer/workstream-journal").exists()
    journal.seal()
    before = journal.path.read_bytes()
    with pytest.raises(WorkstreamError, match="empty"):
        journal.seal()
    assert journal.path.read_bytes() == before


def test_an_altered_or_missing_sealed_file_stops_the_read_even_after_a_good_one(journal):
    journal.seal()
    sealed = journal.sealed()
    frozen = sealed.read_bytes()
    assert journal.ids() == ["first", "second"]
    sealed.write_bytes(frozen.replace(b"response", b"responsE", 1))
    with pytest.raises(WorkstreamError, match="hash"):
        journal.current()
    sealed.write_bytes(frozen)
    assert journal.ids() == ["first", "second"]
    sealed.unlink()
    with pytest.raises(WorkstreamError):
        journal.current()


def test_a_sealed_file_is_read_once_until_it_changes(journal, monkeypatch):
    journal.seal()
    sealed = journal.sealed()
    journal.ids()
    opened, real = [], Path.open
    monkeypatch.setattr(Path, "open", lambda self, *a, **k: (opened.append(self.name), real(self, *a, **k))[1])
    journal.ids()
    assert sealed.name not in opened
    stamp = sealed.stat().st_mtime_ns + 1_000_000_000
    os.utime(sealed, ns=(stamp, stamp))
    journal.ids()
    assert sealed.name in opened


@pytest.mark.parametrize("path", ["../escape.json", "/tmp/escape.json", "vizzer/workstreams.json",
                                  "vizzer/link.json", "vizzer/linked/{name}"])
def test_an_unsafe_or_looping_link_is_refused(journal, path):
    journal.seal()
    sealed = journal.sealed()
    (journal.root / "vizzer/link.json").symlink_to(sealed)
    (journal.root / "vizzer/linked").symlink_to(sealed.parent, target_is_directory=True)
    head = json.loads(journal.path.read_bytes())
    head["previous"]["path"] = path.format(name=sealed.name)
    journal.path.write_text(json.dumps(head))
    with pytest.raises(WorkstreamError):
        journal.current()


def test_a_reused_id_a_dangling_reply_and_a_dropped_discussion_change_nothing(journal):
    journal.seal()
    journal.post("third", reply="first")
    before = journal.path.read_bytes()
    for name, reply in (("first", None), ("fourth", "missing")):
        with pytest.raises(WorkstreamError):
            journal.post(name, reply=reply)
    state = copy.deepcopy(journal.current()["state"])
    state["discussions"] = []
    with pytest.raises(WorkstreamError, match="preserve"):
        apply_workstreams(journal.cfg, journal.root, journal.graph, state, actor="author",
                          expected_revision=journal.current()["revision"], rationale="Drop")
    assert journal.path.read_bytes() == before


@pytest.mark.parametrize("limit", ["MAX_JOURNAL_BYTES", "MAX_JOURNAL_SEGMENTS"])
def test_a_journal_over_its_limits_is_refused_before_writing(journal, monkeypatch, limit):
    journal.seal()
    before, sealed = journal.path.read_bytes(), journal.sealed().read_bytes()
    journal_size = len(before) + len(sealed)
    if limit == "MAX_JOURNAL_BYTES":
        monkeypatch.setattr(workstreams, limit, journal_size + 100)
        with pytest.raises(WorkstreamError, match="byte"):
            journal.post("large", "x" * 1000)
    else:
        journal.post("third")
        before = journal.path.read_bytes()
        monkeypatch.setattr(workstreams, limit, 2)
        assert len(journal.ids()) == 3
        with pytest.raises(WorkstreamError, match="segment"):
            journal.seal()
        assert len(list(journal.sealed().parent.iterdir())) == 1
    assert journal.path.read_bytes() == before


def test_a_reviewed_packet_keeps_its_author_across_segments(journal):
    body, fingerprint = packet()
    journal.post("proposal", body)
    journal.post("verdict", "TEST REVIEW VERDICT\nProposal ID: proposal-1\nStory: story:a\n"
                 f"Packet fingerprint: {fingerprint}\nReviewer session: independent-1\nVerdict: PASS",
                 author="reviewer", reply="proposal")
    journal.seal()
    before = journal.path.read_bytes()
    with pytest.raises(WorkstreamError, match="author"):
        journal.post("stolen", packet("running")[0], author="reviewer")
    assert journal.path.read_bytes() == before
    journal.post("progress", packet("running")[0], author=" AUTHOR ")
    load_workstream_overlay(journal.graph, journal.cfg, journal.root)
    rows = _test_review_packets(journal.graph.workstreams, {"story:a": 0})
    assert any(row["state"] == "running" and row["verdict"] == "PASS" for row in rows)


def test_a_retired_story_id_in_a_sealed_segment_still_resolves(journal):
    journal.seal()
    journal.post("third")
    before = journal.sealed().read_bytes()
    (journal.root / "aliases.json").write_text(json.dumps(
        {"schema": 1, "aliases": {"story:a": "story:renamed"}}))
    journal.cfg.data["render"]["story_aliases"] = "aliases.json"
    journal.graph = Graph(items=[Item(id="story:renamed", title="A")])
    assert journal.current()["state"]["workstreams"][0]["storyIds"] == ["story:renamed"]
    assert journal.ids() == ["first", "second", "third"]
    assert journal.sealed().read_bytes() == before


def test_a_file_that_was_never_sealed_keeps_100_history_entries(journal):
    for index in range(30):
        journal.post(f"later-{index}")
    assert json.loads(journal.path.read_bytes())["schema"] == 1
    assert len(json.loads(journal.path.read_bytes())["history"]) == 33


def test_a_packet_keeps_its_author_in_another_workstream_too(journal):
    state = copy.deepcopy(journal.current()["state"])
    state["workstreams"].append(lane(id="other"))
    apply_workstreams(journal.cfg, journal.root, journal.graph, state, actor="author",
                      expected_revision=journal.current()["revision"], rationale="Second lane")
    journal.post("proposal", packet()[0])
    with pytest.raises(WorkstreamError, match="author"):
        append_discussion(journal.cfg, journal.root, journal.graph, workstream_id="other",
                          expected_revision=journal.current()["revision"], discussion_id="stolen",
                          author="reviewer", kind="response", scope="implementation",
                          body=packet("running")[0])


def test_two_retired_stories_that_became_one_do_not_hide_the_workstreams(journal):
    journal.graph = Graph(items=[Item(id="story:a", title="A"), Item(id="story:b", title="B")])
    state = copy.deepcopy(journal.current()["state"])
    state["workstreams"][0]["storyIds"] = ["story:a", "story:b"]
    apply_workstreams(journal.cfg, journal.root, journal.graph, state, actor="author",
                      expected_revision=journal.current()["revision"], rationale="Two stories")
    journal.seal()
    (journal.root / "aliases.json").write_text(json.dumps(
        {"schema": 1, "aliases": {"story:a": "story:merged", "story:b": "story:merged"}}))
    journal.cfg.data["render"]["story_aliases"] = "aliases.json"
    journal.graph = Graph(items=[Item(id="story:merged", title="Merged")])
    assert load_workstream_overlay(journal.graph, journal.cfg, journal.root) == []
    assert journal.graph.workstreams["workstreams"][0]["storyIds"] == ["story:merged"]
    apply_workstreams(journal.cfg, journal.root, journal.graph, journal.current()["state"], actor="author",
                      expected_revision=journal.current()["revision"], rationale="Unchanged")
    written = json.loads(journal.path.read_bytes())
    assert written["state"]["workstreams"][0]["storyIds"] == ["story:merged"]
    assert b'"story:a",' in journal.sealed().read_bytes()


def project(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    config = repo / "vizzer/vizzer.toml"
    config.write_text(config.read_text() + "\n[workstreams]\nenabled = true\n")
    assert main(["refresh", "--root", str(repo)]) == 0
    story = json.loads((repo / "vizzer/vizzer-graph.json").read_text())["items"][0]["id"]
    request = repo / "state.json"
    request.write_text(json.dumps({"workstreams": [lane(storyIds=[story])], "discussions": []}))
    assert main(["workstreams", "apply", "--root", str(repo), "--file", str(request), "--actor", "author",
                 "--expected-revision", "0", "--rationale", "Fixture"]) == 0
    assert say(repo, "first", 1) == 0
    return repo


def say(repo, name, revision):
    return main(["workstreams", "discuss", "--root", str(repo), "--id", name, "--workstream", "lane",
                 "--author", "author", "--kind", "response", "--scope", "implementation",
                 "--body", "words", "--expected-revision", str(revision)])


def rollover(repo, revision):
    return main(["workstreams", "rollover", "--root", str(repo), "--actor", "author",
                 "--expected-revision", str(revision), "--rationale", "Continue"])


def test_the_command_seals_and_show_lists_the_whole_journal(tmp_path, make_repo, capsys):
    repo = project(tmp_path, make_repo)
    assert rollover(repo, 0) == 3  # stale
    assert rollover(repo, 2) == 0
    assert say(repo, "second", 3) == 0
    capsys.readouterr()
    assert main(["workstreams", "show", "--root", str(repo)]) == 0
    shown = json.loads(capsys.readouterr().out)
    assert [entry["id"] for entry in shown["definitions"]["state"]["discussions"]] == ["second"]
    assert [entry["id"] for entry in shown["discussionJournal"]] == ["first", "second"]
    graph = json.loads((repo / "vizzer/vizzer-graph.json").read_text())
    assert [entry["id"] for entry in graph["workstreams"]["discussions"]] == ["first", "second"]


@pytest.mark.parametrize("sealed_before", [False, True])
def test_a_failed_refresh_restores_the_file_byte_for_byte(tmp_path, make_repo, monkeypatch, sealed_before):
    repo = project(tmp_path, make_repo)
    revision = 2
    if sealed_before:
        assert rollover(repo, 2) == 0 and say(repo, "second", 3) == 0
        revision = 4
    path = repo / "vizzer/workstreams.json"
    # Someone else's formatting must survive a rollback too.
    path.write_text(json.dumps(json.loads(path.read_text()), separators=(",", ":")) + "  \n")
    before = path.read_bytes()
    from vizzer import cli
    monkeypatch.setattr(cli, "_refresh", lambda *args, **kwargs: 1)
    assert rollover(repo, revision) == 2
    assert path.read_bytes() == before
    assert say(repo, "later", revision) == 2
    assert path.read_bytes() == before
    monkeypatch.undo()
    assert rollover(repo, revision) == 0  # the sealed copy left behind is reused, not rewritten

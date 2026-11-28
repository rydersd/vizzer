"""Placement questions (``question:sg-place-*``) answered through the served Vizzer answer route."""
import http.client
import json
import shutil
import threading
from pathlib import Path
from urllib.parse import quote

import pytest

from vizzer import story_graph_store as store
from vizzer.cli import _make_serve_server, _read_graph, main
from vizzer.config import Config
from vizzer.question_answers import read_answers

STORE = "Lantern Road - viz"
TOKEN = "test-token"
WIKI = Path(__file__).parent / "fixtures" / "story_project" / "wiki"
PAGE = "wiki/story/opening-scene.md"
SEED = (
    '\n[story_graph.seed]\n'
    'movements = "wiki/story/outline.md#Causal chronology — what happens in the world"\n'
    'scenes = ["wiki/story/opening-scene.md", "wiki/story/sections/*/README.md"]\n'
    'beats = ["wiki/story/opening-scene.md#Beats", "wiki/story/sections/crossing/README.md#Beats"]\n'
    'shots = ["wiki/story/prompts/*"]\n'
)


class Site:
    def __init__(self, repo, server, thread):
        self.repo, self.server, self.thread = repo, server, thread
        host, port = server.server_address[:2]
        self.host, self.port = host, port
        self.cfg = Config.load(repo)
        self.guarded = {"Origin": f"http://{host}:{port}", "X-Vizzer-CSRF": TOKEN}

    def call(self, method, path, body=None, guarded=True):
        conn = http.client.HTTPConnection(self.host, self.port, timeout=10)
        try:
            payload = None if body is None else json.dumps(body)
            headers = dict(self.guarded) if guarded else {}
            if payload is not None:
                headers["Content-Type"] = "application/json"
            conn.request(method, path, body=payload, headers=headers)
            response = conn.getresponse()
            return response.status, json.loads(response.read() or b"null")
        finally:
            conn.close()

    def questions(self):
        status, body = self.call("GET", "/api/questions")
        assert status == 200
        return body

    def question(self, title):
        for q in self.questions()["questions"]:
            if q["id"].startswith("question:sg-place-") and title in q["prompt"]:
                return q
        raise AssertionError(f"no open placement question for {title!r}")

    def answer(self, question, option_id=None, kind="option", text=None, revision=None):
        body = {"expectedRevision": self.questions()["revision"] if revision is None else revision,
                "expectedFingerprint": question["fingerprint"], "answer": {"kind": kind}}
        if option_id is not None:
            body["answer"]["optionId"] = option_id
        if text is not None:
            body["answer"]["text"] = text
        return self.call("POST", f"/api/questions/{quote(question['id'], safe='')}/answer", body)

    def graph(self):
        return store.load(self.repo, self.cfg)


@pytest.fixture
def site(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    toml = repo / "vizzer/vizzer.toml"
    toml.write_text(
        toml.read_text().replace('globs = ["docs/**/*.md"]', 'globs = ["docs/**/*.md", "wiki/**/*.md"]')
        + f'\n[activity]\npath = "vizzer/active-work.json"\n\n[story_graph]\nstore = "{STORE}"\n' + SEED,
        encoding="utf-8")
    shutil.copytree(WIKI, repo / "wiki")
    assert main(["refresh", "--root", str(repo)]) == 0       # the work graph now holds the wiki page items
    assert main(["story", "seed", "--root", str(repo)]) == 0  # the seed asks, and refreshes so they are served
    server = _make_serve_server(repo, _read_graph(repo), repo / "vizzer/views", 0, csrf_token=TOKEN)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    made = Site(repo, server, thread)
    yield made
    server.shutdown()
    server.server_close()
    thread.join(timeout=2)


def _write_question(repo, **over):
    feed = repo / "vizzer/active-work.json"
    data = json.loads(feed.read_text(encoding="utf-8"))
    base = dict(data["questions"][0])
    base.update(over)
    data["questions"].append(base)
    feed.write_text(json.dumps(data, indent=2), encoding="utf-8")
    assert main(["refresh", "--root", str(repo)]) == 0


def _node(graph, title):
    found = [n for n in graph.nodes.values() if n.title == title]
    assert len(found) == 1, title
    return found[0]


def test_answer_uses_vizzer_answer_schema(site):
    open_before = site.questions()
    asked = [q for q in open_before["questions"] if q["id"].startswith("question:sg-place-")]
    assert len(asked) == 3 and all(q["storyId"] == "doc:wiki/story/opening-scene" for q in asked)
    q = site.question("04 bell far out on the water")
    assert [o["id"] for o in q["options"]][-1] == "unplaced"
    # the same validation as every question: unknown option, stale fingerprint and stale revision are refused
    assert site.answer(q, "beat:n9999")[0] == 400
    assert site.answer(dict(q, fingerprint="0" * 64), q["recommendation"]["optionId"])[0] == 409
    assert site.answer(q, q["recommendation"]["optionId"], revision=5)[0] == 409
    status, reply = site.answer(q, q["recommendation"]["optionId"])
    assert status == 200 and reply["revision"] == 1
    assert reply["decision"]["kind"] == "option" and reply["decision"]["optionId"] == q["recommendation"]["optionId"]
    ledger, _ = read_answers(site.cfg, site.repo)        # strict validation of the stored ledger
    entry = ledger["answers"][0]
    assert entry["questionId"] == q["id"] and entry["answeredBy"] == "owner" and entry["fingerprint"] == q["fingerprint"]
    # answered once: a second answer is a conflict, and the open list shrinks
    assert site.answer(q, "unplaced")[0] == 409
    assert q["id"] not in [x["id"] for x in site.questions()["questions"]]
    # the standard evolution note went to the wiki page the beats came from
    page = (site.repo / PAGE).read_text(encoding="utf-8")
    assert "## Evolution event — owner decision" in page and q["id"] in page


def test_answer_moves_node_under_chosen_beat_in_one_undo(site):
    before = site.graph()
    q = site.question("04 bell far out on the water")
    node = _node(before, "04 bell far out on the water")
    beat = _node(before, "Hear the bell")
    assert node.parent != beat.id
    count = len([n for n in before.nodes.values() if n.parent == beat.id])
    status, reply = site.answer(q, "beat:" + beat.id)
    assert status == 200
    assert reply["placement"]["status"] == "placed" and reply["placement"]["parent"] == beat.id
    assert reply["placement"]["summary"] == "Placed under Hear the bell"
    after = site.graph()
    assert after.revision == before.revision + 1                 # one story-graph operation
    moved = after.nodes[node.id]
    assert moved.parent == beat.id and moved.order == count      # last under that beat
    page = (site.repo / PAGE).read_text(encoding="utf-8")
    assert "## Decision application — " + q["id"] in page and "Placed under Hear the bell" in page
    # one undo puts it back
    status, undone = site.call("POST", "/api/story-graph/undo", {"expected_revision": after.revision})
    assert status == 200
    restored = site.graph()
    assert restored.nodes[node.id].parent == node.parent and restored.nodes[node.id].order == node.order
    assert restored.revision == after.revision + 1


def test_leave_unplaced_closes_question_and_keeps_tray(site):
    before = site.graph()
    q = site.question("03 toll gate")
    status, reply = site.answer(q, "unplaced")
    assert status == 200 and reply["placement"]["status"] == "left-unplaced"
    after = site.graph()
    assert after.revision == before.revision and sorted(after.unplaced) == sorted(before.unplaced)
    node = _node(after, "03 toll gate")
    assert node.parent == _node(before, "03 toll gate").parent
    state = site.questions()
    assert q["id"] not in [x["id"] for x in state["questions"]]
    assert q["id"] in [d["question"]["id"] for d in state["decisions"]]
    assert "## Decision application" not in (site.repo / PAGE).read_text(encoding="utf-8")


def test_failed_move_keeps_the_answer(site):
    q = site.question("05 brass key from the lamp base")
    beat = _node(site.graph(), "Pocket the key")
    store.apply(site.repo, site.cfg, [{"op": "delete_node", "id": beat.id}], actor="owner")
    revision = site.graph().revision
    status, reply = site.answer(q, "beat:" + beat.id)
    assert status == 200 and reply["revision"] == 1
    assert reply["placement"]["status"] == "failed" and "no longer exists" in reply["placement"]["error"]
    assert site.graph().revision == revision
    ledger, _ = read_answers(site.cfg, site.repo)
    assert [a["questionId"] for a in ledger["answers"]] == [q["id"]]


def test_seed_refresh_shows_questions_without_manual_refresh(site):
    asked = [q for q in site.questions()["questions"] if q["id"].startswith("question:sg-place-")]
    assert len(asked) == 3


def test_placement_trusts_the_graph_not_the_feed(site):
    graph = site.graph()
    placed = _node(graph, "01 trim the lamp")
    beat = _node(graph, "Hear the bell")
    mine = site.question("04 bell far out on the water")
    forged = dict(mine, id="question:sg-place-forged", prompt="Which beat does 01 trim the lamp belong to?",
                  evidence=["story-graph:" + placed.id, "a.md:1"])
    forged.pop("fingerprint")
    _write_question(site.repo, **forged)
    revision = site.graph().revision
    status, reply = site.answer(site.question("01 trim the lamp"), "beat:" + beat.id)
    assert status == 200
    assert reply["placement"]["status"] == "not-applied" and "unplaced" in reply["placement"]["message"]
    after = site.graph()
    assert after.revision == revision and after.nodes[placed.id].parent == placed.parent
    ledger, _ = read_answers(site.cfg, site.repo)
    assert [a["questionId"] for a in ledger["answers"]] == ["question:sg-place-forged"]


def test_interrupted_placement_is_healed_once(site, monkeypatch):
    from vizzer import story_graph_suggest as suggest
    q = site.question("04 bell far out on the water")
    node = _node(site.graph(), "04 bell far out on the water")
    beat = _node(site.graph(), "Hear the bell")

    def boom(*a, **k):
        raise OSError("disk full")
    with monkeypatch.context() as m:
        m.setattr(store, "apply", boom)
        status, reply = site.answer(q, "beat:" + beat.id)
    assert status == 200 and reply["placement"]["status"] == "failed"
    assert site.graph().nodes[node.id].parent != beat.id
    revision = site.graph().revision
    first = suggest.reconcile(site.repo, site.cfg, _read_graph(site.repo))
    second = suggest.reconcile(site.repo, site.cfg, _read_graph(site.repo))
    assert first[q["id"]]["status"] == "placed" and q["id"] not in second   # the second pass finds it noted
    after = site.graph()
    assert after.nodes[node.id].parent == beat.id and after.revision == revision + 1
    assert (site.repo / PAGE).read_text(encoding="utf-8").count("## Decision application — " + q["id"]) == 1


def test_batch_answer_reports_the_graph_change(site):
    q = site.question("04 bell far out on the water")
    status, reply = site.call("POST", "/api/questions/answers", {
        "expectedRevision": site.questions()["revision"],
        "answers": [{"questionId": q["id"], "expectedFingerprint": q["fingerprint"],
                     "answer": {"kind": "option", "optionId": q["recommendation"]["optionId"]}}]})
    assert status == 200 and reply["placements"][0]["status"] == "placed"
    assert reply["reloadRequired"] is True and reply["graphRevision"] == site.graph().revision
    r2 = site.question("03 toll gate")
    status, reply = site.call("POST", "/api/questions/answers", {
        "expectedRevision": site.questions()["revision"],
        "answers": [{"questionId": r2["id"], "expectedFingerprint": r2["fingerprint"],
                     "answer": {"kind": "option", "optionId": "unplaced"}}]})
    assert status == 200 and reply["reloadRequired"] is False

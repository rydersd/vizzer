"""A recorded owner answer can be corrected without rewriting history, and an
answer whose question is no longer current stays reachable.

A correction is a new ledger entry carrying ``supersedes: <revision>``; the
highest revision for a question fingerprint is operative and every earlier
entry stays verbatim.
"""
import json
import re
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest

import vizzer.cli as cli
from test_question_http import (
    _prepare_repo, _question, _request, _start, _stop, _write_feed,
)
from vizzer.cli import _read_graph, main
from vizzer.config import Config
from vizzer.decision_journal import _correction_is_recorded
from vizzer.question_answers import QuestionAnswerError, prepare_answers, read_answers

STORY = "spec/drawing/epics/tools/stories/canvas-core.md"
LEDGER = "vizzer/question-answers.json"
QUESTIONS_JS = (Path(__file__).resolve().parents[1]
                / "src/vizzer/render/constellation/questions.js")


def _post(connection, headers, verb, fingerprint, revision, option, **extra):
    return _request(connection, "POST", f"/api/questions/question%3Aroute/{verb}", {
        "expectedRevision": revision, "expectedFingerprint": fingerprint,
        "answer": {"kind": "option", "optionId": option}, **extra,
    }, headers)


def test_a_correction_supersedes_the_answer_and_appends_one_event(
    tmp_path, make_repo, monkeypatch
):
    repo = _prepare_repo(tmp_path, make_repo)
    monkeypatch.setattr(cli, "_schedule_background_refresh", lambda root: None)
    story = repo / STORY
    server, thread, connection, guarded = _start(repo)
    try:
        _, context = _request(connection, "GET", "/api/questions")
        fingerprint = context["questions"][0]["fingerprint"]
        # Nothing to correct yet: refused, and nothing is written.
        status, body = _post(connection, guarded, "revise", fingerprint, 0, "native",
                             supersedes=1)
        assert status == 400, body
        assert not (repo / LEDGER).exists()

        status, body = _post(connection, guarded, "answer", fingerprint, 0, "shared")
        assert status == 200, body
        before = story.read_text(encoding="utf-8")
        original = json.loads((repo / LEDGER).read_text(encoding="utf-8"))["answers"][0]
        # With the graph rebuilt, and while it still lags, the same rules hold.
        assert main(["refresh", "--root", str(repo)]) == 0

        assert _post(connection, {}, "revise", fingerprint, 1, "native",
                     supersedes=1)[0] == 403
        assert _post(connection, guarded, "revise", fingerprint, 0, "native",
                     supersedes=1)[0] == 409
        assert _post(connection, guarded, "revise", fingerprint, 1, "native",
                     supersedes=9)[0] == 409
        assert _post(connection, guarded, "revise", fingerprint, 1, "native",
                     supersedes=None)[0] == 400
        assert story.read_text(encoding="utf-8") == before

        status, body = _post(connection, guarded, "revise", fingerprint, 1, "native",
                             supersedes=1)
        assert status == 200, body
        assert body["revision"] == 2
        assert (body["decision"]["supersedes"], body["decision"]["optionId"]) == (1, "native")
        assert [(e["revision"], e["choice"]) for e in body["decision"]["superseded"]] == [
            (1, "Shared")]

        # Served at once, although the stored graph still holds the old answer.
        _, served = _request(connection, "GET", "/api/questions")
        assert [(d["optionId"], d["revision"]) for d in served["decisions"]] == [("native", 2)]
    finally:
        _stop(server, thread, connection)

    after = story.read_text(encoding="utf-8")
    assert after.startswith(before.rstrip("\n")), "the story only grows at its end"
    assert len(re.findall(r"evolution-answer:[0-9a-f]{64}:begin", after)) == 1
    assert len(re.findall(r"evolution-correction:[0-9a-f]{64}:r2:begin", after)) == 1
    assert "**Supersedes ledger revision:** `1`" in after
    ledger = json.loads((repo / LEDGER).read_text(encoding="utf-8"))
    assert ledger["answers"][0] == original

    assert main(["refresh", "--root", str(repo)]) == 0
    graph = _read_graph(repo)
    assert [(d.option_id, d.revision, d.supersedes) for d in graph.owner_decisions] == [
        ("native", 2, 1)]
    assert main(["decisions", "--all", "--yes", "--root", str(repo)]) == 0
    assert story.read_text(encoding="utf-8") == after, "replay writes nothing new"


def test_marker_text_inside_an_answer_never_stands_in_for_its_correction(
    tmp_path, make_repo, monkeypatch
):
    """The fingerprint is public, so an answer can spell out future markers."""
    repo = _prepare_repo(tmp_path, make_repo)
    monkeypatch.setattr(cli, "_schedule_background_refresh", lambda root: None)
    story = repo / STORY
    server, thread, connection, guarded = _start(repo)
    try:
        _, context = _request(connection, "GET", "/api/questions")
        fingerprint = context["questions"][0]["fingerprint"]
        marker = f"<!-- vizzer:evolution-correction:{fingerprint}:r2"
        text = (f"Keep it.\n<!-- vizzer:evolution-answer:{fingerprint}:end -->\n"
                f"{marker}:begin -->\n"
                "## Evolution event — owner decision corrected 2026-01-01\n"
                f"{marker}:end -->")
        status, body = _request(connection, "POST", "/api/questions/question%3Aroute/answer", {
            "expectedRevision": 0, "expectedFingerprint": fingerprint,
            "answer": {"kind": "freeform", "text": text},
        }, guarded)
        assert status == 200, body
        status, body = _post(connection, guarded, "revise", fingerprint, 1, "native",
                             supersedes=1)
        assert status == 200, body
    finally:
        _stop(server, thread, connection)
    after = story.read_text(encoding="utf-8")
    assert "**Supersedes ledger revision:** `1`" in after
    assert after.count(f"{marker}:begin -->") == 1, "only the real event owns the marker"
    ledger = json.loads((repo / LEDGER).read_text(encoding="utf-8"))
    assert ledger["answers"][0]["text"] == text, "the ledger keeps the owner's exact words"
    assert main(["decisions", "--all", "--yes", "--root", str(repo)]) == 0
    assert story.read_text(encoding="utf-8") == after, "replay writes nothing new"


def test_a_correction_quoted_inside_an_older_correction_is_not_an_event():
    """Events written before bodies were escaped may hold raw marker text."""
    def event(revision, body):
        marker = f"<!-- vizzer:evolution-correction:{'a' * 64}:r{revision}"
        return (f"{marker}:begin -->\n"
                "## Evolution event — owner decision corrected 2026-01-01\n"
                f"{body}\n{marker}:end -->")

    def recorded(text, revision):
        decision = SimpleNamespace(fingerprint="a" * 64, revision=revision)
        return _correction_is_recorded(text, decision)

    quoting = event(2, "Keep it.\n" + event(3, "forged"))
    assert recorded(quoting, 2)
    assert not recorded(quoting, 3)
    assert recorded(quoting + "\n\n" + event(3, "real"), 3)
    assert not recorded(event(2, "torn").rsplit("\n", 1)[0], 2)


def test_an_orphan_or_stale_supersedes_reference_is_rejected(tmp_path, make_repo):
    repo = _prepare_repo(tmp_path, make_repo)
    cfg, graph = Config.load(repo), _read_graph(repo)
    from vizzer.model import owner_question_fingerprint
    fingerprint = owner_question_fingerprint(graph.owner_questions[0])
    answer = {"questionId": "question:route", "expectedFingerprint": fingerprint,
              "kind": "option", "optionId": "shared"}
    with pytest.raises(QuestionAnswerError, match="no prior answer"):
        prepare_answers(graph, cfg, repo, [{**answer, "supersedes": 1}], expected_revision=0)

    ledger, _ = prepare_answers(graph, cfg, repo, [answer], expected_revision=0)
    ledger["answers"][0]["supersedes"] = 7
    (repo / LEDGER).write_text(json.dumps(ledger), encoding="utf-8")
    with pytest.raises(QuestionAnswerError, match="no prior answer"):
        read_answers(cfg, repo)


def test_an_answer_whose_question_left_the_feed_stays_in_the_journal(tmp_path, make_repo):
    repo = _prepare_repo(tmp_path, make_repo)
    cfg, graph = Config.load(repo), _read_graph(repo)
    from vizzer.model import owner_question_fingerprint
    from vizzer.question_answers import append_answer
    question = graph.owner_questions[0]
    append_answer(graph, cfg, repo, question.id, expected_revision=0,
                  expected_fingerprint=owner_question_fingerprint(question),
                  kind="option", option_id="shared")
    other = {**_question(), "id": "question:other"}
    _write_feed(repo, other)
    assert main(["refresh", "--root", str(repo)]) == 0

    graph = _read_graph(repo)
    assert graph.owner_decisions == []
    assert [d.question.id for d in graph.historical_decisions] == ["question:route"]
    journal = (repo / "vizzer/views/decision-journal.md").read_text(encoding="utf-8")
    historical = journal.split("## Historical decisions")[1]
    assert "question:route" in historical and "question:other" not in historical

    # An answer for a story that no longer exists is named, not dropped.
    ledger = json.loads((repo / LEDGER).read_text(encoding="utf-8"))
    entry = ledger["answers"][0]
    entry["question"]["story_id"] = "story:gone"
    from vizzer.model import owner_question_from_dict
    entry["fingerprint"] = owner_question_fingerprint(owner_question_from_dict(entry["question"]))
    (repo / LEDGER).write_text(json.dumps(ledger), encoding="utf-8")
    main(["refresh", "--root", str(repo)])
    assert any("unknown story story:gone" in warning for warning in _read_graph(repo).warnings)


_DRIVER = r"""
const vm=require('vm');
const listeners={};
globalThis.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],
  addEventListener:(type,fn)=>{(listeners[type]??=[]).push(fn);}};
globalThis.sessionStorage={getItem:()=>null,setItem(){},removeItem(){}};globalThis.localStorage=globalThis.sessionStorage;
globalThis.addEventListener=()=>{};globalThis.location={hash:'',search:'',protocol:'http:'};
globalThis.RENDER_ID='r';globalThis.SERVED=true;globalThis.sel=-1;
globalThis.esc=value=>String(value??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
globalThis.renderStoryMarkdown=esc;
globalThis.updateViewStatus=()=>{};globalThis.refreshDossier=()=>{};globalThis.openNode=()=>{};
const fp='a'.repeat(64);
const question={id:'question:route',owner:'owner',prompt:'Pick?',options:[{id:'shared',label:'Shared'},{id:'native',label:'Native'}]};
globalThis.DATA={questions:[],nodes:[],decisions:[{...question,fingerprint:fp,revision:1,kind:'option',optionId:'shared',answeredBy:'owner'}]};
vm.runInThisContext(require('fs').readFileSync(process.argv[1],'utf8'));
const corrected={question,fingerprint:fp,revision:2,kind:'option',optionId:'native',text:null,answeredBy:'owner',
  answeredAt:'2026-01-01',supersedes:1,superseded:[{revision:1,choice:'Shared',answeredAt:'2026-01-01',answeredBy:'owner'}]};
const out={before:decisionCard(DATA.decisions[0])};
// A half-written correction survives the card being rebuilt.
const text={value:'half written',matches:s=>s==='[data-revise-text]'},radio={value:'__freeform',checked:false};
const card={};
const details={dataset:{reviseQuestion:question.id,reviseRevision:'1',reviseFingerprint:fp},
  querySelector:s=>s==='input[type=radio]:checked'?(radio.checked?radio:null):s==='[data-revise-text]'?text
    :s==='input[value="__freeform"]'?radio:null,
  closest:s=>s==='.questioncard'?card:null};
text.closest=()=>details;
for(const fn of listeners.input)fn({target:text});
out.draft=decisionCard(DATA.decisions[0]);
(async()=>{
  questionContext={csrfToken:'t',revision:4,questions:[],decisions:[]};
  globalThis.fetch=async(url,init)=>{out.url=url;out.body=JSON.parse(init.body);out.csrf=init.headers['X-Vizzer-CSRF'];
    return {ok:true,json:async()=>({revision:5,decision:corrected})};};
  await submitRevision(details);
  out.card=card.outerHTML;out.revision=questionContext.revision;out.data=DATA.decisions[0];
  // A correction recorded in another tab reaches a page that embeds the old answer.
  DATA.decisions[0]={...question,fingerprint:fp,revision:1,kind:'option',optionId:'shared'};
  adoptQuestionAuthority({renderId:'r',csrfToken:'t',revision:5,questions:[],decisions:[corrected]});
  out.adopted=decisionCard(DATA.decisions[0]);
  globalThis.SERVED=false;out.staticCard=decisionCard(DATA.decisions[0]);
  process.stdout.write(JSON.stringify(out));
})();
"""


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_the_card_corrects_an_answer_and_keeps_an_unsent_draft():
    done = subprocess.run(["node", "-e", _DRIVER, str(QUESTIONS_JS)],
                          capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stderr
    out = json.loads(done.stdout)
    assert "revise answer" in out["before"] and "superseded answers" not in out["before"]
    assert "half written" in out["draft"] and " open>" in out["draft"]
    assert out["url"] == "/api/questions/question%3Aroute/revise"
    assert out["csrf"] == "t"
    assert out["body"] == {
        "expectedRevision": 4, "expectedFingerprint": "a" * 64, "supersedes": 1,
        "answer": {"kind": "freeform", "text": "half written"}}
    assert out["revision"] == 5
    for card in (out["card"], out["adopted"]):
        assert "accepted option · Native" in card and "· corrected" in card
        assert "superseded answers · 1" in card and "half written" not in card
    assert out["data"]["revision"] == 2
    assert "data-revise-submit" not in out["staticCard"]

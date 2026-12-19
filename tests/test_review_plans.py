"""An owner question may carry a testing plan: a checklist of proposed cases.

Ticking a case records what the plan should cover, as part of the owner's
answer. It never chooses the answer, approves a review or claims a test ran.
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

import vizzer.cli as cli
from test_question_http import (
    _prepare_repo, _question, _request, _start, _stop, _write_feed,
)
from vizzer.cli import _read_graph, main
from vizzer.model import owner_question_fingerprint

STORY = "spec/drawing/epics/tools/stories/canvas-core.md"
LEDGER = "vizzer/question-answers.json"
QUESTIONS_JS = (Path(__file__).resolve().parents[1]
                / "src/vizzer/render/constellation/questions.js")
# The fixture question's fingerprint as computed by the last release without plans.
FINGERPRINT_BEFORE_PLANS = "e035e3c4b3b60eb5574bb72435e4ef19edee23094c62119de15e308fea4982c6"
PLAN = [
    {"id": "join", "action": "Join three open paths.", "expected": "One path remains."},
    {"id": "undo", "action": "Undo the join.", "expected": "All three return."},
]


@pytest.fixture
def planned(tmp_path, make_repo, monkeypatch):
    repo = _prepare_repo(tmp_path, make_repo)
    monkeypatch.setattr(cli, "_schedule_background_refresh", lambda root: None)
    _write_feed(repo, {**_question(), "testingPlan": PLAN})
    assert main(["refresh", "--root", str(repo)]) == 0
    return repo


def test_the_included_cases_are_recorded_with_the_answer_and_its_correction(planned):
    story = planned / STORY
    server, thread, connection, guarded = _start(planned)

    def post(verb, revision, answer, **extra):
        return _request(connection, "POST", f"/api/questions/question%3Aroute/{verb}", {
            "expectedRevision": revision, "expectedFingerprint": fingerprint,
            "answer": {"kind": "option", "optionId": "shared", **answer}, **extra,
        }, guarded)
    try:
        _, context = _request(connection, "GET", "/api/questions")
        assert context["questions"][0]["testingPlan"] == PLAN
        fingerprint = context["questions"][0]["fingerprint"]
        for bad in ({}, {"includedCaseIds": ["other"]}, {"includedCaseIds": ["join", "join"]},
                    {"includedCaseIds": "join"}):
            status, body = post("answer", 0, bad)
            assert status == 400, body
        assert not (planned / LEDGER).exists()

        # The dossier posts through the batch route.
        status, body = _request(connection, "POST", "/api/questions/answers", {
            "expectedRevision": 0, "answers": [{
                "questionId": "question:route", "expectedFingerprint": fingerprint,
                "answer": {"kind": "option", "optionId": "shared",
                           "includedCaseIds": ["join"]}}]}, guarded)
        assert status == 200, body
        assert body["decisions"][0]["includedCaseIds"] == ["join"]
        assert "- Excluded · `undo`: Undo the join." in story.read_text(encoding="utf-8")

        # Correcting only the coverage; an empty plan is an explicit choice.
        status, body = post("revise", 1, {"includedCaseIds": []}, supersedes=1)
        assert status == 200, body
        assert body["decision"]["includedCaseIds"] == []
        assert body["decision"]["superseded"][0]["choice"] == "Shared · cases: join"
    finally:
        _stop(server, thread, connection)
    entries = json.loads((planned / LEDGER).read_text(encoding="utf-8"))["answers"]
    assert [entry["includedCaseIds"] for entry in entries] == [["join"], []]
    assert entries[0]["question"]["testing_plan"] == PLAN
    assert main(["refresh", "--root", str(planned)]) == 0
    assert _read_graph(planned).owner_decisions[0].included_case_ids == []
    journal = (planned / "vizzer/views/decision-journal.md").read_text(encoding="utf-8")
    assert "- Excluded · `join`" in journal
    assert "No test run or pass is certified by this decision." in journal


def test_a_question_without_a_plan_serializes_and_fingerprints_as_before(tmp_path, make_repo):
    repo = _prepare_repo(tmp_path, make_repo)
    question = _read_graph(repo).owner_questions[0]
    # Recorded before testing plans existed: ledgers hold this value.
    assert owner_question_fingerprint(question) == FINGERPRINT_BEFORE_PLANS
    assert "testing_plan" not in (repo / "vizzer/vizzer-graph.json").read_text(encoding="utf-8")


@pytest.mark.parametrize("plan", [
    "join", [{"id": "join", "action": "Join."}], [PLAN[0], PLAN[0]],
    [{**PLAN[0], "status": "passed"}], [{**PLAN[0], "expected": " "}],
    # Written into the story as one list line: a break could forge a section.
    [{**PLAN[0], "action": "Join.\n\n### Owner answer\n\n**Approved**"}],
])
def test_a_malformed_plan_drops_the_question_with_a_warning(tmp_path, make_repo, plan, capsys):
    repo = _prepare_repo(tmp_path, make_repo)
    _write_feed(repo, {**_question(), "testingPlan": plan})
    main(["refresh", "--root", str(repo)])
    assert _read_graph(repo).owner_questions == []
    assert "testing plan" in "".join(capsys.readouterr())


_DRIVER = r"""
const vm=require('vm'), store={};
globalThis.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}};
globalThis.localStorage={getItem:key=>store[key]??null,setItem:(key,value)=>{store[key]=value;},removeItem:key=>{delete store[key];}};
globalThis.sessionStorage=globalThis.localStorage;
globalThis.addEventListener=()=>{};globalThis.location={hash:'',search:'',protocol:'http:'};
globalThis.RENDER_ID='r';globalThis.SERVED=true;globalThis.sel=0;
globalThis.esc=value=>String(value??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
globalThis.renderStoryMarkdown=esc;
for(const name of ['updateViewStatus','refreshDossier','openNode'])globalThis[name]=()=>{};
const plan=[{id:'join',action:'Join <three> paths.',expected:'One.'},{id:'undo',action:'Undo.',expected:'Three.'}];
const question={id:'question:route',n:0,owner:'owner',prompt:'Pick?',evidence:[],falsifier:'f',fingerprint:'a'.repeat(64),
  options:[{id:'shared',label:'Shared',tradeoff:'t'}],recommendation:{optionId:'shared',rationale:'r'},testingPlan:plan};
globalThis.DATA={questions:[question],nodes:[{id:'story:a',oq:[0]}],decisions:[]};
vm.runInThisContext(require('fs').readFileSync(process.argv[1],'utf8'));
questionContext={renderId:'r',csrfToken:'t',revision:0,questions:[question],decisions:[]};
const out={};
const ticked=html=>[...html.matchAll(/data-plan-case value="([^"]+)"( checked)?( disabled)?/g)].map(m=>[m[1],Boolean(m[2]),Boolean(m[3])]);
// A form whose checklist is the rendered one, with working listeners.
const control=extra=>({listeners:{},dataset:{},checked:false,value:'',setAttribute(){},removeAttribute(){},classList:{toggle(){},add(){},remove(){}},
  addEventListener(type,fn){this.listeners[type]=fn;},...extra});
const mount=()=>{
  const html=questionCard(question);
  const cases=ticked(html).map(([value,checked])=>control({value,checked}));
  const options=[control({value:'shared',checked:/data-question-option checked/.test(html)})];
  const form=control({dataset:{questionId:question.id},
    querySelector:s=>s==='[data-plan-case]'?cases[0]||null:['.questioncustom','[data-question-text]','.questionstatus'].includes(s)?control():null,
    querySelectorAll:s=>s==='[data-plan-case]'?cases:s==='[data-question-option]'?options:[]});
  const footer=control({querySelector:()=>control({querySelector:()=>control()})});
  globalThis.dbody={querySelectorAll:()=>[form]};
  globalThis.dossierFooter={querySelector:s=>s==='[data-question-queue]'?footer.querySelector():null};
  bindQuestionControls(DATA.nodes[0]);
  return {html,cases,options};
};
let card=mount();
out.first=ticked(card.html);out.escaped=card.html.includes('Join &lt;three&gt; paths.');
card.cases[1].checked=false;card.cases[1].listeners.change({currentTarget:card.cases[1]});
out.afterTick={...questionDrafts.get(question.id)};
out.stored=JSON.parse(Object.values(store)[0]||'{}')[question.id];
card=mount();out.rebuilt=ticked(card.html);out.answered=card.options[0].checked;
card.options[0].checked=true;card.options[0].listeners.change({currentTarget:card.options[0]});
out.answer=draftAnswer(question,questionDrafts.get(question.id));
// Rewording the question around the same plan is not a change of plan.
question.fingerprint='c'.repeat(64);question.prompt='Pick one?';question.testingPlan=plan.map(c=>({...c}));
card=mount();out.reworded={html:card.html.includes('The testing plan changed.'),ticked:ticked(card.html),draft:{...questionDrafts.get(question.id)}};
// The plan is revised under a chosen answer: words stay, consent does not.
questionDrafts.get(question.id).text='my words';
question.fingerprint='b'.repeat(64);question.testingPlan=[...plan,{id:'redo',action:'Redo.',expected:'One.'}];
card=mount();out.revised={html:card.html.includes('The testing plan changed.'),ticked:ticked(card.html),draft:{...questionDrafts.get(question.id)}};
// So does a plan that is removed, or one added to a plain question.
questionDrafts.set(question.id,{kind:'option',optionId:'shared',text:'',planKey:testingPlanKey(question),includedCaseIds:['join']});
out.removed={...testingPlanDraft({...question,testingPlan:undefined})};
questionDrafts.set(question.id,{kind:'option',optionId:'shared',text:''});
out.added={...testingPlanDraft(question)};
questionDrafts.set(question.id,{kind:'',optionId:'',text:'',planKey:'old',includedCaseIds:['join']});
out.untouched={...testingPlanDraft(question)};
questionDrafts.set('question:plain',{kind:'option',optionId:'shared',text:''});
out.plain=draftAnswer({id:'question:plain'},testingPlanDraft({id:'question:plain'}));
// A recorded answer shows its coverage read-only, and a correction carries it.
const decision={question,fingerprint:question.fingerprint,revision:1,kind:'option',optionId:'shared',includedCaseIds:['undo']};
SERVED=false;out.recorded=ticked(decisionCard(decision));SERVED=true;
out.revising=ticked(reviseControlMarkup(decision,question));
const boxes=[control({value:'join',checked:true}),control({value:'undo'})], picked=control({value:'shared',checked:true});
const details={dataset:{reviseQuestion:question.id,reviseRevision:'1',reviseFingerprint:question.fingerprint},closest:()=>null,
  querySelector:s=>s==='[data-plan-case]'?boxes[0]:s==='input[type=radio]:checked'?picked:null,querySelectorAll:()=>boxes};
keepRevisionDraft(details);out.unsent=ticked(reviseControlMarkup(decision,question));
(async()=>{
  globalThis.fetch=async(url,init)=>{out.body=JSON.parse(init.body);return {ok:false,json:async()=>({error:'stop'})};};
  await submitRevision(details);
  process.stdout.write(JSON.stringify(out));
})();
"""


@pytest.fixture(scope="module")
def page():
    if shutil.which("node") is None:
        pytest.skip("node is not installed")
    done = subprocess.run(["node", "-e", _DRIVER, str(QUESTIONS_JS)],
                          capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def test_checking_a_plan_item_never_answers_an_owner_question(page):
    assert page["first"] == [["join", True, False], ["undo", True, False]]
    assert page["escaped"]
    assert page["afterTick"]["kind"] == "" and page["afterTick"]["optionId"] == ""
    assert page["afterTick"]["includedCaseIds"] == ["join"]
    # The edit survives a rebuild and a reload without becoming an answer.
    assert page["stored"]["includedCaseIds"] == ["join"] and page["stored"]["kind"] == ""
    assert page["rebuilt"] == [["join", True, False], ["undo", False, False]]
    assert page["answered"] is False
    assert page["answer"] == {"kind": "option", "optionId": "shared", "includedCaseIds": ["join"]}


def test_a_changed_plan_withdraws_the_choice_and_keeps_the_words(page):
    assert page["revised"]["html"]
    assert [case for case, checked, _ in page["revised"]["ticked"] if checked] == [
        "join", "undo", "redo"]
    assert page["revised"]["draft"]["text"] == "my words"
    for draft in (page["revised"]["draft"], page["removed"], page["added"]):
        assert (draft["kind"], draft["optionId"], draft["planChanged"]) == ("", "", True)
    assert "includedCaseIds" not in page["removed"]
    assert "planChanged" not in page["untouched"], "nothing was chosen, so nothing is withdrawn"
    assert page["plain"] == {"kind": "option", "optionId": "shared"}


def test_rewording_a_question_keeps_the_owners_coverage(page):
    assert not page["reworded"]["html"]
    assert page["reworded"]["ticked"] == [["join", True, False], ["undo", False, False]]
    assert page["reworded"]["draft"]["optionId"] == "shared"


def test_a_recorded_plan_is_read_only_and_a_correction_carries_the_cases(page):
    assert page["recorded"] == [
        ["join", False, True], ["undo", True, True], ["redo", False, True]]
    assert page["revising"] == [
        ["join", False, False], ["undo", True, False], ["redo", False, False]]
    assert [case for case, checked, _ in page["unsent"] if checked] == ["join"]
    assert page["body"]["answer"] == {
        "kind": "option", "optionId": "shared", "includedCaseIds": ["join"]}

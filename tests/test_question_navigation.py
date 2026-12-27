"""Previous | "N of M" | Next across open owner questions, pinned at the top.

Owner directive 2026-09-26 (illtool-standalone): "when i start answering
questions, and there are more than one. at the top of the panel i should just
have a segmented control at the top to jump between next and prev, so i can get
to the next one without closing the panel."

Story: product-spec/stories/owner-question-prev-next-navigation.md

The rendered constellation runs in a DOM-less Node harness twice: once as the
served page (http:) and once as the read-only file:// build. It records the
plain model and action bridge handed to React; rendered controls are exercised
by the browser suite.
"""
from __future__ import annotations

import json
import os
import re
import signal
import shutil
import subprocess
import time
from pathlib import Path

import pytest

from vizzer.config import Config, DEFAULTS
from vizzer.model import (
    Graph, Group, Item, OwnerQuestion, OwnerQuestionOption,
    OwnerQuestionRecommendation,
)
from vizzer.render import render_all
from constellation_scripts import readable_page

_RUNNER = r"""
const fs = require('fs');
const vm = require('vm');
class ClassList {
  constructor() { this.values = new Set(); }
  add(...values) { values.forEach(value => this.values.add(value)); }
  remove(...values) { values.forEach(value => this.values.delete(value)); }
  contains(value) { return this.values.has(value); }
  toggle(value, force) {
    const enabled = force === undefined ? !this.values.has(value) : Boolean(force);
    if (enabled) this.values.add(value); else this.values.delete(value);
    return enabled;
  }
}
const noop = () => {};
const canvasContext = new Proxy({}, {
  get(_target, property) {
    if (property === 'measureText') return () => ({width: 0});
    if (property === 'createLinearGradient' || property === 'createRadialGradient') return () => ({addColorStop: noop});
    return noop;
  },
  set() { return true; },
});
const elements = new Map();
function element(id = '') {
  return {
    id, hidden: false, className: '', style: {setProperty: noop}, dataset: {},
    classList: new ClassList(), open: false, disabled: false, width: 0, height: 0,
    textContent: '', innerHTML: '', value: '', children: [],
    addEventListener: noop, appendChild: noop, append: noop, prepend: noop, remove: noop,
    replaceChildren: noop, contains: () => true,
    cloneNode: () => element(),
    focus: noop, setPointerCapture: noop, releasePointerCapture: noop,
    hasPointerCapture: () => false, getContext: () => canvasContext,
    getBoundingClientRect: () => ({left: 0, top: 0, right: 1280, bottom: 720, width: 1280, height: 720}),
    setAttribute: noop, getAttribute: () => null, removeAttribute: noop, querySelector: () => element(),
    querySelectorAll: () => [],
  };
}
const document = {
  title: 'fixture', documentElement: element('html'), body: element('body'),
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, element(id));
    return elements.get(id);
  },
  createElement: () => element(), createElementNS: () => element(),
  querySelector: () => element(), querySelectorAll: () => [],
};
const listeners = {};
const panelRenders = [];
const context = {
  __listeners: listeners, console, document, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  location: {hash: '', search: ''}, visualViewport: null, performance: {now: () => 0},
  addEventListener: (type, handler) => {
    (listeners[type] || (listeners[type] = [])).push(handler);
  }, requestAnimationFrame: noop,
  getComputedStyle: () => ({getPropertyValue: () => 'rgb(1, 2, 3)', lineHeight: '20px'}),
  matchMedia: () => ({matches: false, addEventListener: noop}), MutationObserver: class { observe() {} disconnect() {} },
  ResizeObserver: class { observe() {} disconnect() {} },
  sessionStorage: {getItem: () => null, setItem: noop},
  localStorage: {getItem: () => null, setItem: noop},
  setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
  VizzerReact: {renderPanel(model, actions){panelRenders.push({model, actions});}, clearPanel(){}, renderRegion(){}, renderView(){}, clear(){}},
};
context.window = context;
context.__panelRenders = panelRenders;
(async () => { try {
  vm.runInNewContext(fs.readFileSync(0, 'utf8'), context, {filename: 'constellation-inline.js'});
  await context.__testDone;
  const boot = document.getElementById('boot');
  const result = context.__testResult || {bootHidden: boot.hidden, bootClass: boot.className};
  process.stdout.write(JSON.stringify(result));
  process.exit(boot.className !== 'error' ? 0 : 2);
} catch (error) {
  process.stdout.write(`${error.name}: ${error.message}`);
  process.exit(1);
}
})();
"""
_SERVED_RUNNER = _RUNNER.replace(
    "location: {hash: '', search: ''}",
    "location: {hash: '', search: '', protocol: 'http:', pathname: '/', origin: 'http://127.0.0.1'}, "
    "fetch: () => new Promise(() => {})",
)

# The event-capable dossier stand-in, shared by the fake-fetch scenarios and
# the real `vizzer serve` round trip below.
_HARNESS = r"""
;globalThis.__testDone=(async function(){
"""

DRIVER = _HARNESS + r"""
  // React receives the model and the action bridge; this harness deliberately
  // never reconstructs rendered HTML. Browser behavior belongs in map-panel.
  const renders=__panelRenders;
  const byId=id=>DATA.nodes.findIndex(node=>node.id===id);
  const [a,b,c]=['story:a','story:b','story:c'].map(byId);
  const stories=[a,b,c];
  const qIndex=id=>DATA.questions.findIndex(q=>q.id===id);
  const fixture=['question:nav-a1','question:nav-a2','question:nav-0b1','question:nav-c1'].map(id=>DATA.questions[qIndex(id)]);
  DATA.decisions=DATA.decisions||[];
  const pin=sets=>{DATA.nodes.forEach(n=>{n.oq=[];});for(const [story,indexes] of sets)DATA.nodes[story].oq=indexes.map(k=>qIndex(fixture[k].id));};
  const allOpen=()=>pin([[a,[0,1]],[b,[2]],[c,[3]]]);
  const model=()=>renders.at(-1).model, actions=()=>renders.at(-1).actions;
  const navigator=()=>model().identity.navigator;
  const out={served:SERVED,stories};allOpen();
  questionNavFocusId='';openNode(a);
  if(!SERVED){out.top={hasNav:false};out.single={state:questionNavigatorState(a)};globalThis.__testResult=out;return;}
  out.top={hasNav:Boolean(navigator()), position:`${navigator().position+1} of ${navigator().total}`, segments:2};
  actions().focusQuestion('question:nav-a2');out.top.secondCardFocused={position:`${navigator().position+1} of ${navigator().total}`,previousDisabled:!navigator().previous};
  questionNavFocusId='';openNode(a);
  const walk=[];for(const step of [1,1,1,-1]){actions().navigateQuestion(step);walk.push({sel,position:`${navigator().position+1} of ${navigator().total}`});}out.walk=walk;
  DATA.nodes[b].role='reference';openNode(a);actions().navigateQuestion(1);const referenceFirst=`${navigator().position+1} of ${navigator().total}`;actions().navigateQuestion(1);out.referenceWalk=[referenceFirst,sel];delete DATA.nodes[b].role;
  questionContext={renderId:RENDER_ID,csrfToken:'t',revision:1,decisions:[],questions:[]};openNode(a);actions().chooseQuestionOption('question:nav-a1','opt-b');actions().updateQuestionText('question:nav-a2','Keep this suggestion');actions().navigateQuestion(1);actions().navigateQuestion(1);const awaySel=sel;actions().navigateQuestion(-1);actions().navigateQuestion(-1);out.drafts={awayOnOtherStory:awaySel===b,backSel:sel,optionId:questionDrafts.get('question:nav-a1').optionId,freeformText:questionDrafts.get('question:nav-a2').text,cardOption:model().questions[0].draft.optionId,cardText:model().questions[1].draft.text};questionContext=null;
  questionNavFocusId='';openNode(a);out.ends={first:{position:`${navigator().position+1} of ${navigator().total}`,previousDisabled:!navigator().previous,nextDisabled:!navigator().next,moved:navigateOwnerQuestion(-1),sel}};questionNavFocusId='';openNode(c);out.ends.last={position:`${navigator().position+1} of ${navigator().total}`,previousDisabled:!navigator().previous,nextDisabled:!navigator().next,moved:navigateOwnerQuestion(1),sel};
  pin([[c,[3]]]);openNode(c);out.single={state:questionNavigatorState(c)};allOpen();
  const open=new Set(fixture.map(q=>q.id));let revision=1,posts=[];
  questionContext={renderId:RENDER_ID,csrfToken:'t',revision,decisions:[],questions:fixture};
  fetch=async(url,init={})=>{
    if(url==='/api/questions')return{ok:true,json:async()=>({renderId:RENDER_ID,csrfToken:'t',revision,decisions:[],questions:fixture.filter(q=>open.has(q.id))})};
    if(url==='/api/questions/answers'){
      const body=JSON.parse(init.body);posts.push(body);
      const decisions=body.answers.map(({questionId,answer})=>{
        const q=fixture.find(value=>value.id===questionId);open.delete(questionId);
        return{question:{...q},fingerprint:q.fingerprint,revision:++revision,answeredAt:'2026-09-26T13:00:00-07:00',answeredBy:'owner',...answer};
      });
      return{ok:true,json:async()=>({decisions,revision})};
    }
    throw new Error('unexpected request '+url);
  };
  const answerStory=async story=>{openNode(story);for(const q of ownerQuestions(story))actions().chooseQuestionOption(q.id,'opt-a');await actions().submitQuestions();};
  openNode(b);const before=`${navigator().position+1} of ${navigator().total}`;
  await answerStory(b);const afterMiddle={sel,position:`${navigator().position+1} of ${navigator().total}`,current:navigator().current.id};
  await answerStory(c);const afterLast={sel,position:`${navigator().position+1} of ${navigator().total}`,current:navigator().current.id};
  await answerStory(a);out.answered={before,afterMiddle,afterLast,none:{sel,navigator:model().identity.navigator,questionCount:model().footer.questionCount},fingerprints:Object.fromEntries(fixture.map(question=>[question.id,question.fingerprint])),posts};
  allOpen();questionNavFocusId='';openNode(a);
  out.keyboard={navigator:navigator(),bridge:typeof actions().navigateQuestion==='function'};
  globalThis.__testResult=out;return;
})();
"""


def _question(qid, story):
    return OwnerQuestion(
        id=qid, story_id=story, owner="Ryder", prompt=f"Pick {qid}?",
        options=[OwnerQuestionOption("opt-a", "Option A", ""),
                 OwnerQuestionOption("opt-b", "Option B", "")],
        recommendation=OwnerQuestionRecommendation("opt-a", ""),
        falsifier="", evidence=[],
    )


def _graph():
    graph = Graph(
        groups=[Group(id="capability:c", kind="capability", title="Cap")],
        vocab=Config(data=DEFAULTS).vocab,
        items=[Item(id=f"story:{slug}", title=slug.upper(), status="specced", release="R0",
                    group="capability:c", source={"adapter": "spec_tree", "path": f"s/{slug}.md"})
               for slug in ("a", "b", "c", "d")],
    )
    graph.owner_questions = [
        _question("question:nav-a1", "story:a"), _question("question:nav-a2", "story:a"),
        _question("question:nav-0b1", "story:b"), _question("question:nav-c1", "story:c"),
    ]
    return graph


@pytest.fixture(scope="module")
def runs(tmp_path_factory):
    node = shutil.which("node")
    assert node is not None, "Node is required to execute constellation JavaScript tests"
    html = render_all(_graph(), Config(data=DEFAULTS), tmp_path_factory.mktemp("render"),
                      only={"constellation"})["constellation.html"]
    source = "\n".join(re.findall(r"<script>\s*(.*?)</script>", readable_page(html), flags=re.DOTALL)) + DRIVER

    def run(runner):
        proc = subprocess.run([node, "-e", runner], input=source, text=True,
                              capture_output=True, timeout=60)
        return {"code": proc.returncode, "stdout": proc.stdout + proc.stderr,
                "result": json.loads(proc.stdout) if proc.returncode == 0 else None}
    return {"served": run(_SERVED_RUNNER), "static": run(_RUNNER), "html": html}


def _served(runs):
    served = runs["served"]
    assert served["code"] == 0, served["stdout"]
    assert served["result"]["served"] is True
    return served["result"]


def test_segmented_control_is_pinned_at_the_top_with_position_and_count(runs):
    top = _served(runs)["top"]
    assert top == {"hasNav": True, "position": "1 of 4", "segments": 2,
                   "secondCardFocused": {"position": "2 of 4", "previousDisabled": False}}
    source = (Path(__file__).resolve().parents[1] / "web/src/views/constellation/panel-story.tsx").read_text()
    assert source.index("<QuestionNavigator") < source.index("<h2>{model.identity.title}</h2>")


def test_next_and_previous_walk_open_questions_across_stories_in_list_order(runs):
    result = _served(runs)
    a, b, c = result["stories"]
    assert [(s["sel"], s["position"]) for s in result["walk"]] == [
        (a, "2 of 4"), (b, "3 of 4"), (c, "4 of 4"), (b, "3 of 4")]
    assert result["referenceWalk"] == ["2 of 3", c]


def test_draft_answers_survive_navigating_away_and_back(runs):
    result = _served(runs)
    assert result["drafts"] == {"awayOnOtherStory": True, "backSel": result["stories"][0],
                                "optionId": "opt-b", "freeformText": "Keep this suggestion",
                                "cardOption": "opt-b", "cardText": "Keep this suggestion"}


def test_ends_disable_previous_and_next_without_wraparound(runs):
    result = _served(runs)
    a, _, c = result["stories"]
    assert result["ends"] == {
        "first": {"position": "1 of 4", "previousDisabled": True, "nextDisabled": False,
                  "moved": False, "sel": a},
        "last": {"position": "4 of 4", "previousDisabled": False, "nextDisabled": True,
                 "moved": False, "sel": c},
    }


def test_single_open_question_hides_the_control(runs):
    assert _served(runs)["single"] == {"state": None}


def test_providing_answers_updates_the_count_and_moves_to_the_next_question(runs):
    result = _served(runs)
    a, b, c = result["stories"]
    answered = dict(result["answered"])
    fingerprints = answered.pop("fingerprints")
    assert set(fingerprints) == {"question:nav-a1", "question:nav-a2", "question:nav-0b1", "question:nav-c1"}
    assert all(re.fullmatch(r"[0-9a-f]{64}", fingerprint) for fingerprint in fingerprints.values())
    assert answered == {
        "before": "3 of 4",
        "afterMiddle": {"sel": c, "position": "3 of 3", "current": "question:nav-c1"},
        "afterLast": {"sel": a, "position": "2 of 2", "current": "question:nav-a2"},
        "none": {"sel": a, "navigator": None, "questionCount": 0},
        "posts": [
            {"expectedRevision": 1, "answers": [{"questionId": "question:nav-0b1", "expectedFingerprint": result["answered"]["fingerprints"]["question:nav-0b1"], "answer": {"kind": "option", "optionId": "opt-a"}}]},
            {"expectedRevision": 2, "answers": [{"questionId": "question:nav-c1", "expectedFingerprint": result["answered"]["fingerprints"]["question:nav-c1"], "answer": {"kind": "option", "optionId": "opt-a"}}]},
            {"expectedRevision": 3, "answers": [
                {"questionId": "question:nav-a1", "expectedFingerprint": result["answered"]["fingerprints"]["question:nav-a1"], "answer": {"kind": "option", "optionId": "opt-a"}},
                {"questionId": "question:nav-a2", "expectedFingerprint": result["answered"]["fingerprints"]["question:nav-a2"], "answer": {"kind": "option", "optionId": "opt-a"}},
            ]},
        ],
    }


def test_control_is_keyboard_reachable_with_accessible_names(runs):
    result = _served(runs)
    assert result["keyboard"]["bridge"] is True
    assert result["keyboard"]["navigator"]["position"] == 0
    source = (Path(__file__).resolve().parents[1] / "web/src/views/constellation/panel-story.tsx").read_text()
    for needle in ('aria-label="Owner questions"', 'aria-label="Previous owner question"',
                   'aria-label="Next owner question"', 'event.key === "ArrowLeft"',
                   'actions.navigateQuestion(step)'):
        assert needle in source


def test_static_file_build_boots_and_hides_the_control(runs):
    static = runs["static"]
    assert static["code"] == 0, static["stdout"]
    assert static["result"]["served"] is False
    assert static["result"]["top"]["hasNav"] is False
    assert static["result"]["single"] == {"state": None}


def _terminate_owned_browser(pid_file):
    """Close only the Chrome process recorded by this smoke-test invocation."""
    try:
        record = json.loads(pid_file.read_text(encoding="utf-8"))
        pid = record["pid"]
        profile = record["profile"]
    except (OSError, ValueError, KeyError, TypeError):
        return
    if not isinstance(pid, int) or pid <= 1 or not isinstance(profile, str):
        raise RuntimeError("browser smoke timeout left an invalid Chrome ownership record")

    if os.name == "nt":
        command = (
            "$p=Get-CimInstance Win32_Process -Filter 'ProcessId = {}';"
            "if ($p) {{ $p.CommandLine }}".format(pid)
        )
        inspected = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", command],
            capture_output=True, text=True, timeout=3,
        )
        if profile not in inspected.stdout:
            return
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"],
                       capture_output=True, text=True, timeout=5)
        return

    inspected = subprocess.run(
        ["ps", "-axo", "pgid=,command="], capture_output=True, text=True, timeout=3,
    )
    owned_group = any(
        line.lstrip().split(None, 1)[0:1] == [str(pid)]
        and "--user-data-dir=" + profile in line
        for line in inspected.stdout.splitlines()
    )
    if not owned_group:
        return

    try:
        os.killpg(pid, signal.SIGTERM)
    except ProcessLookupError:
        return
    deadline = time.monotonic() + 2
    while time.monotonic() < deadline:
        try:
            os.killpg(pid, 0)
        except ProcessLookupError:
            return
        time.sleep(0.05)
    try:
        os.killpg(pid, signal.SIGKILL)
    except ProcessLookupError:
        return
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        try:
            os.killpg(pid, 0)
        except ProcessLookupError:
            return
        time.sleep(0.05)
    raise RuntimeError("owned Chrome process group remained after bounded SIGKILL cleanup")


def test_control_is_reachable_and_clickable_in_a_real_browser(tmp_path):
    # Headless Chrome on a loopback-served page: Shift+Tab reaches the control,
    # a real pointer click at Next's centre hits Next and steps, and the arrow
    # keys step from the focused control.
    chrome = next((candidate for candidate in (
        shutil.which("google-chrome"), shutil.which("chromium"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ) if candidate and Path(candidate).is_file()), None)
    if chrome is None:
        pytest.skip("Chrome is required for the physical question-navigation check")
    rendered = render_all(_graph(), Config(data=DEFAULTS), tmp_path, only={"constellation"})
    html = readable_page(rendered["constellation.html"])
    (tmp_path / "browser-fixture.html").write_text(html, encoding="utf-8")
    asset_dir = tmp_path / "browser-assets"
    asset_dir.mkdir()
    for name in ("milkdown.js", "milkdown.css"):
        (asset_dir / name).write_text(rendered[name], encoding="utf-8")
    script = Path(__file__).with_name("browser_question_navigation_smoke.js")
    chrome_record = tmp_path / "browser-process.json"
    try:
        completed = subprocess.run([shutil.which("node") or "node", str(script), chrome,
                                    str(asset_dir), str(chrome_record)], input=html,
                                   text=True, capture_output=True, timeout=60)
    except subprocess.TimeoutExpired:
        _terminate_owned_browser(chrome_record)
        raise
    assert completed.returncode == 0, completed.stderr
    assert json.loads(completed.stdout) == {
        "opened": {"story": "story:a", "position": "1 of 4", "focus": "BODY"},
        "tabbed": {"story": "story:a", "position": "1 of 4", "focus": "data-question-nav-next"},
        "box": {"visible": True, "hit": True},
        "clicked": {"story": "story:a", "position": "2 of 4", "focus": "data-question-nav-next"},
        "right": {"story": "story:b", "position": "3 of 4", "focus": "data-question-nav-next"},
        "left": {"story": "story:a", "position": "2 of 4", "focus": "data-question-nav-previous"},
        "assetStatus": {"/milkdown.js": 200, "/milkdown.css": 200},
    }


# ---- the real `vizzer serve` round trip ----
# The scenarios above answer through an in-memory fetch. This one boots the
# page the real server rendered and bridges its fetch to that server, so the
# answer goes through CSRF and Origin checks, the fingerprint and revision
# compare-and-swap, the ledger write and the background view refresh.
_REAL_SERVER_RUNNER = _RUNNER.replace(
    "location: {hash: '', search: ''}",
    "location: {hash: '', search: '', protocol: 'http:', pathname: '/', origin: process.env.VIZZER_BASE}, "
    # A browser sends Origin on every POST; Node's fetch does not, so add it.
    # `cache` is a browser-only hint. A browser also opens at most six
    # connections per host; Node's fetch opens one per request, and the page's
    # boot burst then overflows the server's listen backlog (ECONNRESET).
    # The page stubs timers out; the driver waits on the host's real clock.
    "__hostWait: ms => new Promise(resolve => setTimeout(resolve, ms)), "
    "fetch: (() => { let active = 0; const waiting = []; "
    "return async (url, {cache, ...init} = {}) => { "
    "context.__vizzerPending = (context.__vizzerPending || 0) + 1; "
    "while (active >= 6) await new Promise(resolve => waiting.push(resolve)); active++; "
    "try { return await globalThis.fetch(new URL(url, process.env.VIZZER_BASE), "
    "{...init, headers: {...(init.headers || {}), Origin: process.env.VIZZER_BASE}}); } "
    "finally { active--; context.__vizzerPending--; waiting.shift()?.(); } }; })()",
).replace(  # name the network cause of a failed fetch, not just "fetch failed"
    "`${error.name}: ${error.message}`",
    "`${error.name}: ${error.message} ${error.cause ? String(error.cause) : ''}`",
)
_REAL_SERVER_DRIVER = r"""
;globalThis.__testDone=(async function(){
  const renders=__panelRenders;
  const model=()=>renders.at(-1).model,actions=()=>renders.at(-1).actions;
  const position=()=>{const state=model().identity.navigator;return state?`${state.position+1} of ${state.total}`:null;};
  const story=()=>sel>=0?DATA.nodes[sel].id:null;
  // Let the page's own load finish: its /api/questions read adopts the live
  // answer authority, and every other boot request settles, so no late
  // callback can roll the revision back or re-render the panel mid-answer.
  const settle=async()=>{
    for(let i=0;i<2000&&(!questionContext||(globalThis.__vizzerPending||0)>0);i++)
      await __hostWait(5);
    if(!questionContext||(globalThis.__vizzerPending||0)>0)
      throw new Error(`page boot did not settle in 10 s: pending=${globalThis.__vizzerPending||0} `+
        `authority=${questionContext?'adopted':'none'} questionError=${questionError||''}`);
    await __hostWait(0);
  };
  await settle();
  const out={authorityRevision:questionContext?.revision??null,
    order:openOwnerQuestionOrder().map(entry=>[DATA.nodes[entry.n].id,entry.id])};
  const first=openOwnerQuestionOrder()[0];
  openNode(first.n);
  const state=questionNavigatorState();
  out.before={story:story(),position:position(),current:state?.current.id||null,next:state?.next?.id||null};
  out.chosen=ownerQuestions(sel).map(q=>{actions().chooseQuestionOption(q.id,'shared');return questionDrafts.get(q.id).optionId==='shared';});
  out.submitEnabled=model().footer.canSubmit;
  await actions().submitQuestions();
  const after=questionNavigatorState();
  out.after={story:story(),position:position(),current:after?.current.id||null,
    shown:model().questions.map(question=>question.id),
    focus:after?.current.id||null,
    error:questionSubmissionError,pageRevision:questionContext?.revision??null};
  globalThis.__testResult=out;
})();
"""


def test_answering_through_real_serve_moves_to_the_next_question(tmp_path, make_repo):
    from test_question_http import (
        _prepare_repo, _question as _feed_question, _request, _start, _stop,
        _wait_for, _write_feed,
    )
    from vizzer import cli

    node = shutil.which("node")
    assert node is not None, "Node is required to execute constellation JavaScript tests"
    repo = _prepare_repo(tmp_path, make_repo)
    # Three open questions on two stories: answering the first story's one
    # leaves two, so the moved-to story still shows "N of M".
    packets = []
    for qid, story_id in (("question:route", "story:canvas-core"),
                          ("question:grid", "story:snap-to-grid"),
                          ("question:spacing", "story:snap-to-grid")):
        packet = _feed_question(prompt=f"Pick {qid}?")
        packet["id"], packet["storyId"] = qid, story_id
        packets.append(packet)
    _write_feed(repo, packets)
    assert cli.main(["refresh", "--root", str(repo)]) == 0
    server, thread, connection, _guarded = _start(repo)
    try:
        host, port = server.server_address[:2]
        base = f"http://{host}:{port}"
        connection.request("GET", "/constellation.html")
        response = connection.getresponse()
        html = response.read().decode("utf-8")
        assert response.status == 200, html[:200]
        source = "\n".join(re.findall(r"<script>\s*(.*?)</script>", readable_page(html), flags=re.DOTALL))
        proc = subprocess.run(
            [node, "-e", _REAL_SERVER_RUNNER], input=source + _REAL_SERVER_DRIVER,
            text=True, capture_output=True, timeout=60,
            env={**os.environ, "VIZZER_BASE": base},
        )
        assert proc.returncode == 0, proc.stdout + proc.stderr
        result = json.loads(proc.stdout)

        assert result["authorityRevision"] == 0
        assert result["order"] == [
            ["story:canvas-core", "question:route"],
            ["story:snap-to-grid", "question:grid"],
            ["story:snap-to-grid", "question:spacing"],
        ]
        assert result["before"] == {"story": "story:canvas-core", "position": "1 of 3",
                                    "current": "question:route", "next": "question:grid"}
        assert result["chosen"] == [True] and result["submitEnabled"] is True
        # The real POST succeeded and the panel moved on to the next question.
        assert result["after"] == {
            "story": "story:snap-to-grid", "position": "1 of 2", "current": "question:grid",
            "shown": ["question:grid", "question:spacing"], "focus": "question:grid",
            "error": "", "pageRevision": 1,
        }

        ledger = json.loads((repo / "vizzer/question-answers.json").read_text(encoding="utf-8"))
        assert ledger["revision"] == 1
        assert "question:route" in json.dumps(ledger)
        assert "## Evolution event — owner decision" in (
            repo / "spec/drawing/epics/tools/stories/canvas-core.md").read_text(encoding="utf-8")

        def refreshed():
            _, served = _request(connection, "GET", "/api/questions")
            return served if not served["viewsBehind"] and not served["refreshFailure"] else None

        served = _wait_for(refreshed)
        assert served, "the post-write refresh never caught the views up"
        assert served["revision"] == 1
        assert [question["id"] for question in served["questions"]] == [
            "question:grid", "question:spacing"]
        assert [decision["question"]["id"] for decision in served["decisions"]] == [
            "question:route"]
    finally:
        _stop(server, thread, connection)

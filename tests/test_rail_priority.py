"""Story list priority: ranks, multi-select, push to top, and the bulk plan flow.

The page half runs the rendered constellation in Node against a scripted engine,
so busy gating, stale revisions and selection edits during a request are driven
through the same functions the page uses.
"""
from __future__ import annotations

import http.client
import json
import re
import shutil
import subprocess
import threading
import unittest

import pytest

from vizzer.cli import _make_serve_server, _read_graph, main
from vizzer.config import Config, DEFAULTS, deep_merge
from vizzer.model import Graph, Group, Item
from vizzer.planning import (
    PlanningError, StaleRevisionError, analyze_bulk_action, apply_bulk_action,
    rank_snapshot, read_overlay,
)
from vizzer.priority import apply_priorities
from vizzer.render import render_all

from test_planning_http import _request


def _config(*, planning=True, priority=True):
    return Config(data=deep_merge(DEFAULTS, {
        "priority": {
            "enabled": priority, "limit": 20,
            "target_items": [f"story:{name}" for name in "abcd"] if priority else [],
        },
        "planning": {"enabled": planning, "overlay_path": "vizzer/planning-overlay.json"},
    }))


def _graph():
    group = {"group": "epic:tools"}
    return Graph(
        items=[Item(id=f"story:{name}", title=name.upper(), status="ready",
                    release="R1", **group) for name in "abcd"]
        + [Item(id="story:done", title="Done", status="shipped", release="R1", **group)],
        groups=[Group(id="capability:canvas", title="Canvas", kind="capability"),
                Group(id="epic:tools", title="Tools", kind="epic",
                      parent="capability:canvas")],
    )


def _push(root, cfg, ids, revision=0):
    return apply_bulk_action(_graph(), cfg, root, "promote", ids,
                             expected_revision=revision, rationale="push to top")


def _ranked(root, cfg):
    snapshot = rank_snapshot(_graph(), cfg, root)
    return [key for _, key in sorted(
        (value["rank"], key) for key, value in snapshot.items()
        if value["rank"] is not None)]


def test_push_to_top_leads_the_order_and_a_repush_moves_to_the_front(tmp_path):
    cfg = _config()
    # Selected stories lead in their prior relative order, the rest keep theirs.
    first, _ = _push(tmp_path, cfg, ["story:d", "story:c"])
    assert _ranked(tmp_path, cfg) == ["story:c", "story:d", "story:a", "story:b"]
    # d is already in the order, but pushing it again still moves it to the front.
    again = analyze_bulk_action(_graph(), cfg, tmp_path, "promote", ["story:d"])
    assert again["bulk"]["counts"] == {"eligible": 1, "unchanged": 0, "rejected": 0}
    second, _ = _push(tmp_path, cfg, ["story:d"], first["revision"])
    assert second["state"]["order"][:2] == ["story:d", "story:c"]
    front = analyze_bulk_action(_graph(), cfg, tmp_path, "promote", ["story:d", "story:c"])
    assert front["bulk"]["counts"] == {"eligible": 0, "unchanged": 2, "rejected": 0}
    assert second["history"][-1]["event"] == {
        "action": "promote", "itemIds": ["story:d"],
        "priorRevision": 1, "resultingRevision": 2}


def test_bulk_defer_then_release_and_rejections(tmp_path):
    cfg = _config()
    analysis = analyze_bulk_action(
        _graph(), cfg, tmp_path, "promote", ["story:done", "story:b"])
    assert analysis["bulk"]["rejected"] == [{"item": "story:done", "reason": "already done"}]
    assert analysis["bulk"]["eligible"] == ["story:b"]
    _push(tmp_path, cfg, ["story:a"])
    deferred, _ = apply_bulk_action(
        _graph(), cfg, tmp_path, "defer", ["story:a"], expected_revision=1, rationale="later")
    assert deferred["state"] == {"promote": [], "defer": ["story:a"], "order": []}
    released, _ = apply_bulk_action(
        _graph(), cfg, tmp_path, "release", ["story:a"], expected_revision=2, rationale="now")
    assert released["state"] == {"promote": [], "defer": [], "order": []}
    for action in ("delete", None, ["promote"]):
        with pytest.raises(PlanningError):
            analyze_bulk_action(_graph(), cfg, tmp_path, action, ["story:a"])
    with pytest.raises(PlanningError):
        analyze_bulk_action(_graph(), cfg, tmp_path, "promote", [])


def test_a_stale_bulk_apply_leaves_the_overlay_untouched(tmp_path):
    cfg = _config()
    _push(tmp_path, cfg, ["story:b"])
    overlay = tmp_path / "vizzer/planning-overlay.json"
    before = overlay.read_bytes()
    with pytest.raises(StaleRevisionError):
        _push(tmp_path, cfg, ["story:c"], revision=0)
    assert overlay.read_bytes() == before


def test_bulk_routes_need_csrf_and_the_current_revision(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    config = repo / "vizzer/vizzer.toml"
    config.write_text(config.read_text() + "\n[priority]\nenabled = true\n\n[planning]\nenabled = true\n")
    assert main(["refresh", "--root", str(repo)]) == 0
    server = _make_serve_server(
        repo, _read_graph(repo), repo / "vizzer/views", 0, csrf_token="test-token")
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    host, port = server.server_address[:2]
    connection = http.client.HTTPConnection(host, port, timeout=10)
    guarded = {"Origin": f"http://{host}:{port}", "X-Vizzer-CSRF": "test-token"}
    ask = {"action": "promote", "itemIds": ["story:snap-to-grid"]}
    push = {**ask, "expectedRevision": 0, "rationale": "customer proof"}
    try:
        for route, body in (("bulk-analyze", ask), ("bulk-apply", push)):
            status, _ = _request(connection, "POST", f"/api/plan/{route}", body)
            assert status == 403, route
        status, analyzed = _request(connection, "POST", "/api/plan/bulk-analyze", ask, guarded)
        assert status == 200
        assert analyzed["analysis"]["bulk"]["eligible"] == ["story:snap-to-grid"]
        status, context = _request(connection, "GET", "/api/plan")
        assert (status, context["overlay"]["revision"]) == (200, 0), "analysis writes nothing"
        assert isinstance(context["ranks"], dict)
        status, applied = _request(connection, "POST", "/api/plan/bulk-apply", push, guarded)
        assert status == 200
        assert applied["overlay"]["state"]["order"] == ["story:snap-to-grid"]
        status, stale = _request(connection, "POST", "/api/plan/bulk-apply", push, guarded)
        assert status == 409
        assert "stale planning revision" in stale["error"]
        for bad in ({**push, "expectedRevision": True}, {**push, "action": "delete"},
                    {**push, "itemIds": "story:snap-to-grid"}):
            status, _ = _request(connection, "POST", "/api/plan/bulk-apply", bad, guarded)
            assert status == 400, bad
        live = Config.load(repo)
        assert read_overlay(live, repo, _read_graph(repo))[0]["revision"] == 1
    finally:
        connection.close()
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def test_bulk_planning_is_refused_when_priority_is_off(tmp_path):
    """Without ranks a push would record a revision that reorders nothing."""
    cfg = _config(priority=False)
    with pytest.raises(PlanningError, match="priority"):
        _push(tmp_path, cfg, ["story:a"])
    assert not (tmp_path / "vizzer/planning-overlay.json").exists()


def test_a_failed_view_refresh_restores_the_previous_plan(tmp_path, make_repo, monkeypatch):
    repo = make_repo(tmp_path, "mixed_proj")
    config = repo / "vizzer/vizzer.toml"
    config.write_text(config.read_text() + "\n[priority]\nenabled = true\n\n[planning]\nenabled = true\n")
    assert main(["refresh", "--root", str(repo)]) == 0
    server = _make_serve_server(
        repo, _read_graph(repo), repo / "vizzer/views", 0, csrf_token="test-token")
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    host, port = server.server_address[:2]
    connection = http.client.HTTPConnection(host, port, timeout=10)
    try:
        monkeypatch.setattr("vizzer.cli._refresh", lambda *args, **kwargs: 1)
        status, body = _request(connection, "POST", "/api/plan/bulk-apply", {
            "action": "promote", "itemIds": ["story:snap-to-grid"],
            "expectedRevision": 0, "rationale": "customer proof",
        }, {"Origin": f"http://{host}:{port}", "X-Vizzer-CSRF": "test-token"})
        assert (status, body["revision"]) == (500, 0)
        status, context = _request(connection, "GET", "/api/plan")
        assert context["overlay"]["state"] == {"promote": [], "defer": [], "order": []}
    finally:
        connection.close()
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


# A DOM-less page, "served": the bulk flow only talks to the engine over http.
ASYNC_RUNNER = r"""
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

const REDUCED = process.env.VIZZER_TEST_REDUCED_MOTION === '1';
const noop = () => {};
const drawLog = [];
function recordingContext() {
  return new Proxy({}, {
    get(_target, property) {
      if (property === 'measureText') return () => ({width: 0});
      if (typeof property !== 'string') return noop;
      return (...args) => {
        drawLog.push([property, ...args.map(v => typeof v === 'number' ? v.toFixed(3) : String(v))]);
      };
    },
    set() { return true; },
  });
}
const elements = new Map();
function element(id = '') {
  return {
    id, hidden: false, className: '', style: {setProperty: noop}, dataset: {},
    classList: new ClassList(), open: false, disabled: false, width: 0, height: 0,
    textContent: '', innerHTML: '', value: '',
    handlers: {}, addEventListener(type,handler){this.handlers[type]=handler;},
    appendChild: noop, append: noop, prepend: noop, remove: noop, insertBefore: noop, firstChild: null,
    replaceChildren: noop,
    cloneNode: () => element(),
    focus: noop, setPointerCapture: noop, releasePointerCapture: noop,
    hasPointerCapture: () => false, getContext: () => recordingContext(),
    getBoundingClientRect: () => ({left: 0, top: 0, width: 1280, height: 720}),
    attributes: {}, setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] ?? null; }, removeAttribute: noop, querySelector: () => element(),
    querySelectorAll: () => [],
  };
}
const document = {
  documentElement: element('html'), body: element('body'),
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, element(id));
    return elements.get(id);
  },
  createElement: () => element(), createElementNS: () => element(),
  querySelector: () => element(), querySelectorAll: () => [],
};
const context = {
  console, document, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  location: {hash: '', search: ''}, visualViewport: null,
  __now: 0, __drawLog: drawLog,
  performance: {now: () => context.__now},
  addEventListener: noop, requestAnimationFrame: noop,
  getComputedStyle: () => ({getPropertyValue: () => 'rgb(1, 2, 3)'}),
  matchMedia: query => ({matches: REDUCED && query.includes('reduced-motion')}),
  MutationObserver: class { observe() {} },
  sessionStorage: {getItem: () => null, setItem: noop},
};
context.window = context;

context.location.protocol = 'http:';
Object.assign(context, {setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  fetch: (...args) => context.__fetch ? context.__fetch(...args)
    : Promise.reject(new Error('no fetch in this fixture'))});
(async () => {
  vm.runInNewContext(fs.readFileSync(0, 'utf8'), context, {filename: 'constellation-inline.js'});
  const result = await context.__testPromise;
  process.stdout.write(JSON.stringify(result));
  process.exit(0);
})().catch(error => {
  process.stdout.write(JSON.stringify({error: `${error.name}: ${error.message}\n${error.stack}`}));
  process.exit(1);
});
"""

RAIL_DRIVER = r"""
;globalThis.__testPromise=(async function(){
  const out={};
  const n=(id,g,pr,extra={})=>Object.assign({id,t:id,g,pr},extra);
  // epic rank = best rank among NOT-yet-shipped stories + how many are ranked
  const mixed=[n('a','building',7),n('b','specced',3),n('c','shipped',1),n('d','specced',null)];
  out.mixed=railGroupRankInfo(mixed);
  out.shippedOnly=railGroupRankInfo([n('x','shipped',1),n('y','shipped',2)]);
  out.unrankedOnly=railGroupRankInfo([n('p','specced',null)]);
  out.single=railGroupRankInfo([n('q','specced',4)]).label;
  out.badges={
    ranked:railRankInfo(n('r','specced',2)),
    shipped:railRankInfo(n('s','shipped',2)),
    unranked:railRankInfo(n('u','specced',null)),
  };
  const list=[n('s1','shipped',1),n('u1','specced',null,{t:'zz'}),n('r9','specced',9),n('r2','specced',2)];
  out.storyOrder=list.slice().sort(railCompareStories).map(x=>x.id);
  const infos=[railGroupRankInfo([n('a','shipped',1)]),railGroupRankInfo([n('b','specced',5)]),
    railGroupRankInfo([n('c','specced',null)]),railGroupRankInfo([n('d','specced',2)])];
  out.groupOrder=infos.slice().sort(railCompareGroupInfo).map(i=>i.label);
  const ids=['a','b','c','d','e'];
  out.range={fwd:railRangeIds(ids,'b','d'),back:railRangeIds(ids,'d','b'),
    noAnchor:railRangeIds(ids,'zz','c'),noTarget:railRangeIds(ids,'a','zz')};
  out.why=railWhyRank(n('w','specced',3,{ps:900}));

  // ---- behaviour of the shared bulk flow, against a scripted engine ----
  const pool=DATA.nodes.map((node,i)=>i).filter(i=>{const node=DATA.nodes[i];
    return node.id&&!node.foundation&&(node.role||'delivery')==='delivery'&&visible(node);});
  const [a,b,c]=pool, idOf=i=>DATA.nodes[i].id;
  const calls=[]; let next={};
  const reply=(status,body)=>({ok:status<300,status,json:async()=>body});
  const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
  const planBody=revision=>({renderId:RENDER_ID,csrfToken:'t',
    overlay:{revision,author:'owner',updatedAt:'now',rationale:'r',state:{promote:[idOf(a)],defer:[],order:[idOf(a)]}},
    ranks:{[idOf(a)]:{rank:1,score:9,why:'w',targetDependents:2}}});
  globalThis.__fetch=(url)=>{
    const key=url.includes('bulk-analyze')?'analyze':url.includes('bulk-apply')?'apply':url==='/api/plan'?'plan':'other';
    calls.push(key);
    return next[key]?next[key]():Promise.reject(new Error('unscripted '+url));
  };
  const count=key=>calls.filter(value=>value===key).length;
  const analysisOf=eligible=>reply(200,{analysis:{baseRevision:5,bulk:{counts:{eligible,unchanged:0,rejected:0},rejected:[]}}});
  const select=indexes=>{clearBulkSelection();clearBulkSelection();addBulkSelection(indexes);clearTimeout(bulkAnalyzeTimer);};
  planContext={csrfToken:'t',overlay:{revision:5,state:{promote:[],defer:[],order:[]}}};

  // one request at a time: Apply and Analyze are refused while one is in flight
  select([a,b]);
  let gate=deferred(); next.analyze=()=>gate.promise;
  let pending=runBulkAnalyze();
  out.busy={duringAnalyze:bulkBusy};
  await runBulkApply();
  out.busy.applyRefusedDuringAnalyze=count('apply')===0;
  gate.resolve(analysisOf(2)); await pending;
  out.busy.afterAnalyze=bulkBusy; out.busy.analysed=Boolean(bulkAnalysis);
  gate=deferred(); next.apply=()=>gate.promise;
  pending=runBulkApply();
  out.busy.duringApply=bulkBusy;
  await runBulkApply(); await runBulkAnalyze();
  out.busy.oneApply=count('apply')===1; out.busy.noAnalyzeDuringApply=count('analyze')===1;

  // apply succeeded, rank refresh failed: selection kept, message, no stale revision
  DATA.nodes[c].pr=77;
  next.plan=async()=>reply(500,{error:'graph could not be built'});
  gate.resolve(reply(200,{overlay:{revision:6,state:{promote:[idOf(a)],defer:[],order:[idOf(a)]}}}));
  await pending;
  out.refreshFail={selectionKept:bulkSelection.size,error:bulkError,revision:planContext.overlay.revision,
    retryOffered:bulkResultMarkup().includes('data-bulk-retry'),busy:bulkBusy};
  next.plan=async()=>reply(200,planBody(6));
  await finishBulkApply(); clearTimeout(bulkAnalyzeTimer);
  // ranks: a story the engine no longer reports loses its rank; plan keys replaced
  out.refreshed={selection:bulkSelection.size,error:bulkError,rankA:DATA.nodes[a].pr,
    staleRankCleared:DATA.nodes[c].pr===null,order:ACCEPTED_PLAN.order.slice(),revision:ACCEPTED_PLAN.revision,
    dependents:DATA.nodes[a].pu};

  // stale revision on Apply: refetch the plan, keep the selection, ask to re-analyze
  select([a]);
  next.analyze=async()=>analysisOf(1); await runBulkAnalyze();
  next.apply=async()=>reply(409,{error:'stale planning revision 6; current is 9'});
  next.plan=async()=>reply(200,planBody(9));
  await runBulkApply();
  out.stale={error:bulkError,revision:planContext.overlay.revision,analysis:bulkAnalysis,busy:bulkBusy,
    selection:bulkSelection.size};
  await runBulkAnalyze();
  out.stale.canReanalyze=Boolean(bulkAnalysis)&&bulkError==='';

  // a result arriving updates the bar in place: the skeleton is not rebuilt
  const host=document.getElementById('bulkplan');
  host.innerHTML='SENTINEL';
  bulkAnalysis=null; renderBulkPopover(); next.analyze=async()=>analysisOf(1); await runBulkAnalyze();
  out.skeletonKept=host.innerHTML==='SENTINEL';

  // right-click on a row outside the selection leaves the selection alone
  select([a,b]); next.analyze=async()=>analysisOf(1);
  startBulkPush([c]); clearTimeout(bulkAnalyzeTimer);
  out.override={targets:bulkSelectionIds(),selection:bulkSelection.size};
  clearBulkSelection(); clearTimeout(bulkAnalyzeTimer);
  out.override.afterClose={targets:bulkSelectionIds().length,selection:bulkSelection.size};
  startBulkPush([a,b]); clearTimeout(bulkAnalyzeTimer);
  out.override.selectionRowUsesSelection=bulkOverride===null;

  // one definition of visible; filters/search drop hidden stories from the selection
  out.visible=railVisibleIds([{id:idOf(a),shown:true},{id:idOf(b),shown:true},{id:idOf(c),shown:false}],
    index=>index!==b);
  select([a,b]);
  searchMatches[b]=false; applyViewState(); clearTimeout(bulkAnalyzeTimer);
  out.prune={hasA:bulkSelection.has(a),hasB:bulkSelection.has(b),targets:bulkSelectionIds().length};
  searchMatches[b]=true;

  // selection changes while the post-apply rank refresh is in flight: only the
  // submitted ids leave the selection; later picks stay and need a fresh analysis.
  select([a,b]); next.analyze=async()=>analysisOf(2); await runBulkAnalyze();
  next.apply=async()=>reply(200,{overlay:{revision:7,state:{promote:[],defer:[],order:[]}}});
  let planGate=deferred(); next.plan=()=>planGate.promise;
  pending=runBulkApply(); await Promise.resolve(); await Promise.resolve();
  toggleBulkSelection(c); toggleBulkSelection(b); clearTimeout(bulkAnalyzeTimer);
  planGate.resolve(reply(200,planBody(7))); await pending; clearTimeout(bulkAnalyzeTimer);
  out.midRefresh={ids:[...bulkSelection].map(idOf),keepsC:bulkSelection.has(c),analysis:bulkAnalysis,
    barOpen:Boolean(document.getElementById('bulkplan')),applyEnabled:document.querySelector('[data-bulk-apply]')?.disabled};
  // The refresh fails while the person edits the selection, then the retry succeeds:
  // the submitted ids (not the current ones) are removed.
  clearBulkSelection(); clearBulkSelection(); select([a,b]); next.analyze=async()=>analysisOf(2); await runBulkAnalyze();
  planGate=deferred(); next.plan=()=>planGate.promise;
  pending=runBulkApply(); await Promise.resolve(); await Promise.resolve();
  toggleBulkSelection(c); clearTimeout(bulkAnalyzeTimer);
  planGate.resolve(reply(500,{error:'down'})); await pending; clearTimeout(bulkAnalyzeTimer);
  out.retryAfterEdit={offered:bulkResultMarkup().includes('data-bulk-retry'),error:bulkError,kept:bulkSelection.size};
  next.plan=async()=>reply(200,planBody(7)); await finishBulkApply(); clearTimeout(bulkAnalyzeTimer);
  out.retryAfterEdit.ids=[...bulkSelection].map(idOf);

  // edits during the bulk-apply POST itself (checkboxes stay active): ids are
  // snapshotted before the request, so a story picked meanwhile is never cleared.
  const applyBody=reply(200,{overlay:{revision:8,state:{promote:[],defer:[],order:[]}}});
  clearBulkSelection(); clearBulkSelection(); select([a]); next.analyze=async()=>analysisOf(1); await runBulkAnalyze();
  let postGate=deferred(); next.apply=()=>postGate.promise; next.plan=async()=>reply(200,planBody(8));
  pending=runBulkApply(); await Promise.resolve();
  toggleBulkSelection(b); clearTimeout(bulkAnalyzeTimer);
  postGate.resolve(applyBody); await pending; clearTimeout(bulkAnalyzeTimer);
  out.addDuringPost=[...bulkSelection].map(idOf);
  // Menu apply for [c] while a/b are selected; a checkbox toggle during the POST
  // nulls the override. The selection must lose nothing, a still-open different
  // menu override must survive.
  clearBulkSelection(); clearBulkSelection(); select([a,b]); next.analyze=async()=>analysisOf(1);
  startBulkPush([c]); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); clearTimeout(bulkAnalyzeTimer);
  postGate=deferred(); next.apply=()=>postGate.promise;
  pending=runBulkApply(); await Promise.resolve();
  toggleBulkSelection(c); clearTimeout(bulkAnalyzeTimer);
  postGate.resolve(applyBody); await pending; clearTimeout(bulkAnalyzeTimer);
  out.menuThenToggle=[...bulkSelection].map(idOf).sort();
  out.menuThenToggleExpected=[a,b,c].map(idOf).sort();
  clearBulkSelection(); clearBulkSelection(); select([a]); startBulkPush([b]);
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); clearTimeout(bulkAnalyzeTimer);
  postGate=deferred(); next.apply=()=>postGate.promise;
  pending=runBulkApply(); await Promise.resolve();
  startBulkPush([c]); clearTimeout(bulkAnalyzeTimer);
  postGate.resolve(applyBody); await pending; clearTimeout(bulkAnalyzeTimer);
  out.otherOverride={targets:bulkSelectionIds(),isC:bulkOverride&&bulkOverride.length===1&&bulkOverride[0]===c,selection:bulkSelection.size};

  // an applied menu action closes its own bar, even though the rank refresh
  // re-runs the visibility filter over it
  clearBulkSelection(); clearBulkSelection(); startBulkPush([b]);
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); clearTimeout(bulkAnalyzeTimer);
  next.apply=async()=>applyBody; next.plan=async()=>{applyViewState();return reply(200,planBody(8));};
  await runBulkApply(); clearTimeout(bulkAnalyzeTimer);
  out.menuCloses=bulkActiveIndexes().length;

  // what each served state lets the page show
  const servedRow=()=>{const kids=[];railMountStory({appendChild:x=>kids.push(x)},'BUTTON',DATA.nodes[a]);return kids;};
  out.canPlan=railCanPlan();
  out.mounted=servedRow()[0]!=='BUTTON';
  const savedRanks=DATA.nodes.map(node=>node.pr);
  ACCEPTED_PLAN.enabled=false;DATA.nodes.forEach(node=>{node.pr=null;});railPriorityBeforeRender();
  out.disabled={canPlan:railCanPlan(),mode:railSortMode(),plain:servedRow()[0]==='BUTTON'};
  ACCEPTED_PLAN.enabled=true;DATA.nodes.forEach((node,i)=>{node.pr=savedRanks[i];});railPriorityBeforeRender();
  ACCEPTED_PLAN.ranked=false;out.unranked={canPlan:railCanPlan(),plain:servedRow()[0]==='BUTTON'};ACCEPTED_PLAN.ranked=true;
  out.modeWhenRanksReturn=railSortMode();

  // rank info is computed once per rail render
  const group=(DATA.groups||[]).find(value=>value.parent);
  const first=railGroupInfoFor(group);
  out.cache={reused:railGroupInfoFor(group)===first};
  railPriorityBeforeRender();
  out.cache.clearedPerRender=railGroupInfoFor(group)!==first;
  clearBulkSelection(); clearBulkSelection(); clearTimeout(bulkAnalyzeTimer);
  return out;
})();
"""


def _page(tmp_path, cfg):
    graph = _graph()
    apply_priorities(graph, cfg, tmp_path)
    return render_all(graph, cfg, tmp_path, only={"constellation"})["constellation.html"]


@pytest.fixture(scope="class")
def rail_outcomes(request, tmp_path_factory):
    node = shutil.which("node")
    assert node is not None, "Node is required to execute the rendered constellation"
    html = _page(tmp_path_factory.mktemp("rail"), _config())
    scripts = re.findall(r"<script>\s*(.*?)</script>", html, flags=re.DOTALL)
    run = subprocess.run(
        [node, "-e", ASYNC_RUNNER], input="\n".join(scripts) + RAIL_DRIVER,
        text=True, capture_output=True, timeout=60, check=False)
    assert run.returncode == 0, run.stdout + run.stderr
    # Served-mode boot logs its failed fixture fetches; the result is the last line.
    request.cls.out = json.loads(run.stdout.strip().splitlines()[-1])


@pytest.mark.usefixtures("rail_outcomes")
class TestStoryListPage(unittest.TestCase):
    maxDiff = None

    def test_epic_rank_is_the_best_unshipped_rank_with_the_ranked_count(self):
        mixed = self.out["mixed"]
        self.assertEqual((mixed["kind"], mixed["best"], mixed["ranked"]), ("ranked", 3, 2))
        self.assertEqual(mixed["label"], "#3 · 2 stories ranked")
        self.assertEqual(self.out["single"], "#4 · 1 story ranked")

    def test_shipped_only_epic_is_labelled_not_numbered(self):
        self.assertEqual(self.out["shippedOnly"]["label"], "shipped")
        self.assertIsNone(self.out["shippedOnly"]["best"])
        self.assertEqual(self.out["unrankedOnly"]["label"], "unranked")

    def test_story_badges_and_sort_order(self):
        badges = self.out["badges"]
        self.assertEqual(badges["ranked"]["label"], "#2")
        self.assertEqual(badges["shipped"]["label"], "shipped")
        self.assertEqual(badges["unranked"]["label"], "unranked")
        self.assertEqual(self.out["storyOrder"], ["r2", "r9", "u1", "s1"])
        self.assertEqual(self.out["groupOrder"],
                         ["#2 · 1 story ranked", "#5 · 1 story ranked", "unranked", "shipped"])

    def test_range_select_and_why_line(self):
        self.assertEqual(self.out["range"]["fwd"], ["b", "c", "d"])
        self.assertEqual(self.out["range"]["back"], ["b", "c", "d"])
        self.assertEqual(self.out["range"]["noAnchor"], ["c"])
        self.assertEqual(self.out["range"]["noTarget"], [])
        self.assertIn("engine score 900", self.out["why"])

    def test_hidden_stories_leave_the_selection_and_visible_has_one_definition(self):
        # a displayed row that fails the filter, and a passing row in
        # a closed accordion, are both not "visible".
        self.assertEqual(len(self.out["visible"]), 1)
        self.assertEqual(self.out["prune"], {"hasA": True, "hasB": False, "targets": 1})

    def test_a_result_updates_the_bar_without_rebuilding_it(self):
        # rebuilding the bar's markup is what dropped focus and caret.
        self.assertTrue(self.out["skeletonKept"])

    def test_stale_revision_refetches_the_plan_and_asks_to_reanalyze(self):
        stale = self.out["stale"]
        self.assertEqual(stale["error"], "The plan changed elsewhere; re-analyze.")
        self.assertEqual(stale["revision"], 9)
        self.assertIsNone(stale["analysis"])
        self.assertEqual((stale["busy"], stale["selection"]), ("", 1))
        self.assertTrue(stale["canReanalyze"])

    def test_refresh_failure_after_apply_keeps_the_selection_and_says_so(self):
        failed = self.out["refreshFail"]
        self.assertEqual(failed["selectionKept"], 2)
        self.assertIn("Applied as revision 6", failed["error"])
        self.assertEqual(failed["revision"], 6, "no stale revision left in planContext")
        self.assertTrue(failed["retryOffered"])
        self.assertEqual(failed["busy"], "")
        done = self.out["refreshed"]
        self.assertEqual((done["selection"], done["error"], done["rankA"]), (0, "", 1))
        self.assertTrue(done["staleRankCleared"], "absent story loses its rank")
        self.assertEqual((len(done["order"]), done["revision"], done["dependents"]), (1, 6, 2))

    def test_selection_made_during_the_rank_refresh_survives_and_retry_removes_submitted_ids(self):
        mid = self.out["midRefresh"]
        self.assertEqual(len(mid["ids"]), 1, "only the story picked during the wait stays selected")
        self.assertTrue(mid["keepsC"])
        self.assertIsNone(mid["analysis"] if mid["analysis"] is None else mid["analysis"].get("bulk"))
        self.assertTrue(mid["barOpen"])
        retry = self.out["retryAfterEdit"]
        self.assertTrue(retry["offered"])
        self.assertEqual(len(retry["ids"]), 1, "retry removes the submitted ids only")

    def test_edits_during_the_apply_post_never_clear_unsubmitted_stories(self):
        self.assertEqual(len(self.out["addDuringPost"]), 1, "B picked during the POST stays selected")
        self.assertEqual(self.out["menuThenToggle"], self.out["menuThenToggleExpected"],
                         "a menu apply never deletes from the real selection")
        other = self.out["otherOverride"]
        self.assertTrue(other["isC"], "a different menu override opened during the wait survives")
        self.assertEqual(other["selection"], 1)

    def test_requests_in_flight_block_a_second_submit(self):
        busy = self.out["busy"]
        self.assertEqual((busy["duringAnalyze"], busy["afterAnalyze"], busy["duringApply"]),
                         ("analyze", "", "apply"))
        for key in ("applyRefusedDuringAnalyze", "analysed", "oneApply", "noAnalyzeDuringApply"):
            self.assertTrue(busy[key], key)

    def test_menu_action_outside_the_selection_keeps_the_selection(self):
        override = self.out["override"]
        self.assertEqual((len(override["targets"]), override["selection"]), (1, 2))
        self.assertEqual(override["afterClose"], {"targets": 2, "selection": 2})
        self.assertTrue(override["selectionRowUsesSelection"])

    def test_an_applied_menu_action_closes_its_bar(self):
        self.assertEqual(self.out["menuCloses"], 0)

    def test_group_rank_info_is_computed_once_per_render(self):
        self.assertEqual(self.out["cache"], {"reused": True, "clearedPerRender": True})

    def test_a_disabled_plan_shows_no_ranks_boxes_or_sort(self):
        self.assertTrue(self.out["canPlan"])
        self.assertTrue(self.out["mounted"])
        self.assertFalse(self.out["unranked"]["canPlan"], "planning alone has no order to change")
        self.assertEqual(self.out["disabled"],
                         {"canPlan": False, "mode": "default", "plain": True})
        self.assertEqual(self.out["modeWhenRanksReturn"], "priority")

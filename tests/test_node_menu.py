"""Right-click menu on a map node, driven through the rendered constellation."""
from __future__ import annotations

import json
import re
import shutil
import subprocess

from vizzer.config import Config, DEFAULTS, deep_merge
from vizzer.model import Graph, Group, Item
from vizzer.priority import apply_priorities
from vizzer.render import render_all

from test_rail_priority import ASYNC_RUNNER
from constellation_scripts import readable_page

DRIVER = r"""
;globalThis.__testPromise=(async function(){
  const out={},at=id=>nodeById.get('story:'+id);
  project();
  // Keep targets apart: hit testing is covered elsewhere, the menu is not.
  const place=()=>P.forEach((p,i)=>{p.on=true;p.x=300+i*90;p.y=300;});
  const fire=(type,x,y,extra={})=>{const event={clientX:x,clientY:y,button:2,ctrlKey:false,pointerId:1,
    prevented:false,preventDefault(){this.prevented=true;},...extra};cv.handlers[type](event);return event;};
  const open=id=>{place();return fire('contextmenu',P[at(id)].x,P[at(id)].y);};
  const menu=()=>window.VizzerReact.regions.nodemenu;
  const labels=()=>nodeMenu?menu().model.items.map(b=>b.label+(b.disabled?' [off]':'')):null;
  const click=text=>menu().actions.choose(menu().model.items.findIndex(b=>b.label.startsWith(text)));

  place();
  fire('pointerdown',P[at('c')].x,300);fire('pointerup',P[at('c')].x,300);
  out.secondaryPressOpens=sel;
  out.prevented=open('c').prevented;
  out.labels=labels();
  // macOS Ctrl-click: a primary press, the menu, then the release.
  fire('pointerdown',P[at('c')].x,300,{button:0,ctrlKey:true});open('c');
  fire('pointerup',P[at('c')].x,300,{button:0,ctrlKey:true});
  out.ctrlClickOpens=sel;out.ctrlClickDragging=pointerDown;

  closeNodeMenu();
  out.emptyPrevented=fire('contextmenu',5000,5000).prevented;out.emptyMenu=nodeMenu;

  // The chain crosses a filtered-out story and comes back hidden on exit.
  filt.shipped=false;
  const shown=()=>DATA.nodes.filter(canvasVisible).map(n=>n.id).sort();
  out.before=shown();
  open('c');click('Show all dependencies');
  out.during=shown();out.selected=sel===at('c');
  out.chainListed=window.VizzerReact.model.dependencies.some(group=>group.label==='all hard dependencies');
  out.listUntouched=!visible(DATA.nodes[at('a')]);
  out.exitShown=dependencyExit.hidden===false;
  dependencyExit.handlers.click();
  out.after=shown();out.exitHidden=dependencyExit.hidden;
  open('c');click('Show all dependencies');dismissDossier();out.afterClose=shown();
  open('c');click('Show all dependencies');openNode(at('d'));out.afterOther=shown();
  filt.shipped=true;
  // Leaving the chain returns the exact framing it replaced, also through a second chain.
  const camera=()=>JSON.stringify([ct,zoom,panX,panY]);
  open('b');click('Zoom to story');const framed=camera();
  open('c');click('Show all dependencies');out.chainReframed=camera()!==framed;
  open('d');click('Show all dependencies');dependencyExit.handlers.click();out.exitCamera=camera()===framed;
  open('c');click('Show all dependencies');openNode(at('e'));out.otherCamera=camera()===framed;
  // An unsaved answer keeps the chain it was opened from.
  open('c');click('Show all dependencies');const chain=camera();
  questionEditor={};open('d');click('Show all dependencies');
  out.chainKept=[dependencyFocus?.root===at('c'),dependencyExit.hidden,camera()===chain];
  questionEditor=null;dependencyExit.handlers.click();
  // The open story may sit beneath its own panel; the keyboard still reaches it.
  openNode(at('c'));place();P[at('c')].on=false;document.activeElement=cv;
  onNodeMenuKey({key:'F10',shiftKey:true,preventDefault(){}});
  out.keyboard=nodeMenu?.host.attributes['aria-label'];closeNodeMenu();

  open('c');click('Push to top');clearTimeout(bulkAnalyzeTimer);
  out.pushed=bulkSelectionIds();
  clearBulkSelection();clearBulkSelection();addBulkSelection([at('c'),at('d')]);clearTimeout(bulkAnalyzeTimer);
  open('c');out.multi=labels()[0];closeNodeMenu();
  clearBulkSelection();clearBulkSelection();clearTimeout(bulkAnalyzeTimer);

  open('b');out.ranked=labels()[3];click('Zoom to story');
  out.zoomed={sel:sel===at('b'),target:[ct.x,ct.y,ct.z].map(v=>Math.round(v*1e6)),
    node:['x','y','z'].map(k=>Math.round(DATA.nodes[at('b')][k]*1e6)),zoom};
  // An unsaved answer keeps its story: the menu may not navigate away from it.
  questionEditor={};open('d');click('Show all dependencies');
  out.guarded={sel:sel===at('b'),focus:dependencyFocus};questionEditor=null;

  ACCEPTED_PLAN.enabled=false;open('c');out.planningOff=labels();
  return out;
})();
"""


def test_map_menu_targets_one_story_and_reveals_its_whole_dependency_chain(tmp_path):
    cfg = Config(data=deep_merge(DEFAULTS, {
        "priority": {"enabled": True, "limit": 20, "target_items": [f"story:{name}" for name in "bcde"]},
        "planning": {"enabled": True, "overlay_path": "vizzer/planning-overlay.json"},
    }))
    epic = {"group": "epic:tools", "release": "R1"}
    graph = Graph(
        items=[Item(id="story:a", title="A", status="shipped", **epic),
               Item(id="story:b", title="B", status="ready", deps=["story:a"], **epic),
               Item(id="story:c", title="C", status="ready", deps=["story:b"], **epic),
               Item(id="story:d", title="D", status="ready", deps=["story:c"], **epic),
               Item(id="story:e", title="E", status="ready", **epic)],
        groups=[Group(id="capability:canvas", title="Canvas", kind="capability"),
                Group(id="epic:tools", title="Tools", kind="epic", parent="capability:canvas")])
    apply_priorities(graph, cfg, tmp_path)
    html = render_all(graph, cfg, tmp_path, only={"constellation"})["constellation.html"]
    node = shutil.which("node")
    assert node is not None, "Node is required to execute the rendered constellation"
    scripts = re.findall(r"<script>\s*(.*?)</script>", readable_page(html), flags=re.DOTALL)
    react_stub = "window.VizzerReact={renderPanel(model,actions){this.model=model;this.actions=actions;},clearPanel(){},renderRegion(name,model,actions){(this.regions??={})[name]={model,actions};},renderView(){},clear(){}};"
    run = subprocess.run([node, "-e", ASYNC_RUNNER], input=react_stub + "\n".join(scripts) + DRIVER,
                         text=True, capture_output=True, timeout=60, check=False)
    assert run.returncode == 0, run.stdout + run.stderr
    out = json.loads(run.stdout.strip().splitlines()[-1])

    assert out["secondaryPressOpens"] == -1, "a right press must not also open the story"
    assert (out["ctrlClickOpens"], out["ctrlClickDragging"]) == (-1, False)
    assert out["prevented"] is True
    assert out["labels"][0] == "Push to top"
    assert out["labels"][1:3] == ["Zoom to story", "Zoom to parent · Tools"]
    assert out["labels"][3] == "Priority · change queue", "waiting on B, so unranked"
    assert out["ranked"].startswith("Priority #")
    assert out["labels"][4] == "Show all dependencies (2)"
    assert (out["emptyPrevented"], out["emptyMenu"]) == (False, None)

    assert "story:a" not in out["before"]
    assert out["during"] == sorted(out["before"] + ["story:a"])
    assert out["selected"] and out["chainListed"] and out["exitShown"]
    assert out["listUntouched"], "the chain is a map view; lists keep their filter"
    assert out["after"] == out["afterClose"] == out["afterOther"] == out["before"]
    assert out["exitHidden"] is True
    assert out["chainReframed"] and out["exitCamera"] and out["otherCamera"]
    assert out["chainKept"] == [True, False, True]
    assert out["keyboard"] == "Story actions: C"

    assert out["pushed"] == ["story:c"]
    assert out["multi"] == "Push 2 selected to top"
    assert out["zoomed"]["sel"] and out["zoomed"]["target"] == out["zoomed"]["node"]
    assert 2.4 <= out["zoomed"]["zoom"] <= 3.4
    assert out["guarded"] == {"sel": True, "focus": None}
    assert not any("Push" in label or "Priority" in label for label in out["planningOff"])

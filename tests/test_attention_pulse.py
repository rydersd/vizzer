"""Icons that wait for the owner glow, and now and then a glint flares behind them.

Story: product-spec/stories/attention-pulse.md

The rendered page runs in the DOM-less Node harness with a clock, frame queue
and timer queue the test turns by hand, and canvases that log what is drawn.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest

from test_question_navigation import _RUNNER, _graph
from vizzer.config import Config, DEFAULTS
from vizzer.render import render_all
from constellation_scripts import readable_page

RUNNER = _RUNNER.replace("getContext: () => canvasContext", """getContext() {
      return this.context || (this.context = new Proxy({calls: []}, {
        get(target, property) {
          if (property === 'calls') return target.calls;
          if (property === 'measureText') return () => ({width: 0});
          return (...values) => {
            target.calls.push([property, ...values.map(value => typeof value === 'number' ? value : String(value))]);
            return {addColorStop: noop};
          };
        },
        set(target, property, value) {
          if (property === 'calls') target.calls = value; else target.calls.push([property, String(value)]);
          return true;
        },
      }));
    }""")
assert RUNNER != _RUNNER

DRIVER = r"""
;globalThis.__testResult=(()=>{
  let clock=1000;const frames=[],timers=new Map();let timerId=0;
  performance.now=()=>clock;
  requestAnimationFrame=run=>{frames.push(run);return frames.length;};
  setTimeout=(run,delay)=>{timers.set(++timerId,{run,at:clock+(delay||0)});return timerId;};
  clearTimeout=id=>timers.delete(id);
  // One display frame: due timers first, then the frames asked for so far.
  const turn=(ms=16)=>{clock+=ms;
    for(const [id,timer] of [...timers])if(timer.at<=clock){timers.delete(id);timer.run();}
    for(const run of frames.splice(0))run(clock);};
  const byId=id=>DATA.nodes.findIndex(node=>node.id===id);
  const [a,b,c,d]=['a','b','c','d'].map(slug=>byId('story:'+slug));
  const place=()=>DATA.nodes.forEach((n,i)=>Object.assign(P[i],
    {x:500+i*60,y:300,s:8,d:1,on:true,distant:false,behind:false}));
  const paint=()=>{place();draw();};
  const marked=()=>[...attentionMarks.keys()].filter(key=>key!=='count').map(i=>DATA.nodes[i].t).sort();
  const glint=()=>{for(const mark of attentionMarks.values())mark.next=clock;stepAttention();};
  const lit=()=>[...attentionMarks.values()].filter(mark=>mark.drawn).length;
  const canvasOf=i=>attentionMarks.get(i).canvas.getContext('2d');
  for(const key of [...attentionMarks.keys()])dropAttention(key);
  attentionTimer=attentionFrame=0;frames.length=0;timers.clear();
  updateVisibleCounts();paint();
  const out={};
  SCENARIO
  return out;
})();
"""


def _run(scenario, reduced=False):
    runner = RUNNER
    if reduced:
        runner = runner.replace("matches: false", "matches: true")
    with tempfile.TemporaryDirectory() as root:
        html = render_all(_graph(), Config(data=DEFAULTS), Path(root),
                          only={"constellation"})["constellation.html"]
    source = "\n".join(re.findall(r"<script>\s*(.*?)</script>", readable_page(html), flags=re.DOTALL))
    proc = subprocess.run([shutil.which("node") or "node", "-e", runner],
                          input=source + DRIVER.replace("SCENARIO", scenario),
                          text=True, capture_output=True, timeout=60)
    assert proc.returncode == 0, proc.stdout + proc.stderr
    return json.loads(proc.stdout), html


def test_every_open_question_twinkles_and_nothing_else_does():
    out, _ = _run(r"""
      out.open=marked();out.count=attentionMarks.has('count');glint();turn(60);out.lit=lit();
      const focus=depthOfField;depthOfField=()=>{};  // it decides distance itself
      place();P[a].distant=true;draw();out.distant=marked();depthOfField=focus;
      place();P[a].on=false;draw();out.filtered=marked();
      place();P[a].x=-500;draw();out.offscreen=marked();
      searchTerms=['b'];searchMatches=DATA.nodes.map((_,i)=>i===b);paint();out.searched=marked();
    """)
    assert out["open"] == ["A", "B", "C"]
    assert out["count"] is True
    assert out["lit"] == 4
    assert out["distant"] == out["filtered"] == out["offscreen"] == ["B", "C"]
    assert out["searched"] == ["B"]


def test_the_count_mark_sits_on_its_sign_and_survives_a_new_label():
    out, _ = _run(r"""
      const mark=attentionMarks.get('count'),label={};let added=0;
      const questionFilter=document.getElementById('questionfilter');
      // Padding 8 and border 1, then the sign, a 5 px margin and the label at 24.
      questionFilter.getBoundingClientRect=()=>({left:100,top:50,width:200,height:20});
      questionFilter.appendChild=child=>{added++;child.parentNode=questionFilter;};
      questionFilter.firstChild=label;
      document.createRange=()=>({selectNodeContents(){},getBoundingClientRect:()=>({left:124})});
      getComputedStyle=(_,part)=>part?{marginRight:'5px',fontSize:'13px'}:
        {paddingLeft:'8px',borderLeftWidth:'1px',letterSpacing:'0px'};
      mark.root.parentNode=null;  // what setting the label does to it
      updateVisibleCounts();
      out.added=added;out.same=attentionMarks.get('count')===mark;out.at=[mark.x,mark.y];out.r=mark.r;
      updateVisibleCounts();out.again=added;
    """)
    assert out == {"added": 1, "same": True, "at": [13, 9], "r": 4.5, "again": 1}


def test_glow_and_glint_stay_behind_the_icons_and_the_mark_never_changes():
    out, html = _run(r"""
      nodeCtx.calls=[];paint();out.before=nodeCtx.calls;
      canvasOf(a).calls=[];glint();turn(60);out.glint=canvasOf(a).calls.length;
      nodeCtx.calls=[];clock=1000;paint();out.during=nodeCtx.calls;
      const mark=attentionMarks.get(a);
      out.edge=nodeRadius(a);out.glow=parseFloat(/width:([\d.]+)px/.exec(mark.glow.style.cssText)[1])/2;
      out.points=mark.points.length;out.length=mark.until-mark.start;out.rest=mark.next-mark.until;
    """)
    layers = (Path(__file__).parents[1] / "web/src/views/constellation/map-stage.tsx").read_text(encoding="utf-8")
    assert layers.index('id="bgcv"') < layers.index('id="attention"') < layers.index('id="cv"')
    assert html.count('id="vizzer-react-stage"') == 1
    assert re.search(r"#attention\{[^}]*pointer-events:none", html)
    assert out["glint"] > 0
    assert out["before"] == out["during"]
    assert out["glow"] == pytest.approx(out["edge"] * 4 / 3, abs=0.7)
    assert 11 <= out["points"] <= 16
    assert 420 <= out["length"] <= 800
    assert 900 <= out["rest"] <= 4700


def test_points_are_edged_in_the_question_colour_on_a_light_page():
    out, _ = _run(r"""
      const was=RGB.bg;
      const fills=bg=>{RGB.bg=bg;canvasOf(a).calls=[];glint();turn(60);
        return canvasOf(a).calls.filter(call=>call[0]==='fillStyle').map(call=>call[1]).slice(0,2);};
      out.light=fills([250,250,248]);out.dark=fills([12,14,20]);out.owner=String(C.owner);RGB.bg=was;
    """)
    assert out["owner"] != "#fff"
    assert out["light"] == [out["owner"], "#fff"]
    assert out["dark"] == ["#fff", "#fff"]


def test_twinkle_stops_when_answered_or_open_in_the_panel():
    out, _ = _run(r"""
      sel=a;paint();out.opened=marked();
      sel=-1;DATA.nodes[a].oq=[];paint();out.answered=marked();
      DATA.nodes.forEach(node=>{node.oq=[];});updateVisibleCounts();paint();
      out.none=[...attentionMarks.keys()];
      frames.length=0;timers.clear();attentionTimer=attentionFrame=0;scheduleAttention();out.work=frames.length+timers.size;
    """)
    assert "A" not in out["opened"]
    assert out["answered"] == ["B", "C"]
    assert out["none"] == []
    assert out["work"] == 0


def test_reduced_motion_keeps_a_still_mark():
    out, _ = _run(r"""
      out.marks=marked();frames.length=0;timers.clear();attentionTimer=attentionFrame=0;
      paint();out.work=frames.length+timers.size;glint();turn(60);out.lit=lit();
    """, reduced=True)
    assert out == {"marks": ["A", "B", "C"], "work": 0, "lit": 0}


def test_click_area_does_not_change_during_a_glint():
    out, _ = _run(r"""
      const scan=()=>{const hits=[];for(let x=460;x<720;x+=3)for(let y=270;y<=330;y+=3){
        updatePointerState(x,y);hits.push(hover);}return hits;};
      out.before=scan();glint();turn(60);out.lit=lit();place();out.during=scan();
    """)
    assert out["lit"] == 4
    assert len(set(out["before"])) == 5  # each of the four stories, and none
    assert out["before"] == out["during"]


def test_idle_repaint_rate_is_unchanged():
    out, _ = _run(r"""
      const count=(seconds)=>{let maps=0,glints=0;const map=draw;
        const step=stepAttention;draw=()=>{maps++;map();};stepAttention=()=>{glints++;step();};
        for(let t=0;t<seconds*1000;t+=16)turn(16);
        draw=map;stepAttention=step;return {maps,glints};};
      lastInteractionAt=-1e9;pointerDown=false;vx=vy=0;ct={...cc};frame();
      out.busy=count(10);
      for(const mark of attentionMarks.values()){mark.until=0;mark.next=clock+60000;}
      turn();out.resting=count(5);
      document.hidden=true;for(const mark of attentionMarks.values())mark.next=clock;
      turn();out.hidden=count(5);out.drawn=lit();
      document.hidden=false;scheduleAttention();out.again=count(5);
    """)
    # Eight map repaints a second at most, glinting or not.
    assert out["busy"]["maps"] <= 81 and out["busy"]["glints"] > 0
    assert out["resting"]["maps"] <= 41
    # Between glints it only wakes twice a second to look for the next one.
    assert out["resting"]["glints"] <= 11
    assert out["hidden"]["glints"] == 0
    assert out["again"]["glints"] > 0

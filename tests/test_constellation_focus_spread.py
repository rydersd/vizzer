"""A focused cluster eases its stories apart and other capabilities make way."""
from __future__ import annotations

import json
import shutil
import subprocess

from vizzer.config import Config, DEFAULTS
from vizzer.render import render_all

from test_constellation_cluster_velocity import _graph
from test_render_constellation import _CONSTELLATION_COUNT_DOM_SHIM
from constellation_scripts import readable_page


def _probe(tmp_path) -> dict:
    node = shutil.which("node")
    assert node is not None, "Node is required to execute the rendered constellation"
    html = render_all(_graph(), Config(data=DEFAULTS), tmp_path, only={"constellation"})["constellation.html"]
    driver = _CONSTELLATION_COUNT_DOM_SHIM.replace(
        "sandbox.window=sandbox;",
        "sandbox.Element=Element;sandbox.window=sandbox;",
    ).replace(
        "process.stdout.write(JSON.stringify(out));",
        "const result=ev(`(()=>{"
        "document.body=document.body||{appendChild(){}};"
        "const settle=()=>{for(let f=0;f<400&&stepClusterSpread();f++);};"
        "const entered=enterClusterFocus('canvas');"
        "const animating=clusterSpread<CLUSTER_SPREAD;settle();"
        "const c=spreadCenter,R=spreadRadius;let memberRatioOk=true,otherOk=true;"
        "for(const n of DATA.nodes){const q=spreadPos(n),d0=Math.hypot(n.x-c.x,n.y-c.y,n.z-c.z),"
        "d1=Math.hypot(q.x-c.x,q.y-c.y,q.z-c.z);"
        "if(n.c==='canvas'){if(d0>1e-6&&Math.abs(d1/d0-CLUSTER_SPREAD)>1e-6)memberRatioOk=false;}"
        "else if(d0<=R&&d1<R*CLUSTER_SPREAD-1e-6)otherOk=false;else if(d1<d0-1e-9)otherOk=false;}"
        "const exited=exitClusterFocus();settle();"
        "const restored=DATA.nodes.every(n=>spreadPos(n)===n);"
        "return {entered,animating,memberRatioOk,otherOk,exited,restored,reduced:reducedMotion};})()`);"
        "process.stdout.write(JSON.stringify(result));",
    )
    run = subprocess.run(
        [node, "-e", driver], input=readable_page(html), text=True, capture_output=True,
        timeout=10, check=False,
    )
    assert run.returncode == 0, run.stdout + run.stderr
    return json.loads(run.stdout)


def test_focus_spreads_cluster_and_restores_on_exit(tmp_path) -> None:
    result = _probe(tmp_path)
    assert result["entered"] and result["exited"]
    # The shared DOM shim reports prefers-reduced-motion, so the spread must
    # snap to its end state; with motion allowed it eases instead.
    assert result["animating"] is (not result["reduced"]), "ease with motion, snap without"
    assert result["memberRatioOk"], "members spread radially by CLUSTER_SPREAD"
    assert result["otherOk"], "other capabilities are pushed out, never pulled inside"
    assert result["restored"], "exit returns every node to its layout position"


def _relayout_probe(tmp_path) -> dict:
    """Focus a cluster, then click the inactive size chip (layout(); retarget();)."""
    node = shutil.which("node")
    assert node is not None, "Node is required to execute the rendered constellation"
    html = render_all(_graph(), Config(data=DEFAULTS), tmp_path, only={"constellation"})["constellation.html"]
    driver = _CONSTELLATION_COUNT_DOM_SHIM.replace(
        "sandbox.window=sandbox;",
        "sandbox.Element=Element;sandbox.window=sandbox;",
    ).replace(
        "process.stdout.write(JSON.stringify(out));",
        "const other=ev('sizeMode')==='time'?'delivery':'time';"
        "const chips=sandbox.window.VizzerReact.regions.chips;"
        "const chip=chips.model.sizes.find(size=>size.label==='size: '+other&&!size.on);"
        "if(!chip)throw new Error('size chip missing: '+other);"
        "const before=ev(`(()=>{document.body=document.body||{appendChild(){}};"
        "enterClusterFocus('canvas');for(let f=0;f<400&&stepClusterSpread();f++);"
        "return {...spreadCenter};})()`);"
        "chips.actions.size(chip.key);"
        "const result=ev(`(()=>{const c=clusterCentroid('canvas');let r=0;"
        "for(const n of DATA.nodes)if(n.c==='canvas'&&visible(n))"
        "r=Math.max(r,Math.hypot(n.x-c.x,n.y-c.y,n.z-c.z));"
        "const near=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-6;"
        "return {mode:sizeMode,focus:clusterFocus,spread:clusterSpread,"
        "centreMoved:!near(c,${JSON.stringify(before)}),"
        "centreOk:near(spreadCenter,c),radiusOk:Math.abs(spreadRadius-Math.max(r,1))<1e-6,"
        "cameraOk:near(ct,c)};})()`);"
        "process.stdout.write(JSON.stringify({other,...result}));",
    )
    run = subprocess.run(
        [node, "-e", driver], input=readable_page(html), text=True, capture_output=True,
        timeout=10, check=False,
    )
    assert run.returncode == 0, run.stdout + run.stderr
    return json.loads(run.stdout)


def test_relayout_while_focused_respreads_around_new_layout(tmp_path) -> None:
    result = _relayout_probe(tmp_path)
    assert result["mode"] == result["other"], "the size chip switched modes"
    assert result["focus"] == "canvas", "relayout keeps the cluster focused"
    # Precondition: the size switch must actually move the cluster, or this
    # test cannot tell a stale spread centre from a fresh one.
    assert result["centreMoved"], "size switch relaid the focused cluster"
    assert result["spread"] > 1, "the cluster stays spread after relayout"
    assert result["centreOk"], "spread centre follows the new layout"
    assert result["radiusOk"], "spread radius follows the new layout"
    assert result["cameraOk"], "camera stays on the focused cluster"


def _focused_draw_probe(tmp_path) -> dict:
    """Focus a cluster, zoom out so the pushed-away capability stays on screen, then paint."""
    node = shutil.which("node")
    assert node is not None, "Node is required to execute the rendered constellation"
    html = render_all(_graph(), Config(data=DEFAULTS), tmp_path, only={"constellation"})["constellation.html"]
    driver = _CONSTELLATION_COUNT_DOM_SHIM.replace(
        "sandbox.window=sandbox;",
        "sandbox.Element=Element;sandbox.window=sandbox;",
    ).replace(
        "process.stdout.write(JSON.stringify(out));",
        "const result=ev(`(()=>{document.body=document.body||{appendChild(){}};"
        "enterClusterFocus('canvas');for(let f=0;f<400&&stepClusterSpread();f++);"
        "zoom=.35;project();const faded=DATA.nodes.some((n,i)=>P[i].on&&focusBackground(i)&&clusterTier(n.c)<FOCUS_BACKGROUND_TIER);"
        "let error=null;try{project();draw();}catch(e){error=String(e&&e.stack||e);}"
        "return {faded,error};})()`);"
        "process.stdout.write(JSON.stringify(result));",
    )
    run = subprocess.run(
        [node, "-e", driver], input=readable_page(html), text=True, capture_output=True,
        timeout=10, check=False,
    )
    assert run.returncode == 0, run.stdout + run.stderr
    return json.loads(run.stdout)


def test_focused_frame_paints_faded_background_clusters(tmp_path) -> None:
    result = _focused_draw_probe(tmp_path)
    # Precondition: some other capability must sit below the fade tier, or the
    # background-colour branch of nodePaintColor never runs.
    assert result["faded"], "a background cluster faded below FOCUS_BACKGROUND_TIER"
    assert result["error"] is None, result["error"]


def test_double_click_keeps_first_pick_and_blurs_only_other_groups(tmp_path):
    html = render_all(_graph(), Config(data=DEFAULTS), tmp_path,
                      only={"constellation"})["constellation.html"]
    driver = _CONSTELLATION_COUNT_DOM_SHIM.split("const out={initial:")[0] + r"""
const result=ev(`(()=>{
  const at=id=>nodeById.get('story:'+id);
  const target=at('shape-a'),peer=at('shape-b'),remote=at('asset-a');
  DATA.nodes.forEach(n=>{n.oq=[];}); // An open question disables depth blur.
  const before=zoom;
  const event={button:0,pointerId:12,clientX:500,clientY:370};
  // Simulate a camera move underneath the second press.
  const click=(i,detail)=>{
    clearPointerState();
    P.forEach((p,j)=>{p.on=j===i;p.x=500;p.y=370;});
    cv.dispatch('pointerdown',event);cv.dispatch('mousedown',{...event,detail});
    cv.dispatch('pointerup',event);
  };
  click(target,1);
  const single=sel===target&&zoom===before;
  click(remote,2);cv.dispatch('dblclick',event);
  project();
  const b=hullLabelBounds(),p=P[target];
  const centered=Math.abs(p.x-(b.left+b.right)/2)<.1&&Math.abs(p.y-(b.top+b.bottom)/2)<.1;
  const zoomed=zoom>before&&sel===target;
  P[remote].on=true;P[peer].on=true;
  C.fuiMode='cyber';
  const distant=depthOfField();
  const depth=distant&&!P[target].distant&&!P[peer].distant&&P[remote].distant;
  nodePathPreview=[remote,target];depthOfField();
  const preview=!P[remote].distant;
  const closeScale=zoom;
  click(peer,1);project();
  const transfer=sel===peer&&zoom===closeScale&&Math.abs(P[peer].x-(b.left+b.right)/2)<.1;
  P[remote].sceneX=P[peer].sceneX;P[remote].sceneY=P[peer].sceneY;P[remote].d=P[peer].d;
  const near=apertureRadius(remote);P[remote].d+=250;
  const far=apertureRadius(remote);P[remote].d-=500;
  const behind=apertureRadius(remote);
  P[remote].d=P[peer].d;P[remote].sceneX+=250;
  const lateral=apertureRadius(remote);
  cyberDepth=.3;const softer=apertureRadius(remote);
  cyberDepth=0;const off=!depthOfField()&&P.every(p=>!p.distant);
  cyberDepth=.65;C.fuiMode='rez';const rez=!depthOfField()&&P.every(p=>!p.distant);
  C.fuiMode='cyber';depthOfField();
  const spot={x:131,y:79};
  lightGrid.fill(0);localLight(spot,true);
  const isolated=localLight(spot);
  localLight({x:132,y:78},true);
  const optics=far>lateral&&lateral>near&&Math.abs(far-behind)<1e-6&&softer<lateral
    &&off&&rez&&isolated<1e-6&&localLight(spot)>.4;
  dismissDossier();
  const restored=zoom===before;
  event.clientX=1010;
  P.forEach((p,j)=>{p.on=j===target;p.x=1010;p.y=370;});
  cv.dispatch('pointerdown',event);cv.dispatch('pointerup',event);
  let stopped=false,prevented=false;
  dossier.dispatch('mousedown',{...event,detail:2,preventDefault(){prevented=true;}});
  dossier.dispatch('click',{...event,detail:2,stopImmediatePropagation(){stopped=true;}});
  return {single,zoomed,centered,depth,preview,transfer,optics,restored,covered:prevented&&stopped&&sel===target&&zoom>before};
})()`);
process.stdout.write(JSON.stringify(result));
"""
    run = subprocess.run([shutil.which("node"), "-e", driver], input=readable_page(html),
                         text=True, capture_output=True, timeout=10)
    assert run.returncode == 0, run.stderr
    assert json.loads(run.stdout) == dict(single=True, zoomed=True, centered=True,
                                         depth=True, preview=True, transfer=True, optics=True,
                                         restored=True, covered=True)

import { frictionMarkedIds } from "./friction.js";
import {
  C, R, RGB, focusStory, actionableQuestion, activeNode, ageDays, canvasVisible, capFocus, capReach, caps, cc,
  clusterFocus, clusterSpread, clusterSpreadTarget, clusterTier, contrastNodeColor, ct, dependencyFocus,
  dependencyPeriphery, drawsHollowCircle, esc, focusBackground, freshWork, groupFocus, hover, icon,
  inDependencyFocus, lens, mapFont, mixA, nbr, nodeColor, nodeProgress, outsideCluster, ownerCourse,
  ownerCourseText, ownerQuestions, questionPanelActive, questionFocusActive, QUESTION_KNOCKBACK, syncQuestionFocus, progressEvents, progressOpacity, progressText, puntImpactLinks, puntedBy,
  reducedMotion, relNbr, rgbCss, rgbOf, searchMatches, searchTerms, sel, setCc, setCt, setHover, sizeMode,
  spreadPos, stall, stepClusterSpread, versionChannelName, versionOpacity, visible,
} from "./state.js";
import { backgroundPanelState, depthKey, railWidth, renderBackgroundPanel } from "./preferences.js";
import { syncAttention } from "./attention.js";
import { railPrio } from "./rail_priority.js";
import { bulkSelection } from "./planning.js";
import { dismissDossier, dossier, openNode } from "./dossier.js";
import {
  drawSessionHistory, historyDate, historyDoubleClick, historyQueueClick, historySession,
  historyTrailAtPointer, hitSessionHistory,
} from "./session_history.js";
import {
  linkLabels, nodeFlowMarkup, nodeInspector, nodePathPreview, overlapGlares, positionNodeTip,
  syncPanelFlares,
} from "./fui.js";

// ---- 3d render ----
const bgcv=document.getElementById('bgcv'), bgctx=bgcv.getContext('2d');
const cv=document.getElementById('cv'), nodeCtx=cv.getContext('2d');
let ctx=nodeCtx;
let W,H,DPR; function size(){ DPR=Math.min(devicePixelRatio,2); W=innerWidth; H=innerHeight;
  for(const canvas of [bgcv,cv]){canvas.width=W*DPR;canvas.height=H*DPR;}
  for(const context of [bgctx,nodeCtx])context.setTransform(DPR,0,0,DPR,0,0);
  ctx=nodeCtx;} size(); addEventListener('resize',size);
let rx=-.35, ry=.6, zoom=1, panX=0, panY=0, vx=0, vy=0;
const P = DATA.nodes.map(()=>({x:0,y:0,s:0,d:0,on:true,near:0}));
const FOCUS_BACKGROUND_TIER=.3, FOCUS_BACKGROUND_SCALE=.6, FOCUS_DESATURATE=.8;
const desaturate=(rgb,amount)=>{const grey=Math.round(.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]);return mixA(rgb,[grey,grey,grey],amount);};
function nodePaintColor(rgb,focusAlpha,tier){
  if(tier<FOCUS_BACKGROUND_TIER)return mixA(desaturate(rgb,FOCUS_DESATURATE),RGB.bg,1-focusAlpha);
  return contrastNodeColor(mixA(rgb,RGB.fade,1-focusAlpha),focusAlpha<.5?3.2:4.5);
}
const nodeRadius = i => Math.max(DATA.hasSizes&&sizeMode==='delivery'?0:3,P[i].s*(sizeMode==='time' ? DATA.nodes[i].tw : (DATA.nodes[i].w||1)))
  *(focusBackground(i)&&!inDependencyFocus(i)&&!selectedDirect(i)?FOCUS_BACKGROUND_SCALE:1);
// The selected story and every story it links to directly. Asked for each story in
// each frame, so the set is built once per selection and renewed by draw().
let directLinks=null,directLinksOf=-1;
function selectedLinks(renew=false){
  if(sel<0)return null;
  if(renew||directLinksOf!==sel){
    directLinksOf=sel;
    directLinks=new Set([sel,...nbr[sel].up,...nbr[sel].dn,...relNbr[sel].out.map(([i])=>i),...relNbr[sel].inc.map(([i])=>i)]);
  }
  return directLinks;
}
const selectedDirect=i=>sel>=0&&selectedLinks().has(i);
// An open question keeps its story, the stories linked to it, and a chain the owner asked to see. The rest is hidden.
// The route being looked up in the panel comes along, or its arrows would point at nothing.
const besideQuestion=i=>selectedDirect(i)||inDependencyFocus(i)||Boolean(nodePathPreview?.includes(i));
// Canvas nodes are intentionally tiny, but their pointer target must not be.
// Fourteen screen pixels keeps adjacent nodes distinguishable while making a
// normal mouse click survive sub-pixel projection and hand jitter.
const nodeHitRadius = i => Math.max(14,nodeRadius(i)+4);
const missingSizeDash=[2,2], noDash=[];
// Finished stories are never estimated, so nothing is missing there.
const missingSize=n=>Boolean(DATA.hasSizes&&!n.foundation&&n.g!=='shipped'&&(n.role||'delivery')==='delivery'&&(!n.size||n.size.state==='cannot-tell'));
function strokeStoryLink(start,end,a,b,direct){
  let x0=start.x,y0=start.y,x1=end.x,y1=end.y;
  if(DATA.hasSizes&&!direct){
    const dx=x1-x0,dy=y1-y0,d=Math.hypot(dx,dy);
    if(d>0){
      const from=Math.min(nodeRadius(a)+2,d/2),to=Math.min(nodeRadius(b)+2,d/2);
      x0+=dx*from/d;y0+=dy*from/d;x1-=dx*to/d;y1-=dy*to/d;
    }
  }
  ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.stroke();
}
// Distinguish pixels occupied by a Story glyph from its generous pointer halo.
// Visible paint wins dense overlaps; an invisible halo must not steal a nearby
// Story or its centered question X.
const nodePaintRadius = i => Math.max(2.5,nodeRadius(i)*1.6);
const questionGlyphRadius = i => Math.max(4,nodeRadius(i)*.72);
function questionGlyphPaintDistance(i,x,y){
  const dx=x-P[i].x,dy=y-P[i].y,radius=questionGlyphRadius(i);
  if(Math.max(Math.abs(dx),Math.abs(dy))>radius+2)return Infinity;
  return Math.min(Math.abs(dy-dx),Math.abs(dy+dx))/Math.SQRT2;
}
const questionAttentionRadius = i => actionableQuestion(i)
  ?Math.max(28,nodeRadius(i)*3.25):Math.max(22,nodeRadius(i)*2.5);
let questionRingFractions=reducedMotion?[.72,.9]:[.68,.9];
const questionRingRadii = i => {
  const radius=questionAttentionRadius(i);
  return questionRingFractions.map(fraction=>radius*fraction);
};
function canvasInteractionBounds(){
  const compact=W<=760,drawerOpen=dossier.classList.contains('open');
  const left=compact?0:railWidth;
  return {left,top:106,
    right:drawerOpen?(compact?0:Math.max(left,dossier.getBoundingClientRect().left)):W,bottom:H};
}
const insideCanvasInteractionBounds=(x,y,bounds=canvasInteractionBounds())=>
  x>=bounds.left&&x<=bounds.right&&y>=bounds.top&&y<=bounds.bottom;
// Cyber's side panels are glass, so the map also paints behind them. Pointer
// targets and labels stay on the open map.
const glassPaintBounds=bounds=>C.fuiMode==='cyber'&&W>760?{...bounds,left:0,right:W}:bounds;
function trianglePath(x,y,radius){
  ctx.beginPath();ctx.moveTo(x,y-radius);ctx.lineTo(x+radius*.88,y+radius*.68);ctx.lineTo(x-radius*.88,y+radius*.68);ctx.closePath();
}
function xPath(x,y,radius){
  ctx.beginPath();ctx.moveTo(x-radius,y-radius);ctx.lineTo(x+radius,y+radius);ctx.moveTo(x+radius,y-radius);ctx.lineTo(x-radius,y+radius);
}
function agentTrailColor(agent){
  let hash=2166136261;
  for(const char of agent)hash=Math.imul(hash^char.codePointAt(0),16777619);
  return C.trails[Math.abs(hash)%C.trails.length]||C.active;
}
function latestTestReview(i){
  const refs=DATA.nodes[i].tr||[];
  return refs.length?(DATA.testReviews||[])[refs[refs.length-1]]:null;
}
function testReviewVisualState(testReview,{active=.5,slow=.5,reduced=false}={}){
  const snag=Boolean(testReview.snag)||['snagged','unauthorized-execution'].includes(testReview.state)||testReview.outcome==='infrastructure-failure';
  const preparing=testReview.state==='preparing',reviewing=testReview.state==='under-review',running=testReview.state==='running',moving=preparing||reviewing||running||snag;
  const outcomeBadge={pass:'✓','expected-red':'R','unexpected-fail':'!','infrastructure-failure':'⚠',partial:'½',inconclusive:'?',cancelled:'×',invalidated:'!'};
  return {snag,preparing,reviewing,running,moving,wave:running?active:slow,
    dash:snag?[2,2]:(reviewing?[7,3]:(preparing?[2,4]:[])),
    stateLabel:reduced&&moving?({preparing:'P','under-review':'U',running:'R',snagged:'S','unauthorized-execution':'!'}[testReview.state]||'•'):'',
    outcomeBadge:outcomeBadge[testReview.outcome]||(testReview.outcome==='pending'?'':'•')};
}
function trailArrow(a,b,color,alpha){
  const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
  if(length<8)return;
  const ux=dx/length,uy=dy/length,size=3.5;
  ctx.strokeStyle=color;ctx.globalAlpha=alpha;ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(b.x,b.y);
  ctx.lineTo(b.x-ux*size-uy*size*.62,b.y-uy*size+ux*size*.62);
  ctx.moveTo(b.x,b.y);
  ctx.lineTo(b.x-ux*size+uy*size*.62,b.y-uy*size-ux*size*.62);ctx.stroke();
}
const nodeBadgeRadius = rr => Math.max(1.5,Math.min(8,rr*.42));
const indicatorGlyphFits = naturalFontSize => naturalFontSize>=8;
const indicatorDotRadius = naturalFontSize => Math.max(1.5,Math.min(3,naturalFontSize*.35));
function drawIndicatorGlyph(glyph,color,x,y,naturalFontSize,font){
  if(!glyph)return;
  ctx.fillStyle=color;
  if(indicatorGlyphFits(naturalFontSize)){ctx.font=font;ctx.fillText(glyph,x,y);return;}
  ctx.beginPath();ctx.arc(x,y,indicatorDotRadius(naturalFontSize),0,7);ctx.fill();
}
function ownerQuestionDotPoints(p,rr){
  const radius=indicatorDotRadius(rr*.72),offset=radius+.5;
  return [{x:p.x-offset,y:p.y},{x:p.x+offset,y:p.y}];
}
const nodeBadgePoint = (p,rr,radius,side=1,slot=0) => {
  // Keep every badge on the node envelope. Older progress fans around that
  // envelope instead of walking outward far enough to impersonate a peer node.
  const fan=slot===0?0:(slot%2?-1:1)*Math.ceil(slot/2)*.82;
  const angle=(side>0?-.67:-Math.PI+.67)+fan;
  const distance=rr+radius*.12;
  return {x:p.x+Math.cos(angle)*distance,y:p.y+Math.sin(angle)*distance};
};
function project(){
  // Resize delivery and pointer input are separate browser tasks. A click can
  // arrive after innerWidth changes but before the resize listener runs; using
  // stale W/H then shifts every projected target by half the viewport delta.
  if(W!==innerWidth||H!==innerHeight)size();
  const cy=Math.cos(ry), sy=Math.sin(ry), cx=Math.cos(rx), sx=Math.sin(rx);
  const F = 900*zoom, cxp=W/2+40+panX, cyp=H/2+panY;
  const bounds=canvasInteractionBounds(),glass=glassPaintBounds(bounds);
  DATA.nodes.forEach((n,i)=>{
    const q = spreadPos(n), nx = q.x-cc.x, ny = q.y-cc.y, nz = q.z-cc.z;
    const x1 = nx*cy + nz*sy, z1 = -nx*sy + nz*cy;
    const y2 = ny*cx - z1*sx, z2 = ny*sx + z1*cx;
    const w = F/(F+z2+520);
    const p = P[i]; p.x = cxp + x1*w*zoom; p.y = cyp + y2*w*zoom; p.d = z2; p.sceneX=x1; p.sceneY=y2;
    p.s = Math.max(1.6, 4.6*w*zoom);
    // Never advertise a canvas target underneath interactive HTML chrome. A
    // visible-but-unclickable node is worse than a clipped node: it lies.
    p.on = canvasVisible(n)&&insideCanvasInteractionBounds(p.x,p.y,bounds);
    // Paint only: light seen through a glass panel, never a target.
    p.behind = !p.on&&glass!==bounds&&canvasVisible(n)&&insideCanvasInteractionBounds(p.x,p.y,glass);
  });
  positionDependencyPeriphery(bounds);
}
function positionDependencyPeriphery(bounds){
  const focus=dependencyPeriphery;if(!focus)return;
  const indexes=[...focus.pulled];if(!indexes.length||bounds.right<=bounds.left)return;
  const roots=[...focus.roots].map(index=>P[index]).filter(Boolean);
  const centre=roots.length?roots.reduce((sum,point)=>({x:sum.x+point.x/roots.length,y:sum.y+point.y/roots.length}),{x:0,y:0})
    :{x:(bounds.left+bounds.right)/2,y:(bounds.top+bounds.bottom)/2};
  const rx=Math.max(56,(bounds.right-bounds.left)/2-42),ry=Math.max(44,(bounds.bottom-bounds.top)/2-48);
  indexes.forEach((index,order)=>{
    const angle=-Math.PI/2+2*Math.PI*order/indexes.length,point=P[index];
    point.x=Math.max(bounds.left+24,Math.min(bounds.right-24,centre.x+Math.cos(angle)*rx));
    point.y=Math.max(bounds.top+26,Math.min(bounds.bottom-26,centre.y+Math.sin(angle)*ry));
    point.d=-Infinity;point.distant=false;point.on=true;point.periphery=true;
  });
}
const peripheryLayer=document.getElementById('dependencyperiphery'),peripheryButtons=new Map();
function positionDependencyPeripheryButton(button,point,bounds){
  const inset=8,maxWidth=Math.floor(Math.max(0,bounds.right-bounds.left-2*inset));
  // This runs on every canvas frame. Measuring forces layout, so measure only
  // when the label is new or the map width changed, and reuse the size after.
  if(button.measuredFor!==maxWidth){
    button.style.maxWidth=`${maxWidth}px`;
    const title=button.firstChild,reason=button.children[1];
    title.style.whiteSpace='nowrap';reason.style.whiteSpace='nowrap';
    const titleWidth=title.scrollWidth,reasonWidth=reason.scrollWidth;title.style.whiteSpace='';
    // A reason wider than the map wraps inside the label rather than painting past it.
    reason.style.whiteSpace=reasonWidth+18>maxWidth?'normal':'';
    const contentWidth=Math.max(Math.ceil(titleWidth/2),reasonWidth);
    button.style.width=`${Math.min(maxWidth,contentWidth+18)}px`;
    button.size={width:button.offsetWidth,height:button.offsetHeight};button.measuredFor=maxWidth;
  }
  const {width,height}=button.size;
  const x=Math.max(bounds.left+inset,Math.min(bounds.right-inset-width,point.x));
  const y=Math.max(bounds.top+inset,Math.min(bounds.bottom-inset-height,point.y));
  button.box={left:x,top:y,right:x+width,bottom:y+height};
  const position=`translate(${Math.round(x)}px,${Math.round(y)}px)`;
  if(button.position!==position){button.position=position;button.style.transform=position;}
}
function syncDependencyPeriphery(){
  if(!peripheryLayer)return; // pages and harnesses without the overlay (e.g. partial test shells)
  const focus=dependencyPeriphery;
  if(!focus){
    peripheryLayer.hidden=true;peripheryButtons.clear();
    while(peripheryLayer.firstChild)peripheryLayer.removeChild(peripheryLayer.firstChild);
    return;
  }
  peripheryLayer.hidden=false;const wanted=new Set(focus.pulled);
  const bounds=canvasInteractionBounds();
  for(const [index,button] of peripheryButtons)if(!wanted.has(index)){button.remove();peripheryButtons.delete(index);}
  for(const index of wanted){
    let button=peripheryButtons.get(index);
    if(!button){
      const title=document.createElement('b'),reason=document.createElement('span');
      button=document.createElement('button');button.type='button';button.className='peripherynode';
      button.dataset.peripheryNode=String(index);button.dataset.peripheryReason=focus.why[index]||'';
      button.setAttribute('aria-label',`Open prerequisite: ${DATA.nodes[index].t}. ${focus.why[index]||''}`);
      title.textContent=DATA.nodes[index].t;reason.textContent=focus.why[index]||'';
      button.appendChild(title);button.appendChild(reason);
      button.onclick=()=>openNode(index);peripheryLayer.appendChild(button);peripheryButtons.set(index,button);
    }
    positionDependencyPeripheryButton(button,P[index],bounds);
  }
}

// Only direct selected links get boundary controls. Their data never enters filters.
const selectedLinksLayer=document.getElementById('selectedlinks'),selectedLinkButtons=new Map();
const LINK_MARK={width:40,height:24,gap:4},LINK_STUB=72,LINK_NAMES=8;
const clampTo=(value,low,high)=>Math.max(low,Math.min(high,value));
// Where the selected story's lines begin. Behind a panel, that is the nearest point of the open map.
const selectedLinkOrigin=(bounds,inset=0)=>({x:clampTo(P[sel].x,bounds.left+inset,bounds.right-inset),y:clampTo(P[sel].y,bounds.top+inset,bounds.bottom-inset)});
function selectedLinkBoundary(from,to,bounds){
  let dx=to.x-from.x,dy=to.y-from.y;
  if(dx===0&&dy===0)dx=1;
  const tx=dx>0?(bounds.right-from.x)/dx:dx<0?(bounds.left-from.x)/dx:Infinity;
  const ty=dy>0?(bounds.bottom-from.y)/dy:dy<0?(bounds.top-from.y)/dy:Infinity;
  const t=Math.max(0,Math.min(tx,ty));
  return {x:from.x+dx*t,y:from.y+dy*t};
}
// Ends whose marks would touch share one mark, so none covers another.
function selectedLinkEndpoint(other,origin,bounds,marks){
  if(P[other].on)return {start:origin,end:P[other]};
  // With both ends out of sight a short line still leads to the mark.
  const start=P[sel].on?origin:selectedLinkOrigin(bounds,LINK_STUB),point=selectedLinkBoundary(start,P[other],bounds);
  const x=clampTo(point.x,bounds.left+LINK_MARK.width/2,bounds.right-LINK_MARK.width/2);
  const y=clampTo(point.y,bounds.top+LINK_MARK.height/2,bounds.bottom-LINK_MARK.height/2);
  let group=marks.find(mark=>Math.abs(mark.x-x)<LINK_MARK.width+LINK_MARK.gap&&Math.abs(mark.y-y)<LINK_MARK.height+LINK_MARK.gap);
  if(!group)marks.push(group={x,y,indexes:new Set()});
  group.indexes.add(other);return {start,end:point};
}
// The list a mark for several stories opened. It belongs to one story and ends with it.
let linkList=null;
const selectedLinkItems=index=>linkList?.of===index
  ?linkList.indexes.map(i=>({index:i,text:DATA.nodes[i].t,group:DATA.nodes[i].g})):[];
function openSelectedLinkList(indexes){
  linkList={of:sel,indexes};
  // On a phone the map is only visible with the panel put away: bring it back first.
  openNode(sel,{inPlace:dossier.classList.contains('open')});
  const list=document.querySelector('[data-selected-link-list]');
  list?.scrollIntoView?.({block:'nearest'});list?.querySelector('button')?.focus();
}
let linkTipButton=null,linkTipPointer='';
function hideLinkTip(){
  if(!linkTipButton)return;
  linkTipButton=null;const tip=document.getElementById('tip');if(tip)tip.style.display='none';
}
function showLinkTip(button){
  const tip=document.getElementById('tip');if(!tip)return;
  linkTipButton=button;linkTipPointer=pointerX+','+pointerY;tip.textContent=button.names;tip.style.display='block';
  const width=tip.offsetWidth,height=tip.offsetHeight,{x,y}=button.at;
  tip.style.left=clampTo(x-width/2,8,Math.max(8,W-width-8))+'px';
  tip.style.top=(y-LINK_MARK.height/2-height-6>8?y-LINK_MARK.height/2-height-6:y+LINK_MARK.height/2+6)+'px';
}
function selectedLinkButton(key,indexes){
  const button=document.createElement('button');button.type='button';button.className='selected-link-mark';
  button.dataset.selectedLink=key;
  const names=indexes.slice(0,LINK_NAMES).map(i=>DATA.nodes[i].t).join(', ')+(indexes.length>LINK_NAMES?` and ${indexes.length-LINK_NAMES} more`:'');
  button.names=names;button.textContent=indexes.length===1?'•':String(indexes.length);
  button.setAttribute('aria-label',indexes.length===1?`Open related story: ${names}`:`${indexes.length} related stories: ${names}`);
  button.onpointerenter=button.onfocus=()=>showLinkTip(button);
  button.onpointerleave=button.onblur=hideLinkTip;
  // The mark leaves with its story. The map keeps the keyboard, where arrows step on and Escape closes.
  button.onclick=()=>{hideLinkTip();if(indexes.length===1){openNode(indexes[0]);cv.focus({preventScroll:true});}else openSelectedLinkList(indexes);};
  return button;
}
// Keep a mark off the labels of pulled prerequisites and off the marks already placed.
function clearLinkMark(group,taken,bounds){
  const w=LINK_MARK.width/2,h=LINK_MARK.height/2,gap=LINK_MARK.gap;
  const hit=y=>taken.find(box=>group.x+w>box.left&&group.x-w<box.right&&y+h>box.top&&y-h<box.bottom);
  for(const step of [1,-1]){
    let y=group.y,box;
    for(let tries=0;(box=hit(y))&&tries<=taken.length;tries++)y=step>0?box.bottom+gap+h:box.top-gap-h;
    if(!box&&y-h>=bounds.top&&y+h<=bounds.bottom){group.y=y;break;}
  }
  taken.push({left:group.x-w,right:group.x+w,top:group.y-h,bottom:group.y+h});
}
function syncSelectedLinks(groups,bounds){
  if(linkList&&linkList.of!==sel)linkList=null;
  if(!selectedLinksLayer)return;
  selectedLinksLayer.hidden=!groups.length;
  const wanted=new Set(),taken=[...peripheryButtons.values()].map(button=>button.box).filter(Boolean);
  for(const group of groups){
    clearLinkMark(group,taken,bounds);
    const indexes=[...group.indexes].sort((a,b)=>a-b),key=indexes.join(',');wanted.add(key);
    let button=selectedLinkButtons.get(key);
    if(!button){
      button=selectedLinkButton(key,indexes);button.indexes=indexes;
      selectedLinksLayer.appendChild(button);selectedLinkButtons.set(key,button);
    }
    button.at=group;
    // The style sheet fixes the size, so placing a mark never measures the page.
    const position=`translate(${Math.round(group.x-LINK_MARK.width/2)}px,${Math.round(group.y-LINK_MARK.height/2)}px)`;
    if(button.position!==position){button.position=position;button.style.transform=position;}
  }
  for(const [key,button] of selectedLinkButtons)if(!wanted.has(key)){
    // Turning the map regroups the marks: the keyboard follows the story it was on.
    const focused=document.activeElement===button;
    if(linkTipButton===button)hideLinkTip();
    selectedLinkButtons.delete(key);button.remove();
    if(focused)([...selectedLinkButtons.values()].find(other=>wanted.has(other.dataset.selectedLink)&&
      other.indexes.some(i=>button.indexes.includes(i)))||cv).focus({preventScroll:true});
  }
}

// Derived, cached, concave capability regions. This is the generic extraction
// of the downstream constellation algorithm: only projected nodes, the
// canvas bounds, and optional hierarchy titles are inputs.
const HULL_ALPHA=.07, HULL_LABEL_ALPHA=.55, HULL_MIN_NODES=4, HULL_MIN_WIDTH=60, HULL_DIM_TIER=.25;
const HULL_LABEL_FONT='11px ui-monospace,monospace', HULL_LABEL_LINE=16;
const hullLabelFont=()=>C.map?.labelFont?C.map.labelFont:mapFont(C.fuiMode?'600 11px Menlo,Consolas,monospace':HULL_LABEL_FONT);
const fontPixels=font=>parseFloat((font||'').match(/([\d.]+)px/)?.[1])||0;
const hullTitle=title=>C.map?.lowercase?title.toLowerCase():title;
// A hull edge longer than this many mean member spacings (sqrt of the bounding
// area per member) is dug inward toward the members; shorter edges already hug them.
const HULL_DIG_SPACINGS=3.5;
// Ring search for a name that found no slot: step outward this many px per
// ring, this many directions per ring, until the canvas is exhausted.
const HULL_LABEL_RING_STEP=12, HULL_LABEL_RING_DIRECTIONS=16, HULL_LABEL_GRID=8;
let hullCache={key:'',hulls:[]}, hullComputeMs=0;
const capColorIndex=new Map([...caps].sort().map((capability,index)=>[capability,index]));
function hslRgb(h,s=.62,l=.57){
  const c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs((h/60)%2-1)),m=l-c/2;
  let rgb=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];
  return rgb.map(value=>Math.round((value+m)*255));
}

const capabilityColor = c => hslRgb(((capColorIndex.get(c)??0)*137.508)%360);
function capabilityTitle(c){
  if(DATA.clusterTitles?.[c])return DATA.clusterTitles[c];
  const root=(DATA.groups||[]).find(group=>!group.parent&&group.id.split(':').pop()===c);
  return root?.title||String(c).replace(/-/g,' ');
}
// Andrew's monotone chain; returns the hull counter-clockwise in canvas
// coordinates (interior on the left of each edge), collinear points dropped.
function convexHull(points){
  if(points.length<3)return points.slice();
  const sorted=points.slice().sort((a,b)=>a.x-b.x||a.y-b.y);
  const cross=(o,a,b)=>(a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x);
  const lower=[];
  for(const point of sorted){
    while(lower.length>=2&&cross(lower[lower.length-2],lower[lower.length-1],point)<=0)lower.pop();
    lower.push(point);
  }
  const upper=[];
  for(let index=sorted.length-1;index>=0;index--){
    const point=sorted[index];
    while(upper.length>=2&&cross(upper[upper.length-2],upper[upper.length-1],point)<=0)upper.pop();
    upper.push(point);
  }
  lower.pop();upper.pop();
  return lower.concat(upper);
}
// Do segments ab and cd properly cross (sharing an endpoint does not count)?
const orient=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
function segmentsCross(a,b,c,d){
  const o1=orient(a,b,c),o2=orient(a,b,d);
  if(!((o1>0&&o2<0)||(o1<0&&o2>0)))return false;
  const o3=orient(c,d,a),o4=orient(c,d,b);
  return (o3>0&&o4<0)||(o3<0&&o4>0);
}
// Concave hull: Park & Oh edge digging on the convex hull. Every edge longer
// than maxEdge is replaced by two edges through the interior member nearest
// that edge's LINE whose foot lies within the segment. Any member inside the
// removed triangle would be nearer the edge than the chosen one, so digging
// to the nearest never drops a member outside; a dig whose new edges would
// cross the outline is skipped, so the polygon stays simple. Deterministic:
// the seed hull is ordered, edges are visited in order and re-visited after a
// dig, ties break on the members' order. Orientation matches convexHull
// (interior on the left of each edge, cross > 0). Interior coordinates are
// staged in flat arrays: the candidate scan is the hot loop.
function concaveHull(points,maxEdge){
  const hull=convexHull(points);
  if(hull.length<3||!(maxEdge>0))return hull;
  const onHull=new Set(hull);
  const inside=points.filter(point=>!onHull.has(point));
  const count=inside.length,ix=new Float64Array(count),iy=new Float64Array(count),free=new Uint8Array(count);
  for(let k=0;k<count;k++){ix[k]=inside[k].x;iy[k]=inside[k].y;free[k]=1;}
  let remaining=count;
  const maxEdge2=maxEdge*maxEdge,cross=segmentsCross;  // bound once: a global lookup per pair is the vm's slow path
  for(let index=0;index<hull.length&&remaining;){
    const a=hull[index],b=hull[(index+1)%hull.length];
    const ax=a.x,ay=a.y,ex=b.x-ax,ey=b.y-ay,length2=ex*ex+ey*ey;
    if(length2<=maxEdge2){index++;continue;}
    let best=-1,bestDistance=1e300;
    for(let k=0;k<count;k++){
      if(!free[k])continue;
      const px=ix[k]-ax,py=iy[k]-ay;
      const along=px*ex+py*ey;
      if(along<=0||along>=length2)continue;
      // >= 0: on the interior side, or ON the edge. A member lying on a hull
      // edge is not a hull vertex (convexHull drops collinear points) and has
      // distance 0, so it must be the first dig on that edge — skipping it
      // and digging past it would leave it outside the polygon (review of
      // #1336: six of fifteen grid-aligned members fell outside their hull).
      const cross=ex*py-ey*px;
      if(cross<-1e-6)continue;
      const distance=cross*cross;         // squared perpendicular distance times length2
      if(distance<bestDistance){bestDistance=distance;best=k;}
    }
    if(best<0){index++;continue;}
    const c=inside[best];
    let crosses=false;
    for(let e=0;e<hull.length&&!crosses;e++){
      if(e===index)continue;
      const p=hull[e],q=hull[(e+1)%hull.length];
      if(cross(a,c,p,q)||cross(c,b,p,q))crosses=true;
    }
    if(crosses){index++;continue;}
    hull.splice(index+1,0,c);free[best]=0;remaining--;
  }
  return hull;
}
// Label text width. The node vm's recording context cannot measure text
// (width 0); 11px ui-monospace runs ~6.6px per glyph, so that estimate stands
// in wherever a measurement is unavailable and the placement stays testable.
function hullLabelWidth(text){
  const measured=bgctx.measureText(text).width;
  return measured>0?measured:text.length*6.6;
}
const rectsOverlap=(a,b)=>a.x0<b.x1&&b.x0<a.x1&&a.y0<b.y1&&b.y0<a.y1;
// Where a capability's name may sit: above the hull (centred, then hugging
// either corner), below it likewise, then left, then right. The first slot
// whose text box is inside the canvas, clear of every label already placed
// and clear of every on-screen node's painted glyph wins;
// a name with no free slot is hidden rather than printed over something.
// The focused capability chooses first, then bigger regions, so the map's
// main areas keep their names.
function placeHullLabels(hulls,nodeBoxes,bounds){
  const gap=4,half=Math.max(HULL_LABEL_LINE*(C.type||1),1.2*fontPixels(C.map?.labelFont))/2;
  const placed=[];
  hulls.sort((a,b)=>(b.c===clusterFocus)-(a.c===clusterFocus)||b.members-a.members||a.c.localeCompare(b.c));
  for(const entry of hulls){
    const w=hullLabelWidth(entry.title)/2+gap,{minX,maxX,minY,maxY,pad,reach}=entry;
    const cx=(minX+maxX)/2,cy=(minY+maxY)/2;
    // The hull runs through node CENTRES; the widest painted glyph on its rim
    // reaches `reach` past it, so the name clears that, not just the pad.
    const clear=Math.max(pad,reach)+gap;
    const above=minY-clear-half,below=maxY+clear+half;
    // Every slot lies within this margin of the hull's box, so only the nodes
    // inside it can collide; one pass over the nodes per hull, not per slot.
    const margin={x0:minX-clear-2*w,x1:maxX+clear+2*w,y0:above-half,y1:below+half};
    const nearby=nodeBoxes.filter(node=>rectsOverlap(margin,node));
    const slots=[
      {x:cx,y:above},{x:minX+w,y:above},{x:maxX-w,y:above},
      {x:cx,y:below},{x:minX+w,y:below},{x:maxX-w,y:below},
      {x:minX-clear-w,y:cy},{x:maxX+clear+w,y:cy},
    ];
    entry.label=null;
    for(const slot of slots){
      const box={x0:slot.x-w,x1:slot.x+w,y0:slot.y-half,y1:slot.y+half};
      if(box.x0<bounds.left||box.x1>bounds.right||box.y0<bounds.top||box.y1>bounds.bottom)continue;
      if(placed.some(other=>rectsOverlap(box,other)))continue;
      if(nearby.some(node=>rectsOverlap(box,node)))continue;
      entry.label={x:slot.x,y:slot.y,box,leader:null};break;
    }
    if(!entry.label)entry.label=placeHullLabelOnRing(entry,w,half,placed,nodeBoxes,bounds);
    placed.push(entry.label.box);
  }
}
// A name with no free slot beside its hull (iteration 3: "Automation" hid at
// rest in the crowded centre) walks outward on rings around the hull until a
// spot is clear of every node and every placed name, and draws a leader back
// to the hull. The node boxes are rasterised into a coarse occupancy grid
// once per pass, so each candidate costs a handful of cell reads. Should the
// whole canvas be occupied, the name still prints at its first slot clamped
// inside the canvas: a name is never dropped.
let hullLabelGrid=null;
function hullLabelOccupancy(nodeBoxes,bounds){
  if(hullLabelGrid)return hullLabelGrid;
  const cell=HULL_LABEL_GRID,cols=Math.ceil(W/cell)+1,rows=Math.ceil(H/cell)+1;
  const cells=new Uint8Array(cols*rows);
  const clampCol=v=>{ const c=(v/cell)|0; return c<0?0:(c>cols-1?cols-1:c); };
  const clampRow=v=>{ const r=(v/cell)|0; return r<0?0:(r>rows-1?rows-1:r); };
  for(const box of nodeBoxes){
    const c0=clampCol(box.x0),c1=clampCol(box.x1),r0=clampRow(box.y0),r1=clampRow(box.y1);
    for(let r=r0;r<=r1;r++)for(let c=c0;c<=c1;c++)cells[r*cols+c]=1;
  }
  const occupied=box=>{
    const c0=clampCol(box.x0),c1=clampCol(box.x1),r0=clampRow(box.y0),r1=clampRow(box.y1);
    for(let r=r0;r<=r1;r++)for(let c=c0;c<=c1;c++)if(cells[r*cols+c])return true;
    return false;
  };
  return hullLabelGrid={occupied};
}
// The ring directions, top first then alternating sides, so a name prefers
// to sit above its hull; computed once.
const HULL_LABEL_RING_ANGLES=Array.from({length:HULL_LABEL_RING_DIRECTIONS},(_,d)=>{
  const angle=-Math.PI/2+(d%2?1:-1)*Math.ceil(d/2)*2*Math.PI/HULL_LABEL_RING_DIRECTIONS;
  return [Math.cos(angle),Math.sin(angle)];
});
function placeHullLabelOnRing(entry,w,half,placed,nodeBoxes,bounds){
  const {minX,maxX,minY,maxY,pad,reach}=entry;
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2,halfW=(maxX-minX)/2,halfH=(maxY-minY)/2;
  const clear=(pad>reach?pad:reach)+4;
  const grid=hullLabelOccupancy(nodeBoxes,bounds);
  const maxRing=Math.ceil(Math.max(W,H)/HULL_LABEL_RING_STEP);
  for(let ring=1;ring<=maxRing;ring++){
    const offset=clear+ring*HULL_LABEL_RING_STEP;
    for(const [cos,sin] of HULL_LABEL_RING_ANGLES){
      const x=cx+(halfW+w+offset)*cos,y=cy+(halfH+half+offset)*sin;
      const box={x0:x-w,x1:x+w,y0:y-half,y1:y+half};
      if(box.x0<bounds.left||box.x1>bounds.right||box.y0<bounds.top||box.y1>bounds.bottom)continue;
      if(placed.some(other=>rectsOverlap(box,other)))continue;
      if(grid.occupied(box))continue;
      return {x,y,box,leader:hullLeader(entry,box)};
    }
  }
  const x=Math.min(bounds.right-w,Math.max(bounds.left+w,cx));
  const y=Math.min(bounds.bottom-half,Math.max(bounds.top+half,minY-clear-half));
  return {x,y,box:{x0:x-w,x1:x+w,y0:y-half,y1:y+half},leader:null};
}
// Leader from the label box edge nearest the hull to the hull vertex nearest
// the label; null when the label already touches the hull's box.
function hullLeader(entry,box){
  const cx=(box.x0+box.x1)/2,cy=(box.y0+box.y1)/2;
  let vertex=null,best=Infinity;
  for(const point of entry.hull){
    const d=Math.hypot(point.x-cx,point.y-cy);
    if(d<best){best=d;vertex=point;}
  }
  if(!vertex)return null;
  const gap=Math.max(entry.pad,entry.reach)+4;
  if(vertex.x>=box.x0-gap&&vertex.x<=box.x1+gap&&vertex.y>=box.y0-gap&&vertex.y<=box.y1+gap)return null;
  // Exit the box where the line to the vertex leaves it.
  const dx=vertex.x-cx,dy=vertex.y-cy;
  const sx=dx!==0?Math.abs((box.x1-box.x0)/2/dx):Infinity,sy=dy!==0?Math.abs((box.y1-box.y0)/2/dy):Infinity;
  const t=Math.min(sx,sy)*1.15;
  return {x0:cx+dx*t,y0:cy+dy*t,x1:vertex.x,y1:vertex.y};
}
// Where a capability name may be printed: the canvas interaction bounds less
// the snail-trails dock (#historydock), which is fixed over the bottom of the
// canvas — a name placed under it is as good as dropped (review of #1336: at
// 1000x700 "Platform Shell" sat under the dock). The vm's DOM stub reports a
// whole-viewport rect for every element (top 0), which cannot be a dock, so
// only a rect that starts below the interaction top counts.
function hullLabelBounds(){
  const bounds=canvasInteractionBounds();
  const dock=document.getElementById('historydock');
  const rect=dock&&typeof dock.getBoundingClientRect==='function'?dock.getBoundingClientRect():null;
  if(rect&&rect.height>0&&rect.top>bounds.top&&rect.top<bounds.bottom)bounds.bottom=rect.top-4;
  return bounds;
}
function computeCapabilityHulls(){
  const started=performance.now();
  const members=new Map(),radii=new Map(),reach=new Map(),nodeBoxes=[];
  DATA.nodes.forEach((n,i)=>{
    const p=P[i];if(!p.on)return;
    let list=members.get(n.c);if(!list){list=[];members.set(n.c,list);radii.set(n.c,0);reach.set(n.c,0);}
    const r=nodeRadius(i),painted=nodePaintRadius(i);
    list.push({x:p.x,y:p.y});radii.set(n.c,radii.get(n.c)+r);
    if(painted>reach.get(n.c))reach.set(n.c,painted);
    // A node blended into the sky by cluster focus is background; a name may
    // sit over it, but never over a node that is actually legible.
    if(clusterTier(n.c)>=FOCUS_BACKGROUND_TIER)
      nodeBoxes.push({x0:p.x-painted,x1:p.x+painted,y0:p.y-painted,y1:p.y+painted});
  });
  const hulls=[];
  for(const [c,list] of members){
    if(list.length<HULL_MIN_NODES)continue;
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
    for(const point of list){
      if(point.x<minX)minX=point.x;if(point.x>maxX)maxX=point.x;
      if(point.y<minY)minY=point.y;if(point.y>maxY)maxY=point.y;
    }
    const pad=1.5*radii.get(c)/list.length;
    if(maxX-minX+2*pad<HULL_MIN_WIDTH)continue;
    // Mean member spacing from the bounding area; the dig length follows it,
    // so the outline hugs the epic clumps at any zoom.
    const spacing=Math.sqrt(Math.max(1,(maxX-minX)*(maxY-minY))/list.length);
    const hull=concaveHull(list,Math.max(HULL_DIG_SPACINGS*spacing,2*pad));
    if(hull.length<3)continue;
    hulls.push({c,title:hullTitle(capabilityTitle(c)),members:list.length,hull,pad,reach:reach.get(c),minX,maxX,minY,maxY});
  }
  bgctx.font=hullLabelFont();
  hullLabelGrid=null;
  placeHullLabels(hulls,nodeBoxes,hullLabelBounds());
  hullComputeMs=performance.now()-started;
  return hulls;
}
function capabilityHulls(){
  let onCount=0,onSum=0;
  for(let i=0;i<P.length;i++)if(P[i].on){onCount++;onSum+=i;}
  const key=[rx,ry,zoom,panX,panY,cc.x,cc.y,cc.z,W,H,sizeMode,clusterFocus,clusterSpread,onCount,onSum,C.fuiMode,C.type,C.map?.labelFont,C.map?.lowercase,C.map?.fonts].join(',');
  if(key!==hullCache.key)hullCache={key,hulls:computeCapabilityHulls()};
  return hullCache.hulls;
}
// Trace the hull offset outward by pad: each edge shifted along its outward
// normal, each convex vertex rounded with an arc, each reflex vertex (a
// concave notch) joined at the mitre of its two offset edges, so the region
// hugs the members without the doubled seam a fill-plus-wide-stroke would paint.
function traceExpandedHull(hull,pad){
  const count=hull.length;
  ctx.beginPath();
  for(let index=0;index<count;index++){
    const previous=hull[(index+count-1)%count],vertex=hull[index],next=hull[(index+1)%count];
    const turn=(vertex.x-previous.x)*(next.y-vertex.y)-(vertex.y-previous.y)*(next.x-vertex.x);
    const inAngle=Math.atan2(-(vertex.x-previous.x),vertex.y-previous.y);
    const outAngle=Math.atan2(-(next.x-vertex.x),next.y-vertex.y);
    if(turn>=0){ctx.arc(vertex.x,vertex.y,pad,inAngle,outAngle,true);continue;}
    const n1x=Math.cos(inAngle),n1y=Math.sin(inAngle),n2x=Math.cos(outAngle),n2y=Math.sin(outAngle);
    const dot=1+n1x*n2x+n1y*n2y;
    if(dot<.2){ctx.lineTo(vertex.x+n1x*pad,vertex.y+n1y*pad);ctx.lineTo(vertex.x+n2x*pad,vertex.y+n2y*pad);continue;}
    ctx.lineTo(vertex.x+(n1x+n2x)*pad/dot,vertex.y+(n1y+n2y)*pad/dot);
  }
  ctx.closePath();
}
// In cluster focus only the focused capability's region reads at full
// strength; the others recede with their nodes.
const hullTier = c => clusterFocus&&c!==clusterFocus?HULL_DIM_TIER:1;
function drawCapabilityRegions(){
  const hulls=capabilityHulls();
  if(!hulls.length)return;
  const frictionMarked=frictionMarkedIds();
  ctx.font=hullLabelFont();ctx.textAlign='center';ctx.textBaseline='middle';
  for(const {c,title,hull,pad,label} of hulls){
    const tier=depthCluster!=null&&c!==depthCluster ? .16 : hullTier(c);
    // A third toward the ink so the fill reads on the sky in either theme.
    const color=rgbCss(mixA(capabilityColor(c),RGB.ink,C.fuiMode?.65:.3));
    ctx.globalAlpha=(C.map?.region??HULL_ALPHA)*tier;ctx.fillStyle=color;
    traceExpandedHull(hull,pad);ctx.fill();
    if(frictionMarked.has('capability:'+c)){
      ctx.globalAlpha=.88*tier;ctx.strokeStyle=C.conflict;ctx.lineWidth=2;
      traceExpandedHull(hull,pad+4);ctx.stroke();
    }
    if(C.fuiMode){ctx.globalAlpha=.27*tier;ctx.strokeStyle=color;ctx.lineWidth=1;ctx.stroke();}
    if(!label)continue;
    ctx.globalAlpha=(C.map?.labelAlpha??(C.fuiMode?.9:HULL_LABEL_ALPHA))*tier;
    if(C.map?.labelFont)ctx.fillStyle=rgbCss(RGB.ink);
    ctx.fillText(title,label.x,label.y);
    if(!label.leader)continue;
    ctx.globalAlpha=HULL_LABEL_ALPHA*tier*.6;ctx.strokeStyle=color;ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(label.leader.x0,label.leader.y0);ctx.lineTo(label.leader.x1,label.leader.y1);ctx.stroke();
  }
  ctx.globalAlpha=1;
}
// Cache the optical response of a point light. A feathered edge with a
// faint lip keeps overlapping distant points legible at different depths.
const apertureCache=new Map();
let cyberDepth=backgroundPanelState.depth/100;
function applyCyberDepth(value,{persist=false,interact=false}={}){
  const depth=Math.max(0,Math.min(100,Math.round(Number(value)||0)));
  cyberDepth=depth/100;backgroundPanelState.depth=depth;backgroundPanelState.depthLabel=depth?depth+'%':'Off';
  renderBackgroundPanel();if(interact)markInteraction();
  if(persist){try{localStorage.setItem(depthKey,String(depth));}catch(_){}}
}
let depthCluster=null,wheelAnchor=-1;
function apertureSprite(rgb){
  const key=rgb.join(',');
  if(apertureCache.has(key))return apertureCache.get(key);
  const disk=document.createElement('canvas');disk.width=disk.height=80;
  const g=disk.getContext('2d'),light=g.createRadialGradient?.(40,40,0,40,40,40);
  if(!light)return null;
  for(const [r,alpha] of [[0,.82],[.24,.56],[.49,.45],[.57,.52],[.64,.3],[.76,.08],[1,0]])
    light.addColorStop(r,'rgba('+key+','+alpha+')');
  g.fillStyle=light;g.fillRect(0,0,80,80);
  if(apertureCache.size>=64)apertureCache.clear();
  apertureCache.set(key,disk);return disk;
}
// Light where two nodes overlap on screen: a hot core with a wide, thin lens
// streak. One cached sprite serves every glare, so a frame only pays for blits.
let glareSprite=null,glareInk='';
function glareLight(){
  const key=mixA(RGB.ink,[255,255,255],.6).join(',');
  if(glareInk===key)return glareSprite;
  const light=document.createElement('canvas');light.width=256;light.height=64;
  const g=light.getContext('2d');
  if(!g.createRadialGradient)return null;
  const glow=(rx,ry,stops)=>{
    g.setTransform(rx,0,0,ry,128,32);
    const fill=g.createRadialGradient(0,0,0,0,0,1);
    for(const [r,alpha] of stops)fill.addColorStop(r,'rgba('+key+','+alpha+')');
    g.fillStyle=fill;g.fillRect(-1,-1,2,2);
  };
  g.globalCompositeOperation='lighter';
  glow(32,32,[[0,1],[.14,.6],[.4,.2],[1,0]]);
  glow(128,3.5,[[0,1],[.3,.42],[1,0]]);
  glareInk=key;glareSprite=light;return light;
}
function drawOverlapGlare(indices){
  const light=C.fuiMode==='cyber'?glareLight():null;
  if(!light)return;
  ctx.globalCompositeOperation='lighter';
  for(const {x,y,strength,size,alpha} of overlapGlares(indices,P,nodeRadius)){
    const h=Math.min(110,size*(2+2*strength));
    ctx.globalAlpha=alpha;
    ctx.drawImage(light,x-h*1.7,y-h/2,h*3.4,h);
  }
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
}
function apertureRadius(i){
  // Measure in scene units. A change in camera depth has twice the weight
  // of a lateral move. Panning the view never changes the focus distance.
  const anchor=sel>=0?sel:wheelAnchor,center=P[anchor];
  const dx=P[i].sceneX-(center?.sceneX??0),dy=P[i].sceneY-(center?.sceneY??0);
  const dz=P[i].d-(center?.d??0);
  const distance=Math.sqrt(.25*(dx*dx+dy*dy)+dz*dz);
  const falloff=distance/(distance+115);
  return 2+cyberDepth*(2.5+16*falloff)*Math.min(2.3,Math.sqrt(zoom));
}
// Estimate overlapping light on a coarse grid. Splat and sample smoothly so
// a dense group stays dim as the camera moves across a cell boundary.
const lightCell=22;
let lightGrid=new Float32Array(0),lightStride=0;
function localLight(p,add=false){
  const x=p.x/lightCell,y=p.y/lightCell,ix=Math.floor(x),iy=Math.floor(y);
  const k=iy*lightStride+ix,j=k+lightStride,u=x-ix,v=y-iy;
  const a=(1-u)*(1-v),b=u*(1-v),c=(1-u)*v,d=u*v;
  if(add){
    lightGrid[k]+=a;lightGrid[k+1]+=b;lightGrid[j]+=c;lightGrid[j+1]+=d;
    return;
  }
  // Subtract this point's own contribution so a single light never flickers.
  return Math.max(0,a*(lightGrid[k]-a)+b*(lightGrid[k+1]-b)+c*(lightGrid[j]-c)+d*(lightGrid[j+1]-d));
}
function depthOfField(){
  // Start on selection, then deepen on zoom. For a pinch with no selection,
  // use the item at the gesture instead of comparing empty cluster names.
  const anchor=sel>=0?sel:wheelAnchor,story=DATA.nodes[anchor];
  const active=sel>=0||zoom>1.08&&wheelAnchor>=0;
  depthCluster=C.fuiMode!=='cyber'||!cyberDepth||dependencyFocus||questionFocusActive()?null:clusterFocus??(active?story?.c:null);
  if(depthCluster==null){
    for(const p of P)p.distant=false;
    return false;
  }
  const preview=sel>=0?nodePathPreview:null;
  const focus=clusterFocus===null?story:null;
  const neighbors=focus&&!focus.group&&!focus.c?new Set([...nbr[anchor].up,...nbr[anchor].dn]):null;
  lightStride=Math.ceil(W/lightCell)+2;
  const size=lightStride*(Math.ceil(H/lightCell)+2);
  if(lightGrid.length<size)lightGrid=new Float32Array(size);
  else lightGrid.fill(0,0,size);
  let distant=false;
  for(let i=0;i<P.length;i++){
    const p=P[i];
    const outside=neighbors?!neighbors.has(i):focus?.group?DATA.nodes[i].group!==focus.group:DATA.nodes[i].c!==depthCluster;
    p.distant=p.on&&outside&&i!==anchor&&i!==hover&&!preview?.includes(i)&&!selectedDirect(i);
    if(p.distant)localLight(p,true);
    distant||=p.distant;
  }
  return distant;
}
function paintDefocused(i){
  const p=P[i],rgb=nodeColor(DATA.nodes[i]),disk=apertureSprite(rgb);
  if(!disk)return;
  const r=apertureRadius(i),exposure=1/Math.sqrt(1+.7*localLight(p));
  // Cap luminance in dense regions. Broad discs spread the same light
  // over more pixels and should be quieter than small glints.
  ctx.globalAlpha=exposure*Math.min(.34,3.5/r)*(searchTerms.length&&!searchMatches[i] ? .32 : 1);
  ctx.drawImage(disk,p.x-r,p.y-r,r*2,r*2);
}
// Reading a row temporarily brings the corresponding route into focus.
// Arrows follow the stored edge direction, including for upstream rows.
function drawNodePath(){
  if(sel<0||!nodePathPreview)return;
  ctx.save();ctx.lineWidth=2;ctx.strokeStyle=C.active;ctx.fillStyle=C.active;ctx.globalAlpha=1;
  ctx.setLineDash([]);
  for(const [k,i] of nodePathPreview.entries()){
    const b=P[i];if(!b.on)continue;
    const r=nodeRadius(i)*1.65+4;
    ctx.beginPath();ctx.arc(b.x,b.y,r,0,7);ctx.stroke();
    const j=nodePathPreview[k-1],a=P[j];if(!a?.on)continue;
    const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy),start=nodeRadius(j)*1.65+4;
    if(d<=r+start+8)continue;
    ctx.save();ctx.translate(a.x,a.y);ctx.rotate(Math.atan2(dy,dx));
    ctx.beginPath();ctx.moveTo(start,0);ctx.lineTo(d-r,0);ctx.stroke();
    ctx.beginPath();ctx.moveTo(d-r,0);ctx.lineTo(d-r-8,-4);ctx.lineTo(d-r-8,4);ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}
// Label one real input and one direct consequence. Keep the rest in the
// dossier. Never put a caption over a sharp glyph, or imply an off-map edge.
// At most two real buttons, positioned by the map. The paint loop only
// writes a transform when the projected location actually changes.
const captionButtons=[];
function placeCaption(slot,x,y,width,i,label,input){
  let button=captionButtons[slot];
  if(!button){
    button=document.createElement('button');button.type='button';button.className='path-caption';
    button.innerHTML='<strong></strong><span></span>';
    document.body.appendChild(button);captionButtons[slot]=button;
  }
  button.placed=true;
  const key=[sel,i,label,input,width].join('/');
  if(button.captionKey!==key){
    button.captionKey=key;
    button.style.width=width+'px';button.classList.toggle('input',input);
    button.firstElementChild.textContent=label+' ↗';
    button.lastElementChild.textContent=DATA.nodes[i].t;button.title=DATA.nodes[i].t;
    const root=sel;
    button.onclick=()=>{
      if(sel===root&&nodeInspector?.root===root)nodeInspector.inspect?.(i,input?[i,root]:[root,i]);
    };
  }
  if(button.hidden)button.hidden=false;
  const position='translate('+Math.round(x)+'px,'+Math.round(y)+'px)';
  if(button.position!==position){button.position=position;button.style.transform=position;}
}
function drawLinkLabels(bounds,order){
  if(sel<0||!P[sel].on||!zoomReturn||dependencyFocus||!linkLabels.length)return;
  const width=Math.min(212,Math.floor((bounds.right-bounds.left)/2)-40);
  if(width<125)return;
  const placed=[];
  ctx.save();ctx.textAlign='left';ctx.textBaseline='middle';ctx.setLineDash([]);
  let incoming=false,outgoing=false;
  for(const {i,label,input} of linkLabels){
    if(incoming&&outgoing)break;
    if(input?incoming:outgoing)continue;
    const p=P[i];
    if(!p.on||p.distant||nodePathPreview&&!nodePathPreview.includes(i))continue;
    const preferred=p.x<P[sel].x?-1:1;
    place:for(const side of [preferred,-preferred])for(const offset of [-48,48,-104,104]){
      const y=p.y+offset-19,x=side===1?p.x+36:p.x-width-36;
      if(x<bounds.left+6||x+width>bounds.right-6||y<bounds.top+6||y+38>bounds.bottom-6||
        placed.some(box=>Math.abs(box.y-y)<44&&Math.abs(box.x-x)<width+8))continue;
      if(order.some(j=>{
        const q=P[j];if(q.distant)return false;
        const r=nodeRadius(j)*1.7+5;
        return q.x+r>x&&q.x-r<x+width&&q.y+r>y&&q.y-r<y+38;
      }))continue;
      if(input)incoming=true;else outgoing=true;
      placed.push({x,y});
      const end=side===1?x:x+width;
      ctx.strokeStyle=C.active;ctx.lineWidth=1;ctx.globalAlpha=.8;
      ctx.beginPath();ctx.moveTo(p.x,p.y+Math.sign(offset)*nodeRadius(i));
      ctx.lineTo(p.x+side*22,y+19);ctx.lineTo(end,y+19);ctx.stroke();
      placeCaption(placed.length-1,x,y,width,i,label,input);
      break place;
    }
  }
  ctx.restore();
}
// Fades what one canvas holds so far, evenly, whatever drew it. Behind an open question nothing of it stays.
function knockBack(context,keep=questionPanelActive()?0:QUESTION_KNOCKBACK){
  context.save();context.globalCompositeOperation='destination-out';
  context.globalAlpha=1-keep;context.fillStyle='#000';
  context.fillRect(0,0,W,H);context.restore();
}
function draw(){
  // Another view lies over the map. It is painted in the first frame it is shown again.
  if(cv.hidden)return;
  bgctx.clearRect(0,0,W,H);nodeCtx.clearRect(0,0,W,H);ctx=bgctx;
  const bounds=canvasInteractionBounds();
  const paint=glassPaintBounds(bounds);
  for(const context of [bgctx,nodeCtx]){
    context.save();context.beginPath();context.rect(paint.left,bounds.top,
      Math.max(0,paint.right-paint.left),Math.max(0,bounds.bottom-bounds.top));context.clip();
  }
  const directSet=selectedLinks(true);
  depthOfField();
  drawCapabilityRegions(bounds);
  const activeWave=reducedMotion?.5:.5+.5*Math.sin(performance.now()/300);
  const pulse=reducedMotion?.78:.55+.45*activeWave;
  const xWave=reducedMotion?.5:.5+.5*Math.sin(performance.now()/620);
  const fog=1;
  questionRingFractions=reducedMotion?[.72,.9]:[.62+.12*activeWave,.82+.16*activeWave];
  // A shown chain is the selection's emphasis: every story and edge in it.
  const chain=dependencyFocus?.root===sel?dependencyFocus.indices:
    (dependencyPeriphery?.indices||null);
  const selSet = new Set(chain||[]);
  const chainSet=new Set(selSet);
  if(directSet)for(const i of directSet)selSet.add(i);
  const marks=[],directLines=[],origin=sel>=0?selectedLinkOrigin(bounds):null;
  // Hard dependencies are solid. Active endpoints add steady context only;
  // an explicit relatedStoryIds overlay below is what actually pulses.
  const questionMode=questionFocusActive();
  const asksOwner=i=>(DATA.nodes[i].oq||[]).length>0;
  const answering=questionPanelActive();
  const forward=i=>focusStory(DATA.nodes[i],answering);
  // With only Tests or In review on, a question is not what the owner asked to see.
  const asksForward=i=>asksOwner(i)&&forward(i);
  // Searching for something else never fades the question being answered.
  const searchFaded=i=>searchTerms.length>0&&!searchMatches[i]&&!inDependencyFocus(i)&&!(i===sel&&asksOwner(i));
  // Faded stories keep their trails; outside question focus a filter still hides them.
  const trailShown=questionMode?canvasVisible:visible;
  for (const [a,b] of DATA.edges){
    const direct=sel>=0&&(a===sel||b===sel);
    const endpoint=direct?selectedLinkEndpoint(a===sel?b:a,origin,bounds,marks):null;
    if ((!P[a].on || !P[b].on)&&!direct) continue;
    const asked=questionMode&&(asksForward(a)||asksForward(b));
    const lit = direct || chainSet.has(a) && chainSet.has(b);
    const activeCount=Number(activeNode(a))+Number(activeNode(b));
    if (!direct&&!((lens.structure||chain)&&lit) && !activeCount && !asked) continue;
    ctx.setLineDash([]); ctx.lineWidth=lit?1.5:(activeCount===2?2:1);
    ctx.strokeStyle = lit ? C.shipped : C.active;
    const searchEdgeDim=searchTerms.length>0&&!searchMatches[a]&&!searchMatches[b]&&!(chain&&lit);
    const edgeTier=direct||inDependencyFocus(a)||inDependencyFocus(b)?1:
      Math.min(clusterTier(DATA.nodes[a].c),clusterTier(DATA.nodes[b].c));
    ctx.globalAlpha = (lit ? .9 : (asked||activeCount===2?.62:.27))*(searchEdgeDim&&!direct?.16:1)*edgeTier;
    if(!direct&&(P[a].distant||P[b].distant))ctx.globalAlpha*=.22;
    const start=direct?endpoint.start:P[a],end=direct?endpoint.end:P[b];
    if(direct&&questionMode)directLines.push([start,end,[],ctx.strokeStyle,ctx.globalAlpha]);
    strokeStoryLink(start,end,a,b,direct);
    if(!direct&&answering&&lit)directLines.push([start,end,[],ctx.strokeStyle,ctx.globalAlpha]);
    if(lit&&dependencyPeriphery&&(dependencyPeriphery.pulled.has(a)||dependencyPeriphery.pulled.has(b))){
      ctx.save();ctx.globalAlpha=.92;ctx.fillStyle=C.active;ctx.font=mapFont('10px system-ui');
      ctx.textAlign='center';ctx.textBaseline='bottom';
      ctx.fillText('Story waits for / dependency',(P[a].x+P[b].x)/2,(P[a].y+P[b].y)/2-4);ctx.restore();
    }
  }
  // Nonblocking relations remain dashed, including their active endpoint context.
  ctx.setLineDash([4,4]);
  for (const [a,b] of (DATA.relations||[])){
    const direct=sel>=0&&(a===sel||b===sel);
    const endpoint=direct?selectedLinkEndpoint(a===sel?b:a,origin,bounds,marks):null;
    if ((!P[a].on || !P[b].on)&&!direct) continue;
    const lit=direct;
    const activeCount=Number(activeNode(a))+Number(activeNode(b));
    const asked=questionMode&&(asksForward(a)||asksForward(b));
    if (!lit&&!activeCount&&!asked) continue;
    ctx.lineWidth=lit?1.5:(activeCount===2?2:1);
    const searchEdgeDim=searchTerms.length>0&&!searchMatches[a]&&!searchMatches[b];
    ctx.strokeStyle = C.active; ctx.globalAlpha = (lit?.75:(asked||activeCount===2?.55:.22))*(searchEdgeDim&&!direct?.16:1)*(direct?1:Math.min(clusterTier(DATA.nodes[a].c),clusterTier(DATA.nodes[b].c)));
    if(!direct&&(P[a].distant||P[b].distant))ctx.globalAlpha*=.22;
    const start=direct?endpoint.start:P[a],end=direct?endpoint.end:P[b];
    if(direct&&questionMode)directLines.push([start,end,[4,4],ctx.strokeStyle,ctx.globalAlpha]);
    strokeStoryLink(start,end,a,b,direct);
  }
  // Straight agent trails connect only explicit chronological checkpoints.
  // They are not dependency edges and never bridge across a filtered point.
  if(lens.activity){
    ctx.setLineDash([]);
    for(const trail of (DATA.agentTrails||[])){
      const color=agentTrailColor(trail.agent),points=trail.points||[];
      for(let step=1;step<points.length;step++){
        const a=points[step-1].n,b=points[step].n;
        // Offscreen endpoints are not filtered endpoints. The canvas clip keeps
        // crossing segments visible as orbiting moves their nodes behind chrome.
        if(a==null||b==null||!P[a]||!P[b]||!trailShown(DATA.nodes[a])||!trailShown(DATA.nodes[b]))continue;
        if(![P[a].x,P[a].y,P[b].x,P[b].y].every(Number.isFinite))continue;
        const recency=step/Math.max(1,points.length-1);
        const previous=(step-1)/Math.max(1,points.length-1);
        const searchEdgeDim=searchTerms.length>0&&!searchMatches[a]&&!searchMatches[b];
        const alpha=.12+.76*recency*recency;
        const startAlpha=.12+.76*previous*previous;
        const gradient=ctx.createLinearGradient(P[a].x,P[a].y,P[b].x,P[b].y);
        const rgb=rgbOf(color).join(',');
        gradient.addColorStop(0,`rgba(${rgb},${startAlpha})`);
        gradient.addColorStop(1,`rgba(${rgb},${alpha})`);
        ctx.strokeStyle=gradient;ctx.lineWidth=1.4;ctx.globalAlpha=searchEdgeDim?.16:1;
        ctx.beginPath();ctx.moveTo(P[a].x,P[a].y);ctx.lineTo(P[b].x,P[b].y);ctx.stroke();
        trailArrow(P[a],P[b],color,alpha*(searchEdgeDim?.16:1));
      }
    }
  }
  // Rolling session history is a separate, time-bounded overlay. It never
  // changes graph topology or Story lifecycle state.
  if(typeof drawSessionHistory==='function')drawSessionHistory();
  // Explicit agent-work linkage pulses. It is not silently inferred from a hard
  // dependency or typed relation, so the overlay never claims evidence it lacks.
  if (lens.activity){
    ctx.setLineDash([2,6]); ctx.lineDashOffset=reducedMotion?0:-performance.now()/90;
    for (const [wi,b] of (DATA.workLinks||[])){
      const w=DATA.work[wi], a=w&&w.n;
      if (!freshWork(w)||a==null||!P[a].on||!P[b].on) continue;
      const searchEdgeDim=searchTerms.length>0&&!searchMatches[a]&&!searchMatches[b];
      ctx.strokeStyle=C.active; ctx.lineWidth=2.6; ctx.globalAlpha=pulse*(searchEdgeDim?.16:1);
      ctx.beginPath(); ctx.moveTo(P[a].x,P[a].y); ctx.lineTo(P[b].x,P[b].y); ctx.stroke();
    }
  }
  // Owner punts are light-magenta dashed pathways over the real dependency
  // graph. They stay quiet globally and brighten when either the punt or an
  // affected story is inspected, so impact is visible without becoming soup.
  ctx.setLineDash([3,5]);
  for(const [a,b,source] of puntImpactLinks){
    if(!P[a].on||!P[b].on)continue;
    const lit=sel===source||sel===a||sel===b||hover===source||hover===a||hover===b;
    const searchEdgeDim=searchTerms.length>0&&!searchMatches[a]&&!searchMatches[b];
    ctx.strokeStyle=C.owner;ctx.lineWidth=lit?2:1.2;ctx.globalAlpha=(lit?.7:.13)*(searchEdgeDim?.16:1);
    ctx.beginPath();ctx.moveTo(P[a].x,P[a].y);ctx.lineTo(P[b].x,P[b].y);ctx.stroke();
  }
  ctx.lineDashOffset=0;
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  // nodes, painter-sorted
  const foreground=i=>forward(i)||(answering?besideQuestion(i):Boolean(directSet?.has(i)));
  const order = DATA.nodes.map((_,i)=>i).filter(i=>P[i].on&&(!answering||foreground(i))).sort((a,b)=>
    (questionMode?(2*Number(forward(a))+Number(Boolean(directSet?.has(a))))-
      (2*Number(forward(b))+Number(Boolean(directSet?.has(b)))):0)||P[b].d-P[a].d);
  // Find the transition while painting, without an additional story scan.
  let knockAt=questionMode?order.length:-1;
  const frictionMarked=frictionMarkedIds();
  // Animated pulses and ambient echoes are paint only. Keeping them on the
  // pointer-transparent backdrop makes that architectural fact inspectable,
  // instead of relying on every future hit-test author to remember it.
  for(let position=0;position<order.length;position++){
    const i=order[position];
    if(questionMode&&knockAt===order.length&&foreground(i))knockAt=position;
    if(position===knockAt)knockBack(ctx);
    if(P[i].distant){paintDefocused(i);continue;}
    const p=P[i],n=DATA.nodes[i],rr=nodeRadius(i);
    const searchDim=searchFaded(i)&&!directSet?.has(i);
    const dim=(!questionMode&&sel>=0&&!selSet.has(i))||searchDim||(!directSet?.has(i)&&(outsideCluster(DATA.nodes[i])||(focusBackground(i)&&!inDependencyFocus(i))));
    const rgb=nodeColor(n),rec=lens.delivery&&n.rec&&!dim;
    if(rec){
      ctx.globalAlpha=.16;ctx.fillStyle=rgbCss(mixA(rgb,[255,255,255],.5));
      ctx.beginPath();ctx.arc(p.x,p.y,rr*2.6,0,7);ctx.fill();
    }
    if(n.g==='shipped'&&!dim){
      ctx.globalAlpha=.12;ctx.strokeStyle=rgbCss(rgb);ctx.lineWidth=1.5;
      trianglePath(p.x,p.y,p.s*2.45);ctx.stroke();
    }
    if(activeNode(i)&&!dim){
      ctx.globalAlpha=pulse;ctx.strokeStyle=C.active;ctx.lineWidth=1;
      ctx.beginPath();ctx.arc(p.x,p.y,rr*(reducedMotion?1.9:1.72+.58*activeWave),0,7);ctx.stroke();
      ctx.globalAlpha=reducedMotion?.12:.1+.22*activeWave;
      ctx.beginPath();ctx.arc(p.x,p.y,rr*(reducedMotion?2.45:2.35+.42*activeWave),0,7);ctx.stroke();
    }
    if(questionMode&&asksForward(i)&&!dim){
      ctx.globalAlpha=i===sel?.34:.2;ctx.fillStyle=C.owner;
      ctx.beginPath();ctx.arc(p.x,p.y,rr*(i===sel?2.9:2.3),0,7);ctx.fill();
    }
    if((questionMode?asksForward(i):actionableQuestion(i))&&!dim){
      const [innerRadius,outerRadius]=questionRingRadii(i);
      ctx.globalAlpha=reducedMotion?.72:.42+.48*activeWave;ctx.strokeStyle=C.owner;ctx.lineWidth=1.5;
      ctx.beginPath();ctx.arc(p.x,p.y,innerRadius,0,7);ctx.stroke();
      ctx.globalAlpha=reducedMotion?.1:.07+.18*activeWave;
      ctx.beginPath();ctx.arc(p.x,p.y,outerRadius,0,7);ctx.stroke();
    }
  }
  // No question story on screen (or none left): the loop never got there.
  if(knockAt===order.length)knockBack(ctx);
  // Question focus fades the backdrop in one operation; restore the selected
  // links afterwards so its knockback cannot erase their emphasis.
  for(const [start,end,dash,color,alpha] of directLines){
    ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.globalAlpha=alpha;
    ctx.beginPath();ctx.moveTo(start.x,start.y);ctx.lineTo(end.x,end.y);ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx=nodeCtx;
  for (let position=0;position<order.length;position++){
    const i=order[position],p=P[i];
    if(position===knockAt)knockBack(ctx);
    if(p.distant)continue;
    const n = DATA.nodes[i];
    const direct=directSet?.has(i);
    const searchDim = searchFaded(i)&&!direct;
    const dim = (!questionMode && sel>=0 && !selSet.has(i)) || searchDim || (!direct&&(outsideCluster(n) || (focusBackground(i)&&!inDependencyFocus(i))));
    let rgb = nodeColor(n);
    const rec = lens.delivery && n.rec && !dim;
    if (rec) rgb = mixA(rgb, [255,255,255], .55); // ★ next: brighter lightness
    const clusterActive=Boolean(capFocus||groupFocus)&&!outsideCluster(n);
    rgb=contrastNodeColor(dim?RGB.fade:rgb,dim?3.1:(clusterActive?7:4.5));
    if(!direct&&focusBackground(i)&&!inDependencyFocus(i))rgb=nodePaintColor(rgb,clusterTier(n.c),clusterTier(n.c));
    const col = rgbCss(rgb);
    const focusAlpha=(dim?.18:1)*(direct||inDependencyFocus(i)?1:clusterTier(n.c));
    ctx.globalAlpha = progressOpacity(n)*focusAlpha;
    const rr = nodeRadius(i);
    if(frictionMarked.has(n.id)){
      ctx.globalAlpha=dim?.38:.92;ctx.strokeStyle=C.conflict;ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(p.x,p.y,rr*1.92,0,7);ctx.stroke();
    }
    // Build one lifecycle path. Hollow/round nodes carry version in this same
    // stroke instead of acquiring a second concentric version circle.
    if(n.g==='shipped')trianglePath(p.x,p.y,rr);
    else if(n.g==='buggap')xPath(p.x,p.y,rr*.7);
    else {ctx.beginPath();ctx.arc(p.x,p.y,n.g==='specced'?rr*.85:rr,0,7);}
    if(n.g!=='specced'&&drawsHollowCircle(n)){ctx.fillStyle=col;ctx.fill();}
    ctx.globalAlpha=1;ctx.strokeStyle=col;
    if(C.map?.overprint&&!dim){ // a flat ink disc: overlaps darken or lighten like overprinting
      ctx.save();ctx.globalCompositeOperation=C.map.overprint;ctx.globalAlpha=.34*focusAlpha;ctx.fillStyle=col;
      ctx.beginPath();ctx.arc(p.x,p.y,rr*2.1,0,7);ctx.fill();ctx.restore();
      if(n.g==='shipped')trianglePath(p.x,p.y,rr);
      else if(n.g==='buggap')xPath(p.x,p.y,rr*.7);
      else {ctx.beginPath();ctx.arc(p.x,p.y,n.g==='specced'?rr*.85:rr,0,7);}
    }
    const outlineWidth=C.map?.outline??(clusterActive&&!dim?3:2.5);
    // Width, rather than opacity, preserves upstream's essential outline
    // contrast while conveying the release horizon on the shared circle.
    ctx.lineWidth=outlineWidth*(drawsHollowCircle(n)?Math.max(.35,versionOpacity(n)):1);
    ctx.stroke();
    // Non-circular glyphs retain a separate version ring.
    if(!drawsHollowCircle(n)){
      ctx.globalAlpha=versionOpacity(n)*focusAlpha; ctx.strokeStyle=col;ctx.lineWidth=1;
      ctx.beginPath(); ctx.arc(p.x,p.y,rr*1.16,0,7); ctx.stroke();
    }
    const testReview=latestTestReview(i);
    if(testReview&&!dim){
      const isC=testReview.risk==='C',visual=testReviewVisualState(testReview,{active:activeWave,slow:xWave,reduced:reducedMotion});
      const outcomeColor={pass:C.shipped,'expected-red':C.ready,'unexpected-fail':C.buggap,partial:C.active,inconclusive:C.specced,'infrastructure-failure':C.conflict,invalidated:C.buggap,cancelled:C.faint};
      ctx.globalAlpha=(visual.moving?(reducedMotion?.92:.42+.58*visual.wave):.86)*fog;
      ctx.strokeStyle=visual.snag?C.buggap:(visual.reviewing?C.owner:(outcomeColor[testReview.outcome]||C.active));ctx.lineWidth=visual.snag?4:(isC?3:1.7);ctx.setLineDash(visual.dash);
      const radius=rr*((isC?2.12:1.82)+(visual.preparing?.16:visual.reviewing?.08:visual.running?.24:0)*visual.wave);
      ctx.beginPath();ctx.arc(p.x,p.y,radius,0,7);ctx.stroke();ctx.setLineDash([]);
      if(testReview.outcome!=='pending'){ctx.globalAlpha=.96*fog;ctx.textAlign='center';ctx.textBaseline='middle';drawIndicatorGlyph(visual.outcomeBadge,outcomeColor[testReview.outcome]||C.owner,p.x+rr*1.7,p.y-rr*1.7,rr*.72,`700 ${Math.max(8,rr*.72)}px ui-monospace`);}
      if(reducedMotion&&visual.moving){ctx.globalAlpha=.98*fog;ctx.textAlign='center';ctx.textBaseline='middle';drawIndicatorGlyph(visual.stateLabel,visual.snag?C.buggap:C.owner,p.x-rr*1.7,p.y-rr*1.7,rr*.68,`700 ${Math.max(8,rr*.68)}px ui-monospace`);}
    }
    // Unknown assessed size gets a neutral dashed ring. It must not look like
    // XS merely because both are visually compact.
    if(!DATA.hasSizes&&sizeMode==='delivery'&&n.assess&&n.assess.band==null&&!dim){
      ctx.globalAlpha=.72;ctx.strokeStyle=C.faint;ctx.lineWidth=1;ctx.setLineDash([2,2]);
      ctx.beginPath();ctx.arc(p.x,p.y,rr*1.42,0,7);ctx.stroke();ctx.setLineDash([]);
    }
    if(sizeMode==='delivery'&&missingSize(n)&&!dim){
      ctx.globalAlpha=.8*focusAlpha;ctx.strokeStyle=col;ctx.lineWidth=1.5;ctx.setLineDash(missingSizeDash);
      ctx.beginPath();ctx.arc(p.x,p.y,rr+4,Math.PI*.15,Math.PI*.85);ctx.stroke();ctx.setLineDash(noDash);
    }
    // Accepted owner override: solid halo = promoted, dashed halo + slash =
    // punted. Downstream-affected nodes get a quieter dotted halo.
    const course=ownerCourse(i);
    if(course&&!dim){
      ctx.globalAlpha=course==='promoted'?.88:.72;ctx.strokeStyle=C.owner;ctx.lineWidth=1;
      ctx.setLineDash(course==='punted'?[4,3]:[]);
      ctx.beginPath();ctx.arc(p.x,p.y,rr*1.82,0,7);ctx.stroke();ctx.setLineDash([]);
      if(course==='promoted'){
        ctx.globalAlpha=.09;ctx.fillStyle=C.owner;ctx.beginPath();ctx.arc(p.x,p.y,rr*2.25,0,7);ctx.fill();
      }else{
        ctx.globalAlpha=.82;ctx.beginPath();ctx.moveTo(p.x-rr*1.18,p.y+rr*1.18);ctx.lineTo(p.x+rr*1.18,p.y-rr*1.18);ctx.stroke();
      }
    }else if(puntedBy[i].length&&!dim){
      ctx.globalAlpha=.3;ctx.strokeStyle=C.owner;ctx.lineWidth=1;ctx.setLineDash([1.5,3]);
      ctx.beginPath();ctx.arc(p.x,p.y,rr*1.42,0,7);ctx.stroke();ctx.setLineDash([]);
    }
    // Continuous proximity precedes the exact hit state, making small circles
    // discoverable without the old 1.7x hover-size jump.
    if(p.near>0&&!dim){
      ctx.globalAlpha=.035+.1*p.near; ctx.fillStyle=rgbCss(mixA(rgb,[255,255,255],.55));
      ctx.beginPath(); ctx.arc(p.x,p.y,rr*(1.45+.7*p.near),0,7); ctx.fill();
    }
    if(i===hover&&!dim){
      ctx.globalAlpha=.9; ctx.strokeStyle=rgbCss(mixA(rgb,RGB.ink,.8)); ctx.lineWidth=1.25;
      ctx.beginPath(); ctx.arc(p.x,p.y,rr*1.38,0,7); ctx.stroke();
    }
    if(i===sel){
      ctx.globalAlpha=1; ctx.strokeStyle=C.shipped; ctx.lineWidth=1.5;
      ctx.beginPath(); ctx.arc(p.x,p.y,rr*1.58,0,7); ctx.stroke();
    }
    if(railPrio.ready&&bulkSelection.has(i)){
      ctx.globalAlpha=.96;ctx.strokeStyle=C.owner;ctx.lineWidth=2;
      ctx.setLineDash([5,2]);ctx.beginPath();ctx.arc(p.x,p.y,rr*2.18,0,7);ctx.stroke();ctx.setLineDash([]);
    }
    if (rec){ // recommended-next: bright ring over its background glow
      ctx.globalAlpha = 1;
      ctx.strokeStyle = rgbCss(mixA(rgb,RGB.ink,.7)); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(p.x,p.y,rr*1.5,0,7); ctx.stroke();
    }
    if (activeNode(i) && !dim){
      // The static checkpoint arc is node information; the moving pulse is on bgcv.
      const progress=nodeProgress(i);
      if(progress.total>0){ ctx.globalAlpha=.95;ctx.strokeStyle=C.active;ctx.lineWidth=1;
        ctx.beginPath(); ctx.arc(p.x,p.y,rr*1.28,-Math.PI/2,
          -Math.PI/2+2*Math.PI*(progress.done/progress.total)); ctx.stroke(); }
    }
    const unresolved=ownerQuestions(i);
    // Circle-check marks are a static history trail: the newest overlaps the
    // story envelope and older verified progress fans along that same envelope.
    // Motion never carries it, and none of the badges can read as a peer node.
    if (lens.progress && !dim){
      const events=progressEvents(i);
      const markerBase=nodeBadgeRadius(rr);
      events.forEach((event,order)=>{
        const age=ageDays(event.at), hotWindow=Math.max(.01,(n.pg||{}).hotWindowDays||7);
        const brightness=Math.max(.18,1-age/hotWindow);
        const {x,y}=nodeBadgePoint(p,rr,markerBase,1,order);
        ctx.globalAlpha=brightness*.95; ctx.strokeStyle=C.active; ctx.lineWidth=1;
        ctx.beginPath(); ctx.arc(x,y,markerBase,0,7); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x-markerBase*.42,y);
        ctx.lineTo(x-markerBase*.08,y+markerBase*.32);
        ctx.lineTo(x+markerBase*.5,y-markerBase*.34); ctx.stroke();
      });
      const blocked=stall(i);
      if (blocked){
        // Staleness is evidence age, not an owner question. Keep it as a quiet
        // dashed ring in the next badge slot so the two concepts do not lie
        // with the same glyph.
        const ageRatio=Math.min(1,blocked.days/Math.max(1,blocked.maxDays));
        const radius=Math.min(10,markerBase*(1+.25*ageRatio));
        const {x,y}=nodeBadgePoint(p,rr,radius,-1,unresolved.length?1:0);
        ctx.globalAlpha=.9; ctx.strokeStyle=C.buggap; ctx.lineWidth=1;
        ctx.setLineDash([Math.max(1,radius*.38),Math.max(1,radius*.34)]);
        ctx.beginPath(); ctx.arc(x,y,radius,0,7); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }
  if(knockAt===order.length)knockBack(ctx);
  // Under the owner marks, so a glare never hides a decision. Quiet nodes
  // (dimmed, filtered or out of focus) do not flare.
  const dimmed=i=>(!questionMode&&sel>=0&&!selSet.has(i))||(!directSet?.has(i)&&(outsideCluster(DATA.nodes[i])||
    searchFaded(i)||(focusBackground(i)&&!inDependencyFocus(i))));
  // Glare and names paint after the knock-back, so only question stories get them.
  const lit=order.filter(i=>!P[i].distant&&!dimmed(i)&&(!questionMode||forward(i)));
  drawOverlapGlare(lit);
  // Behind the glass a node is ambient light, so selection does not dim it.
  const behind=P.flatMap((p,i)=>p.behind&&(!answering||foreground(i))&&!outsideCluster(DATA.nodes[i])&&!focusBackground(i)
    &&!(searchTerms.length&&!searchMatches[i])?[i]:[]);
  for(const i of behind){
    ctx.globalAlpha=.9*(questionMode&&!forward(i)?QUESTION_KNOCKBACK:1);
    const p=P[i],r=nodeRadius(i);ctx.fillStyle=rgbCss(nodeColor(DATA.nodes[i]));
    if(DATA.nodes[i].g==='shipped')trianglePath(p.x,p.y,r);else{ctx.beginPath();ctx.arc(p.x,p.y,r,0,7);}
    ctx.fill();
  }
  syncPanelFlares(lit.concat(questionMode?behind.filter(forward):behind));
  // Owner decisions use one centered, static X on a dedicated top layer.
  // Pulses and offset badges made the signal look like a neighboring Story;
  // letting ordinary nodes paint over the X made its advertised target lie.
  const waiting=[];
  for(const i of order){
    if(P[i].distant)continue;
    const p=P[i],rr=nodeRadius(i),unresolved=ownerQuestions(i);
    if(!unresolved.length||dimmed(i))continue;
    const faded=questionMode&&!forward(i);
    if(i!==sel&&!faded)waiting.push(i); // an open story already has the owner's attention
    ctx.globalAlpha=.95*(faded?QUESTION_KNOCKBACK:1);
    if(indicatorGlyphFits(rr*.72)){
      ctx.strokeStyle=C.owner;ctx.lineWidth=1.5;xPath(p.x,p.y,Math.max(4,rr*.72));ctx.stroke();
      if(unresolved.length>1){ctx.fillStyle=C.owner;ctx.font=`${Math.max(6,rr*.52)}px ui-monospace,monospace`;ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText(String(unresolved.length),p.x+rr*.82,p.y);}
    }else{
      const [ownerDot,countDot]=ownerQuestionDotPoints(p,rr);
      // One question keeps its dot centred; a count dot splits the pair apart.
      if(unresolved.length>1)drawIndicatorGlyph('•',C.owner,ownerDot.x,ownerDot.y,rr*.72,'');else drawIndicatorGlyph('•',C.owner,p.x,p.y,rr*.72,'');
      if(unresolved.length>1)drawIndicatorGlyph('•',C.owner,countDot.x,countDot.y,rr*.72,'');
    }
  }
  syncAttention(waiting,{...bounds,left:paint.left,right:paint.right});
  ctx=nodeCtx;ctx.globalAlpha=1;
  if(C.map?.nameFont)drawNodeNames(lit);
  drawNodePath();
  for(const button of captionButtons)button.placed=false;
  if(zoomReturn&&dossier.classList.contains('open'))drawLinkLabels(zoomReturn.bounds,order);
  for(const button of captionButtons)if(!button.placed&&!button.hidden)button.hidden=true;
  for(const context of [bgctx,nodeCtx])context.restore();
  syncDependencyPeriphery();
  // An open panel covers the whole map on a phone: no edge is left to mark.
  if(sel>=0||selectedLinkButtons.size||linkList)syncSelectedLinks(bounds.right-bounds.left>LINK_MARK.width?marks:[],bounds);
}
// Name stories where they are, for themes that ask for it. Nearest first, only
// where a name fits, and at most NODE_NAME_LIMIT so a large map stays quick.
const NODE_NAME_LIMIT=80;
const nodeNameWidths=new Map();
function drawNodeNames(lit){
  const font=C.map.nameFont,line=1.1*fontPixels(font)||14,cell=64,grid=new Map(),bounds=hullLabelBounds();
  const cells=(box,visit)=>{
    for(let x=Math.floor(box.x0/cell);x<=Math.floor(box.x1/cell);x++)
      for(let y=Math.floor(box.y0/cell);y<=Math.floor(box.y1/cell);y++)if(visit(x+','+y))return true;
    return false;
  };
  const add=box=>cells(box,key=>{const list=grid.get(key);if(list)list.push(box);else grid.set(key,[box]);return false;});
  const taken=(box,own)=>cells(box,key=>(grid.get(key)||[]).some(other=>other.i!==own&&rectsOverlap(box,other)));
  for(const i of lit){const p=P[i],r=nodeRadius(i)*1.16+1;add({x0:p.x-r,x1:p.x+r,y0:p.y-r,y1:p.y+r,i});}
  for(const hull of capabilityHulls())if(hull.label)add({...hull.label.box,i:-1});
  ctx.save();ctx.font=font;ctx.textAlign='left';ctx.textBaseline='middle';ctx.globalAlpha=.9;
  const epoch=font+C.map.fonts;
  if(nodeNameWidths.epoch!==epoch){nodeNameWidths.clear();nodeNameWidths.epoch=epoch;}
  let drawn=0;
  for(let at=lit.length-1;at>=0&&drawn<NODE_NAME_LIMIT;at--){
    const i=lit[at],p=P[i],name=DATA.nodes[i].t,reach=nodeRadius(i)*1.16+5;
    if(!nodeNameWidths.has(name))nodeNameWidths.set(name,ctx.measureText(name).width);
    const w=nodeNameWidths.get(name);
    for(const [x,y] of [[p.x+reach,p.y],[p.x-reach-w,p.y],[p.x-w/2,p.y-reach-line/2],[p.x-w/2,p.y+reach+line/2]]){
      const box={x0:x-2,x1:x+w+2,y0:y-line/2,y1:y+line/2,i:-1};
      if(box.x0<bounds.left||box.x1>bounds.right||box.y0<bounds.top||box.y1>bounds.bottom||taken(box,i))continue;
      add(box);ctx.fillStyle=ownerQuestions(i).length?C.owner:rgbCss(RGB.ink);ctx.fillText(name,x,y);drawn++;break;
    }
  }
  ctx.restore();
}
const snapCam = reducedMotion;
function restZoom(){
  const reach=Math.max(0,...Object.values(capReach));
  const radius=R+reach,bounds=hullLabelBounds();
  const target=.4*Math.min(bounds.right-bounds.left,bounds.bottom-bounds.top);
  if(!(radius>0)||!(target>0))return 1;
  let z=1;
  for(let step=0;step<8;step++){const F=900*z;z=target/(radius*F/(F+520));}
  return Math.min(3.4,Math.max(1,z));
}
// Repaint at the display rate only while the camera is moving or the viewer is
// interacting. An idle map repaints at IDLE_FRAME_MS, slow enough to be cheap and
// fast enough for the ambient pulses. An unconditional per-frame repaint kept
// Safari's GPU process above 300% CPU with the page merely open (2026-09-24).
const IDLE_AFTER_MS=1500, IDLE_FRAME_MS=125;
let lastInteractionAt=performance.now(), lastPaintAt=-Infinity;
const markInteraction=()=>{lastInteractionAt=performance.now();};
for(const type of ['pointerdown','pointermove','wheel','keydown','resize'])
  addEventListener(type,markInteraction,{capture:true,passive:true});
const cameraSettling=()=>Math.abs(vx)+Math.abs(vy)>1e-5
  ||Math.abs(clusterSpreadTarget-clusterSpread)>1e-3
  ||Math.abs(ct.x-cc.x)+Math.abs(ct.y-cc.y)+Math.abs(ct.z-cc.z)>1e-3;
function frame(now=performance.now()){
  const idle=!pointerDown&&!nodeFlight&&!cameraSettling()&&now-lastInteractionAt>IDLE_AFTER_MS;
  if(idle&&now-lastPaintAt<IDLE_FRAME_MS){requestAnimationFrame(frame);return;}
  // Behind another view nobody sees the map. Its camera still settles, and it is painted in the first frame it is shown again.
  lastPaintAt=cv.hidden?-Infinity:now;
  ry+=vy; rx+=vx; vx*=.9; vy*=.9;
  const e = snapCam ? 1 : .07; // ease the camera centre toward the visible centroid
  cc.x += (ct.x-cc.x)*e; cc.y += (ct.y-cc.y)*e; cc.z += (ct.z-cc.z)*e;
  stepClusterSpread();stepNodeFlight(now);
  if(!cv.hidden){project(); if(pointerActive&&!orbiting)updatePointerAt(pointerX,pointerY); draw();}
  // Another story, or none, ends the list of related stories there too.
  else if(linkList&&linkList.of!==sel)linkList=null;
  requestAnimationFrame(frame); }
// ---- input ----
// Turn the map about the selected story, or about the map's own centre when nothing is
// selected. The camera centre moves so the pivot keeps its exact place and depth on screen.
let mapCentre=null,turnedCentre=null;
function turnMap(yaw,pitch){
  if(ct!==turnedCentre)mapCentre={...ct}; // someone else aimed the camera since the last turn
  const pivot=sel>=0?spreadPos(DATA.nodes[sel]):ct===turnedCentre?mapCentre:null;
  if(!pivot||nodeFlight){ry+=yaw;rx+=pitch;return;}
  const cy=Math.cos(ry),sy=Math.sin(ry),cx=Math.cos(rx),sx=Math.sin(rx);
  ry+=yaw;rx+=pitch;
  const cy2=Math.cos(ry),sy2=Math.sin(ry),cx2=Math.cos(rx),sx2=Math.sin(rx);
  const swing=centre=>{
    const nx=pivot.x-centre.x,ny=pivot.y-centre.y,nz=pivot.z-centre.z;
    const x=nx*cy+nz*sy,flat=-nx*sy+nz*cy,y=ny*cx-flat*sx,depth=ny*sx+flat*cx,back=-y*sx2+depth*cx2;
    return {x:pivot.x-(x*cy2-back*sy2),y:pivot.y-(y*cx2+depth*sx2),z:pivot.z-(x*sy2+back*cy2)};
  };
  // The point the camera is easing toward swings too, so a glide under way still ends.
  setCc(swing(cc));setCt(turnedCentre=swing(ct));
}
let pointerDown=false, orbiting=false, downTarget=-1, lx=0, ly=0, downX=0, downY=0,
  pointerActive=false, pointerX=0, pointerY=0;
const orbitThreshold=6;
const hitDebugEnabled=/(?:^|[?&])hitdebug(?:=1|=true|&|$)/.test(location.search||'');
let hitDebugPanel=null,hitDebugLine=null;
const debugNodeLabel=index=>index>=0&&DATA.nodes[index]
  ?`${index}:${DATA.nodes[index].t}`:String(index);
function publishHitDebug(stage,event,extra={}){
  if(!hitDebugEnabled)return;
  if(!hitDebugPanel){
    hitDebugPanel=document.createElement('pre');hitDebugPanel.id='hitdebug';
    Object.assign(hitDebugPanel.style,{position:'fixed',left:'8px',bottom:'8px',zIndex:'99',
      maxWidth:'min(720px,calc(100vw - 16px))',maxHeight:'42vh',overflow:'auto',margin:'0',
      padding:'8px',border:'1px solid #ff5cff',borderRadius:'6px',background:'#090b10ee',
      color:'#f6d8ff',font:'11px/1.35 ui-monospace,monospace',pointerEvents:'none'});
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    Object.assign(svg.style,{position:'fixed',inset:'0',width:'100vw',height:'100vh',
      zIndex:'98',pointerEvents:'none'});
    hitDebugLine=document.createElementNS('http://www.w3.org/2000/svg','line');
    hitDebugLine.setAttribute('stroke','#00ffff');hitDebugLine.setAttribute('stroke-width','2');
    svg.appendChild(hitDebugLine);document.body.append(svg,hitDebugPanel);
  }
  const rect=cv.getBoundingClientRect(),target=extra.chosen??extra.opened??hover;
  const point=target>=0&&P[target]?P[target]:null;
  const receipt={stage,pointer:[event.clientX,event.clientY],offset:[event.offsetX,event.offsetY],
    canvas:[rect.left,rect.top,rect.width,rect.height],backing:[cv.width,cv.height],
    viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,
    visualViewport:visualViewport?[visualViewport.offsetLeft,visualViewport.offsetTop,
      visualViewport.width,visualViewport.height,visualViewport.scale]:null,
    hover:debugNodeLabel(hover),presented:debugNodeLabel(presentedHover),
    down:debugNodeLabel(downTarget),selected:debugNodeLabel(sel),
    target:point?[point.x,point.y]:null,
    delta:point?[point.x-event.clientX,point.y-event.clientY]:null,...extra};
  hitDebugPanel.textContent=JSON.stringify(receipt,null,2);window.__vizzerHitDebug=receipt;
  if(point){hitDebugLine.setAttribute('x1',event.clientX);hitDebugLine.setAttribute('y1',event.clientY);
    hitDebugLine.setAttribute('x2',point.x);hitDebugLine.setAttribute('y2',point.y);}
  document.title=`HIT ${stage} adv=${extra.advertised??presentedHover} geo=${extra.geometric??hover} open=${extra.opened??'-'} sel=${sel} p=${Math.round(event.clientX)},${Math.round(event.clientY)}`;
}
function capturePointer(e){
  if(e.pointerId==null||!cv.setPointerCapture)return;
  try{cv.setPointerCapture(e.pointerId);}catch(_error){}
}
function releasePointer(e){
  if(e.pointerId==null||!cv.releasePointerCapture)return;
  try{
    if(!cv.hasPointerCapture||cv.hasPointerCapture(e.pointerId))cv.releasePointerCapture(e.pointerId);
  }catch(_error){}
}
function updatePointerState(x,y){
  pointerActive=true; pointerX=x; pointerY=y;
  let best=-1,bestDistance=Infinity,bestDepth=Infinity;
  let questionGlyphBest=-1,questionGlyphPaintDistanceBest=Infinity,
    questionGlyphDepth=Infinity;
  let questionCenterBest=-1,questionCenterDistanceBest=Infinity,
    questionCenterPaintDistanceBest=Infinity,questionCenterDepth=Infinity;
  let paintBest=-1,paintDepth=Infinity,paintRank=0;
  // Question stories, then the selected story's links, paint over the faded map: they take the pointer there too.
  const questionMode=questionFocusActive(), answering=questionPanelActive();
  for(let i=0;i<P.length;i++){
    const p=P[i];
    // In capability focus the rest of the constellation is scenery. It stays
    // visibly contextual but cannot steal a hover or a click through the
    // selected capability.
    if(!p.on||(answering&&!besideQuestion(i))||(focusBackground(i)&&!inDependencyFocus(i)&&!selectedDirect(i))){p.near=0;continue;}
    const distance=Math.hypot(p.x-x,p.y-y), hitRadius=nodeHitRadius(i);
    p.near=Math.max(0,1-Math.max(0,distance-hitRadius)/32);
    if(distance<=hitRadius&&(distance<bestDistance-.25||(Math.abs(distance-bestDistance)<=.25&&p.d<bestDepth))){best=i;bestDistance=distance;bestDepth=p.d;}
    const rank=questionMode?2*Number(focusStory(DATA.nodes[i],answering))+Number(selectedDirect(i)):0;
    if(distance<=nodePaintRadius(i)&&(rank===paintRank?p.d<paintDepth:rank>paintRank)){
      paintBest=i;paintDepth=p.d;paintRank=rank;
    }
    if(ownerQuestions(i).length){
      const front=p.d-rank*1e6; // painted later, whatever its depth
      const glyphPaintDistance=questionGlyphPaintDistance(i,x,y);
      if(glyphPaintDistance<=2.5){
        // A deliberate center click owns its X even when another glyph crosses
        // there. Outside that small core, mirror the canvas: materially closer
        // stroke first, then front-most/later paint order. Center proximity is
        // not visible ownership at an overlapping endpoint.
        // Keep this genuinely central. A broader exception lets a nearby X's
        // center steal an exact endpoint that was painted in front of it.
        const centerCore=Math.min(.75,questionGlyphRadius(i)*.15);
        if(distance<=centerCore){
          const sameCenter=Math.abs(distance-questionCenterDistanceBest)<=.05;
          const samePaint=Math.abs(glyphPaintDistance-questionCenterPaintDistanceBest)<=.05;
          const sameDepth=Math.abs(front-questionCenterDepth)<=.05;
          if(distance<questionCenterDistanceBest-.05||(sameCenter&&
              (glyphPaintDistance<questionCenterPaintDistanceBest-.05||(samePaint&&
                (front<questionCenterDepth-.05||(sameDepth&&i>questionCenterBest)))))){
            questionCenterBest=i;questionCenterDistanceBest=distance;
            questionCenterPaintDistanceBest=glyphPaintDistance;questionCenterDepth=front;
          }
        }else{
          const sameStroke=Math.abs(glyphPaintDistance-questionGlyphPaintDistanceBest)<=.05;
          const sameDepth=Math.abs(front-questionGlyphDepth)<=.05;
          if(glyphPaintDistance<questionGlyphPaintDistanceBest-.05||(sameStroke&&
              (front<questionGlyphDepth-.05||(sameDepth&&i>questionGlyphBest)))){
            questionGlyphBest=i;questionGlyphPaintDistanceBest=glyphPaintDistance;
            questionGlyphDepth=front;
          }
        }
      }
    }
  }
  // The static X and node paint are interaction. Animated rings are attention
  // only on pointer-transparent bgcv and must never steal a nearby Story.
  // Generous invisible halos remain the final fallback for tiny nodes.
  setHover(questionCenterBest>=0?questionCenterBest:
    (questionGlyphBest>=0?questionGlyphBest:(paintBest>=0?paintBest:best)));
}
let downHistoryTarget=null,presentedHover=-1;
function presentPointerState(x,y){
  // The frame asks again without a move: a mark reached by keyboard keeps its name until the pointer moves.
  if(linkTipButton){if(linkTipPointer===x+','+y)return;linkTipButton=null;}
  const best=hover,tip=document.getElementById('tip');
  const workTrail=typeof historyTrailAtPointer==='function'
    ?historyTrailAtPointer(x,y,best):null;
  if(workTrail){
    const s=historySession(workTrail.session);
    tip.innerHTML=esc(s?.provider+' · '+s?.title)+
      `<small>${esc(historyDate(workTrail.timestamp))} · click for work, rationale and challenges</small>`;
    tip.style.display='block';tip.style.left=(x+14)+'px';tip.style.top=(y+10)+'px';
    cv.classList.add('hover-target');presentedHover=-1;return;
  }
  if(best>=0){
    if(presentedHover!==best){
      const n=DATA.nodes[best];
      const live=(n.aw||[]).map(wi=>DATA.work[wi]).filter(freshWork);
      const liveText=live.length?` · ${live.map(w=>w.total?w.done+'/'+w.total:'0/0').join(', ')} checkpoints`:'';
      const trailText=lens.progress&&progressText(n)?` · ${progressText(n)}`:'';
      const opacityText=` · ${Math.round(progressOpacity(n)*100)}% progress fill · ${Math.round(versionOpacity(n)*100)}% version ${versionChannelName(n)}`;
      const courseText=ownerCourseText(best)?` · owner ${ownerCourseText(best)}`:(puntedBy[best].length?` · affected by ${puntedBy[best].length} punt${puntedBy[best].length===1?'':'s'}`:'');
      const sizeText=missingSize(n)?' · size not recorded':'';
      tip.innerHTML=`${lens.delivery&&n.rec?icon('star-fill',true)+' ':''}${esc(n.t)}${sizeText}<small>${esc(n.st)} · ${esc(n.c.replace(/-/g,' '))}${esc(opacityText)}${esc(courseText)}${esc(liveText)}${esc(trailText)}</small>${nodeFlowMarkup(best)}`;
    }
    tip.style.display='block';positionNodeTip(tip,x,y,presentedHover!==best);
    cv.classList.add('hover-target');
  }else{
    tip.style.display='none';cv.classList.remove('hover-target');
  }
  presentedHover=best;
}
function updatePointerAt(x,y){updatePointerState(x,y);presentPointerState(x,y);}
function clearPointerState(){
  pointerActive=false;setHover(-1);presentedHover=-1;P.forEach(p=>{p.near=0;});
  const tip=document.getElementById('tip');if(tip)tip.style.display='none';
  cv.classList.remove('hover-target');
}
// A press within ordinary hand jitter belongs to the Story whose tooltip the UI
// is already advertising. Re-running dense-scene ranking first can silently
// replace that Story with a neighbor between hover and press.
function advertisedNodeAt(x,y){
  return pointerActive&&presentedHover>=0&&P[presentedHover]?.on&&
    Math.hypot(x-pointerX,y-pointerY)<=orbitThreshold?presentedHover:-1;
}
function cancelCanvasPress(e){
  pointerDown=false;orbiting=false;downTarget=-1;downHistoryTarget=null;cv.classList.remove('drag');
  releasePointer(e);
}
// The first release opens the dossier immediately. Preserve that pick across
// camera motion and the panel appearing under the pointer between clicks.
let lastNodePick=null,nodeFlight=null,zoomReturn=null;
function rememberNodePick(i,e){
  lastNodePick={i,x:e.clientX,y:e.clientY,covered:e.clientX>=dossier.getBoundingClientRect().left};
}
function repeatsPick(e){
  return lastNodePick&&lastNodePick.i===sel&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&
    Math.hypot(e.clientX-lastNodePick.x,e.clientY-lastNodePick.y)<=orbitThreshold;
}
// A native second click can land on a control the first click just revealed.
// Consume only that exact gesture, without disabling the panel or using a timer.
const coveredPick=e=>e.detail===2&&lastNodePick?.covered&&repeatsPick(e);
dossier.addEventListener('mousedown',e=>{
  // Suppress native word selection under the second press.
  if(coveredPick(e))e.preventDefault();
},true);
dossier.addEventListener('click',e=>{
  const zoomAgain=coveredPick(e);
  lastNodePick=null;
  if(!zoomAgain)return;
  e.preventDefault();e.stopImmediatePropagation();zoomPickedNode(sel);
},true);
addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.defaultPrevented&&zoomReturn&&!dossier.classList.contains('open')){
    e.preventDefault();dismissDossier();
  }
});
cv.addEventListener('mousedown',e=>{
  if(e.detail===2&&e.button===0&&repeatsPick(e)){
    downTarget=sel;downHistoryTarget=null;
  }
});
function zoomPickedNode(i,{magnify=true}={}){
  if(i!==sel||i<0)return;
  const bounds=hullLabelBounds();
  // A compact dossier occupies the entire map. Give the gesture the canvas
  // while retaining the selected story, so Escape still restores the view.
  if(bounds.right<=bounds.left&&W<=760){
    dossier.classList.remove('open');dossier.setAttribute('aria-hidden','true');
    document.documentElement.classList.remove('dossier-open');syncQuestionFocus();
    Object.assign(bounds,hullLabelBounds());
    cv.focus();
  }
  const top=document.getElementById('top')?.getBoundingClientRect?.().bottom;
  if(top>bounds.top&&top<bounds.bottom)bounds.top=top;
  if(bounds.right<=bounds.left)return;
  if(!zoomReturn)zoomReturn={zoom,panX,panY,ct:{...ct},cluster:clusterFocus};
  zoomReturn.bounds=bounds;
  const start={zoom,panX,panY,cc:{...cc}};
  // Moving to another story hands off the pivot without backing out.
  // If the first flight is still in progress, retain its destination scale.
  const target=magnify?Math.min(8,Math.max(DATA.nodes[i].group?3.8:2.6,zoom*1.7)):(nodeFlight?.target??zoom);
  const point=spreadPos(DATA.nodes[i]);
  setCt({x:point.x,y:point.y,z:point.z});
  nodeFlight={i,start,target,at:performance.now(),
    x:(bounds.left+bounds.right)/2-(W/2+40),y:(bounds.top+bounds.bottom)/2-H/2};
  clearPointerState();stepNodeFlight(nodeFlight.at);
}
function stepNodeFlight(now){
  if(!nodeFlight)return;
  const {i,start,target,at,x,y}=nodeFlight;
  if(sel!==i||zoomReturn.cluster!==clusterFocus){nodeFlight=null;return;}
  const t=reducedMotion?1:Math.min(1,Math.max(0,(now-at)/330)),ease=1-(1-t)**3;
  const lerp=(a,b)=>a+(b-a)*ease,point=spreadPos(DATA.nodes[i]);
  zoom=lerp(start.zoom,target);panX=lerp(start.panX,x);panY=lerp(start.panY,y);
  for(const axis of ['x','y','z']){
    ct[axis]=point[axis];cc[axis]=lerp(start.cc[axis],point[axis]);
  }
  if(t===1)nodeFlight=null;
}
function leaveNodeZoom(){
  lastNodePick=null;nodeFlight=null;
  if(zoomReturn&&zoomReturn.cluster===clusterFocus){
    zoom=zoomReturn.zoom;panX=zoomReturn.panX;panY=zoomReturn.panY;setCt(zoomReturn.ct);
    if(reducedMotion)setCc({...ct});
  }
  zoomReturn=null;
}
cv.addEventListener('pointerdown',e=>{
  // Only a primary press opens a story or orbits; others belong to the menu.
  if(e.button>0)return;
  const advertisedTarget=advertisedNodeAt(e.clientX,e.clientY);
  updatePointerState(e.clientX,e.clientY);const geometricTarget=hover;
  if(advertisedTarget>=0)setHover(advertisedTarget);
  presentPointerState(e.clientX,e.clientY);
  pointerDown=true;orbiting=false;downTarget=advertisedTarget>=0?advertisedTarget:hover;
  downHistoryTarget=typeof historyTrailAtPointer==='function'
    ?historyTrailAtPointer(e.clientX,e.clientY,downTarget):null;
  if(downHistoryTarget)downTarget=-1;
  downX=lx=e.clientX;downY=ly=e.clientY;
  publishHitDebug('down',e,{advertised:advertisedTarget,geometric:geometricTarget,chosen:downTarget,
    pointerType:e.pointerType||'unknown'});
  capturePointer(e);
});
cv.addEventListener('pointermove',e=>{
  if(pointerDown){
    if(!orbiting&&Math.hypot(e.clientX-downX,e.clientY-downY)>orbitThreshold){
      orbiting=true;downTarget=-1;cv.classList.add('drag');clearPointerState();
      document.getElementById('tip').style.display='none';
    }
    if(orbiting){turnMap((e.clientX-lx)*.005,(e.clientY-ly)*.005);vy=0;}
    lx=e.clientX;ly=e.clientY;
  }
  else {
    updatePointerAt(e.clientX,e.clientY);
    publishHitDebug('move',e,{chosen:hover,pointerType:e.pointerType||'unknown'});
  }
});
cv.addEventListener('pointerleave',()=>{if(!pointerDown){clearPointerState();document.getElementById('tip').style.display='none';}});
cv.addEventListener('pointerup',e=>{
  if(!pointerDown)return;
  lastNodePick=null;
  const wasOrbiting=orbiting;
  pointerDown=false;orbiting=false;cv.classList.remove('drag');
  releasePointer(e);
  if(!wasOrbiting){
    // Lock the nearest pointer-down target through harmless jitter and camera
    // easing. Re-hit-testing at release could select a neighboring front-most
    // node after the projection moved under the pointer.
    const target=downTarget;
    project();updatePointerAt(e.clientX,e.clientY);
    // Visibility was already proven when downTarget was captured. Requiring it
    // again after projection lets easing or a chrome boundary cancel a valid
    // press between pointer-down and pointer-up.
    if(downHistoryTarget){
      historyQueueClick(downHistoryTarget,e.clientX,e.clientY);downHistoryTarget=null;
    }else if(target>=0){if(openNode(target))rememberNodePick(target,e);}
    else if(typeof hitSessionHistory==='function'){
      const segment=hitSessionHistory(e.clientX,e.clientY);
      if(segment)historyQueueClick(segment,e.clientX,e.clientY);
    }
    publishHitDebug('up',e,{opened:target,pointerType:e.pointerType||'unknown'});
  }else{
    project();updatePointerAt(e.clientX,e.clientY);
    publishHitDebug('orbit-up',e,{opened:-1,pointerType:e.pointerType||'unknown'});
  }
  downTarget=-1;
});
cv.addEventListener('pointercancel',e=>{
  cancelCanvasPress(e);clearPointerState();
});
cv.addEventListener('dblclick',e=>{
  if(e.ctrlKey||e.metaKey||e.shiftKey||e.button>0)return;
  if(repeatsPick(e)){
    e.preventDefault();zoomPickedNode(sel);return;
  }
  updatePointerState(e.clientX,e.clientY);
  if(typeof historyDoubleClick==='function'&&historyDoubleClick(e.clientX,e.clientY,hover))e.preventDefault();
});
cv.addEventListener('wheel',e=>{ e.preventDefault();
  nodeFlight=null;
  if (e.ctrlKey){ // trackpad pinch arrives as ctrl+wheel
    if(sel<0&&!clusterFocus&&(wheelAnchor<0||zoom<=1.08||hover>=0)){
      let nearest=hover,best=Infinity;
      if(nearest<0)for(let i=0;i<P.length;i++){
        const p=P[i];if(!p.on)continue;
        const distance=(p.x-e.clientX)**2+(p.y-e.clientY)**2;
        if(distance<best){best=distance;nearest=i;}
      }
      wheelAnchor=nearest;
    }
    zoom = Math.min(clusterFocus||zoomReturn?8:3.4, Math.max(.45, zoom * (e.deltaY<0?1.06:.94)));
  } else if (e.metaKey){ // Command + two-finger scroll pans in screen space
    panX -= e.deltaX; panY -= e.deltaY;
  } else { // two-finger scroll orbits
    turnMap(e.deltaX*.0035,e.deltaY*.0035);
  }
  project();updatePointerAt(e.clientX,e.clientY);
},{passive:false});

// Other files change these through a setter: an imported variable is read-only.
function setZoom(value){return zoom=value;}
function setPanX(value){return panX=value;}
function setPanY(value){return panY=value;}

export {
  H, P, W, advertisedNodeAt, applyCyberDepth, cancelCanvasPress, canvasInteractionBounds, capabilityTitle,
  clearPointerState, ctx, cv, draw, frame, hullLabelFont, leaveNodeZoom, markInteraction, nodeRadius, panX,
  panY, project, questionGlyphRadius, restZoom, rx, ry, selectedLinkItems, setPanX, setPanY, setZoom, syncDependencyPeriphery,
  updatePointerState, zoom, zoomPickedNode, zoomReturn,
};

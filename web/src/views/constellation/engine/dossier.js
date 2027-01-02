import "./planning.js"; // runs first
import {
  ROUTE_VIEWS, clearDependencyFocus, clearDependencyPeriphery, clusterFocus, currentView, dependencyFocus,
  dependencyPeriphery, openDependencyPeriphery, openGroupDependencyPeriphery, questionTargetsStory, sel,
  setSel, syncQuestionFocus,
} from "./state.js";
import { clearRailContext, renderRail, revealNodeInRail, setRailPlanningAreaModels } from "./filters.js";
import {
  discussionContext, openCommentPanels, preflightDiscussionAuthority, questionEditor,
} from "./questions.js";
import {
  announceOwnerQuestion, leaveOwnerQuestions, navigateOwnerQuestion, questionNavigatorState,
} from "./question_navigation.js";
import { cv, leaveNodeZoom, zoomPickedNode, zoomReturn } from "./canvas.js";
import { renderCurrentView } from "./views.js";
import { applyAreaData, areaViews, drawPanel, scheduleAreaPoll } from "./panel.js";
import { closeReaderForSelection, readerShows } from "./story_reader.js";

// ---- dossier ----
function storyDeepLink(id){
  const raw=location.hash.replace(/^#/,'');
  const view=ROUTE_VIEWS.has(raw.split('?')[0])?raw.split('?')[0]:currentView;
  const query=(raw.includes('?')?raw.slice(raw.indexOf('?')+1):'').split('&')
    .filter(pair=>pair&&decodeURIComponent(pair.split('=',1)[0])!=='story');
  query.push(`story=${encodeURIComponent(id)}`);
  const base=String(location.href||location.pathname||'constellation.html').split('#',1)[0];
  return `${base}#${view}?${query.join('&')}`;
}
const dossier = document.getElementById('dossier'), dbody = document.getElementById('dbody'), dossierFooter = document.getElementById('dossierfooter'), dossierIdentity = document.getElementById('dossieridentity'), dossierResize = document.getElementById('dossierresize');
// ---- the header folds to a strip as the panel scrolls ----
// The panel keeps a gap as tall as the header, and the header slides up over it, so
// nothing below is laid out again and the text never jumps.
const dossierHead=document.getElementById('dossierhead'),dossierSliver=document.getElementById('dossiersliver');
const DOSSIER_SLIVER=40;
let dossierHeadHeight=0,dossierGap=0,dossierCloseLift=0;
function foldDossierHead(){
  const travel=Math.max(0,dossierHeadHeight-DOSSIER_SLIVER),shift=Math.max(0,Math.min(travel,dbody.scrollTop));
  // The title gives way to its one-line copy over the last stretch.
  const fold=travel?Math.max(0,1-(travel-shift)/Math.min(48,travel)):0;
  dossierHead.style.setProperty('--head-shift',`${shift}px`);
  dossierHead.style.setProperty('--head-fold',fold.toFixed(3));
  dossierHead.style.setProperty('--close-lift',`${dossierCloseLift*fold}px`);
  dossierHead.classList.toggle('folded',fold>=.5); // from here only the strip can be clicked
}
function measureDossierHead(){
  const height=dossierHead.offsetHeight;if(!height)return;
  const close=document.getElementById('close');
  dossierHeadHeight=dossierHead.clientHeight; // the theme's bottom rule stays below the strip
  dossierCloseLift=(DOSSIER_SLIVER-close.offsetHeight)/2-close.offsetTop;
  dossierSliver.style.paddingLeft=`${dossierIdentity.offsetLeft}px`;
  dbody.style.setProperty('--head-full',`${height}px`);
  // A header that grows or shrinks while the panel is scrolled must not move the text.
  if(dossierGap&&dbody.scrollTop>0)dbody.scrollTop+=height-dossierGap;
  dossierGap=height;
  foldDossierHead();
}
function fillDossierSliver(){
  const title=dossierIdentity.querySelector('h2')?.textContent||'',state=questionNavigatorState();
  // Hidden from assistive tech and the tab order: the header above has both.
  window.VizzerReact?.renderRegion?.('dossiersliver',{title,navigation:state},{step:navigateOwnerQuestion});
}
if(typeof ResizeObserver==='function'&&dossierHead&&dossierSliver){
  dbody.addEventListener('scroll',foldDossierHead,{passive:true});
  new ResizeObserver(measureDossierHead).observe(dossierHead,{box:'border-box'});
  new MutationObserver(fillDossierSliver).observe(dossierIdentity,{childList:true,subtree:true,characterData:true});
  // Tabbing back into the folded header brings it down again.
  dossierIdentity.addEventListener('keyup',event=>{if(event.key==='Tab')dbody.scrollTop=0;});
}
const DOSSIER_MIN=320,DOSSIER_MAX=720,DOSSIER_CANVAS_MIN=260,DOSSIER_COMPACT=760;
const dossierStorageKey=`vizzer:dossier-width:${document.title}`;
let dossierWidth=0,preferredDossierWidth=0,dossierResizeState=null,dossierUserSized=false;
function dossierWidthBounds(){
  return{min:DOSSIER_MIN,max:Math.max(DOSSIER_MIN,Math.min(DOSSIER_MAX,innerWidth-DOSSIER_CANVAS_MIN))};
}
function defaultDossierWidth(){
  const bounds=dossierWidthBounds();return Math.max(bounds.min,Math.min(bounds.max,innerWidth*.36));
}
function applyDossierWidth(value,{persist=false,remember=true}={}){
  const bounds=dossierWidthBounds(),parsed=Number(value);
  dossierWidth=Math.round(Math.max(bounds.min,Math.min(bounds.max,Number.isFinite(parsed)?parsed:defaultDossierWidth())));
  if(remember&&innerWidth>DOSSIER_COMPACT)preferredDossierWidth=dossierWidth;
  document.documentElement.style.setProperty('--dossier-width',`${dossierWidth}px`);
  dossierResize.setAttribute('aria-valuemin',String(bounds.min));
  dossierResize.setAttribute('aria-valuemax',String(bounds.max));
  dossierResize.setAttribute('aria-valuenow',String(dossierWidth));
  if(persist){try{sessionStorage.setItem(dossierStorageKey,String(dossierWidth));}catch(_){}}
}
let storedDossierWidth=null;try{storedDossierWidth=sessionStorage.getItem(dossierStorageKey);}catch(_){}
dossierUserSized=storedDossierWidth!==null;
if(dossierUserSized&&Number.isFinite(Number(storedDossierWidth)))preferredDossierWidth=Number(storedDossierWidth);
applyDossierWidth(storedDossierWidth||defaultDossierWidth());
dossierResize.addEventListener('pointerdown',event=>{
  if(innerWidth<=DOSSIER_COMPACT)return;
  event.preventDefault();dossierResize.setPointerCapture(event.pointerId);
  dossierResizeState={pointerId:event.pointerId,startX:event.clientX,startWidth:dossier.getBoundingClientRect().width};
  dossierResize.classList.add('dragging');
});
dossierResize.addEventListener('pointermove',event=>{
  if(!dossierResizeState||event.pointerId!==dossierResizeState.pointerId)return;
  applyDossierWidth(dossierResizeState.startWidth+dossierResizeState.startX-event.clientX);
});
function finishDossierResize(event){
  if(!dossierResizeState||event.pointerId!==dossierResizeState.pointerId)return;
  if(dossierResize.hasPointerCapture(event.pointerId))dossierResize.releasePointerCapture(event.pointerId);
  dossierResizeState=null;dossierResize.classList.remove('dragging');dossierUserSized=true;applyDossierWidth(dossierWidth,{persist:true});
}
dossierResize.addEventListener('pointerup',finishDossierResize);
dossierResize.addEventListener('pointercancel',finishDossierResize);
dossierResize.addEventListener('dblclick',()=>dismissDossier());
dossierResize.addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','Home'].includes(event.key)||innerWidth<=DOSSIER_COMPACT)return;
  event.preventDefault();const step=event.shiftKey?48:16;
  dossierUserSized=true;
  applyDossierWidth(event.key==='Home'?defaultDossierWidth():dossierWidth+(event.key==='ArrowLeft'?step:-step),{persist:true});
});
addEventListener('resize',()=>{
  // The compact layout is always full-width. Keep the desktop preference
  // intact so rotating a tablet or narrowing a window does not erase it.
  if(innerWidth<=DOSSIER_COMPACT)return;
  applyDossierWidth(dossierUserSized?(preferredDossierWidth||dossierWidth):defaultDossierWidth(),{remember:false});
});
// The other drawings show the selected story, or say that they do not hold it.
function showSelection(){if(['forest','garden','peaks'].includes(currentView))renderCurrentView();}
function dismissDossier({focusCanvas=true}={}){
  if(typeof questionEditor!=='undefined'&&questionEditor)return false;
  if(!closeReaderForSelection())return false;
  leaveNodeZoom();setSel(-1);clearDependencyFocus({restoreCamera:true});clearDependencyPeriphery({restoreCamera:true});
  if(typeof clearRailContext==='function')clearRailContext();
  // A closed panel has no counted question: reopening starts at the top.
  leaveOwnerQuestions();
  activePlanningArea=null;areaRequest++;
  dossier.classList.remove('open');
  dossier.setAttribute('aria-hidden','true');
  document.documentElement.classList.remove('dossier-open');
  syncQuestionFocus();
  window.VizzerReact?.clearPanel?.();
  showSelection();
  // The list may have closed in the meantime. Then the grove the owner is in takes the keyboard.
  const opener=storyOpener?.isConnected?storyOpener:storyOpener&&document.querySelector('.forest-list>li>[aria-current],.peaks-list>li>[aria-current]');storyOpener=null;
  if(focusCanvas)(opener||['forest','peaks'].includes(currentView)&&document.querySelector('.'+currentView+'-map canvas[role]')||cv).focus({preventScroll:!opener});
}
document.getElementById('close').onclick = ()=>dismissDossier();
addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!event.defaultPrevented&&dossier.classList.contains('open')&&!dossier.querySelector('.storyreaderpane')){
    event.preventDefault();dismissDossier();
  }
});
function refreshDossier(){
  if(sel>=0)openNode(sel,{inPlace:true});
}
function nodeTestReviews(i){
  return (DATA.nodes[i].tr||[]).map(ref=>(DATA.testReviews||[])[ref]).filter(Boolean);
}
function storyNeedsTestReview(n){
  return ['in review','in-review','review'].includes(String(n.st||'').toLowerCase())||n.g==='inreview';
}
function testDesignRequest(n){
  return (`Create a bounded adversarial test plan for ${n.id} — ${n.t}. `
    +`Start from every acceptance criterion and Definition of Done clause, map each to its production route and observable oracle, and attack blind spots. `
    +`Use attributable competitor evidence where relevant, and ask the owner when intended behavior is ambiguous. `
    +`Define one falsifiable goal, classify risk A/B/C, name exact selectors, fixtures, resources, time bounds, evidence gaps, snag handling, source boundary, executor, and falsifiers. `
    +`Risk B/C requires a separate testing-agent PASS for the exact packet before execution. `
    +`Canonical Story: ${n.p||'unknown'}. Acceptance criteria:\n${n.acx||'not authored'}\nDefinition of Done:\n${n.dod||'not authored'}`).slice(0,9800);
}
function activeTestDesignRequest(storyId,queue){
  const activeProvider=Object.entries(queue?.queues||{}).find(([,stories])=>stories.includes(storyId))?.[0];
  return (queue?.requests||[]).slice().reverse().find(request=>request.kind==='test-design'&&request.storyId===storyId&&request.state==='queued'&&request.provider===activeProvider);
}
async function queueTestDesignRequest(i,button){
  const n=DATA.nodes[i];if(!n)return;
  const prompt=testDesignRequest(n);
  try{
    button.disabled=true;button.textContent='Queuing…';const authority=await preflightDiscussionAuthority();
    const liveQuestions=(authority.questions||[]).filter(question=>questionTargetsStory(question,n.id)).map(question=>({id:question.id,fingerprint:question.fingerprint}));
    const response=await fetch('/api/discussions/queue',{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':discussionContext.csrfToken},body:JSON.stringify({expectedRevision:discussionContext.queue.revision,provider:'codex',storyId:n.id,questions:liveQuestions,request:{kind:'test-design',prompt}})});
    const body=await response.json();if(!response.ok)throw new Error(body.error||'test-design queue failed');discussionContext.queue=body.queue;
    button.textContent=body.changed?'Test review queued':'Already queued';refreshDossier();
  }catch(error){button.disabled=false;button.textContent='Queue test review';if(typeof toast==='function')toast(error.message||'Could not queue test review',true);}
  if(activeTestDesignRequest(n.id,discussionContext?.queue)){
    try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(prompt);}
    catch(error){if(typeof toast==='function')toast('Test review was queued, but the prompt could not be copied.',true);}
  }
}
// What a view opened the story from, or null for its map. Another story on the way, without an opener of its own, leaves it.
let storyOpener=null;
function openNode(i,{inPlace=false,opener}={}){
  activePlanningArea=null;areaRequest++;
  if(typeof questionEditor!=='undefined'&&questionEditor)return false;
  if(!Number.isInteger(i)||i<0||i>=DATA.nodes.length)return;
  // Fresh data is drawn under the reader. A choice closes it, unless it shows that very story.
  if(!inPlace){
    const isRead=sel===i&&readerShows(DATA.nodes[i].id);
    if(!isRead&&!closeReaderForSelection())return false;
    if(opener!==undefined)storyOpener=opener;
    if(isRead)return true;
  }
  const transfer=sel!==i&&zoomReturn&&zoomReturn.cluster===clusterFocus&&!dependencyFocus;
  if(sel!==i&&!transfer)leaveNodeZoom();
  if(dependencyFocus&&dependencyFocus.root!==i)clearDependencyFocus({restoreCamera:true});
  if(dependencyPeriphery&&!dependencyPeriphery.roots.has(i))clearDependencyPeriphery({restoreCamera:true});
  const changingStory=sel!==i;
  const previousScroll=inPlace&&sel===i?dbody.scrollTop:0;
  const previousScrollExtent=inPlace&&sel===i?(dbody.scrollHeight||0):0;
  if(changingStory&&typeof openCommentPanels!=='undefined')openCommentPanels.clear();
  setSel(i); const n = DATA.nodes[i];
  if(!inPlace&&!dependencyFocus)openDependencyPeriphery([i],{groupId:n.group||'',capability:n.c||''});
  if(!inPlace&&typeof revealNodeInRail==='function')revealNodeInRail(n);
  dbody.querySelector('[data-scroll-preserver]')?.remove();
  // Before drawing: question styling changes heights, and a step to a question scrolls to its card at once.
  // On a phone, zooming to the story puts its panel away; data that arrives later must not bring it back.
  if(!(inPlace&&!changingStory&&zoomReturn&&!dossier.classList.contains('open'))){
    dossier.classList.add('open');dossier.setAttribute('aria-hidden','false');
    document.documentElement.classList.add('dossier-open');
  }
  syncQuestionFocus();
  drawPanel('story',i);
  if(changingStory)showSelection();
  // Reconciliation can replace long question forms with compact answer cards.
  // Preserve the old scrollable extent until an explicit close/reopen, or the
  // browser clamps the requested scrollTop to zero and makes the drawer jump.
  if(previousScrollExtent>(dbody.scrollHeight||0)){
    const spacer=document.createElement('div');
    spacer.setAttribute('data-scroll-preserver','');spacer.setAttribute('aria-hidden','true');
    spacer.style.height=(previousScrollExtent-dbody.scrollHeight)+'px';
    spacer.style.pointerEvents='none';dbody.appendChild(spacer);
  }
  dbody.scrollTop=previousScroll;
  // Announce after the panel is exposed: a live region inside a hidden
  // subtree is not heard.
  requestAnimationFrame(announceOwnerQuestion);
  if(transfer)zoomPickedNode(i,{magnify:false});
  return true;
}

// Product-area discussions use repository files, read by the desktop timer.
let planningAreas=[], activePlanningArea=null, areaRequest=0;
const areaDrafts=new Map(),areaPending=new Map();
function planningAreaFor(capability,groupId){
  return planningAreas.find(area=>area.capability===capability&&(!groupId||area.groupId===groupId));
}
async function loadPlanningAreas(){
  if(!SERVED)return;
  try{
    const response=await fetch('/api/area-chat');
    if(!response.ok)return;
    planningAreas=(await response.json()).areas||[];
    renderPlanningAreaLinks();
  }catch(_){}
}
function renderPlanningAreaLinks(){
  setRailPlanningAreaModels(planningAreas.map(area=>({id:area.id,title:area.title})));
  renderRail();
}
async function openPlanningArea(id){
  if(!closeReaderForSelection())return false;
  const ticket=++areaRequest;activePlanningArea=id;setSel(-1);clearDependencyFocus({restoreCamera:true});clearDependencyPeriphery({restoreCamera:true});
  if(typeof leaveOwnerQuestions==='function')leaveOwnerQuestions();
  areaViews.delete(id);drawPanel('area',id);showSelection();
  dossier.classList.add('open');dossier.setAttribute('aria-hidden','false');document.documentElement.classList.add('dossier-open');
  try{
    const response=await fetch('/api/area-chat/'+encodeURIComponent(id));
    const area=await response.json();if(!response.ok)throw new Error(area.error||'Could not load discussion');
    if(ticket!==areaRequest||activePlanningArea!==id||!dossier.classList.contains('open'))return;
    applyAreaData(id,area);drawPanel('area',id);scheduleAreaPoll(id,ticket);
  }catch(error){if(ticket===areaRequest){areaViews.set(id,{error:error.message});drawPanel('area',id);}}
}
if(SERVED)setTimeout(loadPlanningAreas,0);

// Source hierarchy metadata is optional in the generic renderer. When it is
// present, its drawer is a read-only explanation of the same group filter the
// rail applies; it never invents plans or a foundation tier from dependencies.
function openHierarchyDetails(groupId){
  if(typeof questionEditor!=='undefined'&&questionEditor)return false;
  const group=(DATA.groups||[]).find(candidate=>candidate.id===groupId);if(!group)return;
  if(!closeReaderForSelection())return false;
  activePlanningArea=null;areaRequest++;setSel(-1);clearDependencyFocus();clearDependencyPeriphery();
  if(typeof leaveOwnerQuestions==='function')leaveOwnerQuestions();
  openGroupDependencyPeriphery(groupId);drawPanel('group',groupId);showSelection();
  dossier.classList.add('open');dossier.setAttribute('aria-hidden','false');document.documentElement.classList.add('dossier-open');
}

export {
  activePlanningArea, activeTestDesignRequest, applyDossierWidth, areaDrafts, areaPending, areaRequest,
  dbody, dismissDossier, dossier, dossierFooter, dossierIdentity, nodeTestReviews, openHierarchyDetails,
  openNode, openPlanningArea, planningAreaFor, queueTestDesignRequest, refreshDossier, storyDeepLink,
  storyNeedsTestReview,
};

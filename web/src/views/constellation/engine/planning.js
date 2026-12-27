import "./questions.js"; // runs first
import { ACCEPTED_PLAN, nodeById, ownerDeferred, ownerOrdered, ownerPromoted, sel } from "./state.js";
import { railAfterViewState, railPrio, railRerender, railSyncChecks } from "./rail_priority.js";
import { renderRail } from "./filters.js";
import { refreshDossier } from "./dossier.js";
import { draw } from "./canvas.js";

let planContext=null, planDraft=null, planAnalysis=null, planError='', planRationale='';
const bulkSelection=new Set();
let bulkAnalysis=null,bulkAction='promote',bulkError='';
// bulkOverride: the stories one menu action covers when the right-clicked row is
// NOT part of the selection; the selection itself is left exactly as it was.
// bulkBusy: '' | 'analyze' | 'apply' while a request is in flight.
// bulkApplied: set once an apply succeeded and the rank refresh is still owed.
let bulkOverride=null,bulkBusy='',bulkApplied=null,bulkRationale='',bulkRationaleEdited=false;
function bulkActiveIndexes(){return bulkOverride?bulkOverride.slice():[...bulkSelection];}
function bulkSelectionIds(){return bulkActiveIndexes().map(i=>DATA.nodes[i]?.id).filter(Boolean);}
function resetBulkAnalysis(){bulkAnalysis=null;bulkError='';bulkApplied=null;}
function clearBulkSelection(){
  if(!bulkActiveIndexes().length&&!document.getElementById('bulkplan'))return;
  // Closing a one-off menu action returns to the selection; otherwise clear it.
  if(bulkOverride)bulkOverride=null;else bulkSelection.clear();
  resetBulkAnalysis();renderBulkPopover();draw();scheduleBulkAnalyze();
}
function toggleBulkSelection(i){
  const n=DATA.nodes[i];if(!n?.id||n.foundation)return;
  if(bulkSelection.has(i))bulkSelection.delete(i);else bulkSelection.add(i);
  bulkOverride=null;resetBulkAnalysis();renderBulkPopover();draw();scheduleBulkAnalyze();
}
// The selection changed: re-analyze once it settles, so Apply always reflects
// exactly the stories that are selected.
let bulkAnalyzeTimer=null;
function scheduleBulkAnalyze(){
  clearTimeout(bulkAnalyzeTimer);bulkAnalyzeSeq++;
  if(bulkBusy==='analyze')bulkBusy='';
  if(SERVED&&bulkActiveIndexes().length)bulkAnalyzeTimer=setTimeout(()=>runBulkAnalyze(),250);
}
// Selection from the rail's checkboxes (range / select-all) adds to the same set.
function addBulkSelection(indexes){
  for(const i of indexes){const n=DATA.nodes[i];if(n?.id&&!n.foundation)bulkSelection.add(i);}
  bulkOverride=null;resetBulkAnalysis();renderBulkPopover();draw();scheduleBulkAnalyze();
}
// Filters or search changed: a story the person can no longer see must not be
// promoted. Returns how many were dropped. Collapsing an accordion is not a
// filter: it deliberately keeps the selection (the stories are still shown on
// expand), so callers pass filter/search visibility only.
function pruneBulkSelection(isVisible){
  const before=bulkSelection.size+(bulkOverride?bulkOverride.length:0);
  for(const i of [...bulkSelection])if(!isVisible(i))bulkSelection.delete(i);
  // In place: an apply in flight recognises its own override by identity.
  if(bulkOverride){bulkOverride.splice(0,bulkOverride.length,...bulkOverride.filter(i=>isVisible(i)));if(!bulkOverride.length)bulkOverride=null;}
  const dropped=before-bulkSelection.size-(bulkOverride?bulkOverride.length:0);
  if(dropped){resetBulkAnalysis();renderBulkPopover();draw();scheduleBulkAnalyze();}
  return dropped;
}
// The rail's right-click "Push to top". When the stories are the selection it
// acts on the selection; otherwise it acts on those stories only and keeps the
// selection untouched.
function startBulkPush(indexes){
  const valid=indexes.filter(i=>{const n=DATA.nodes[i];return n?.id&&!n.foundation;});
  const isSelection=valid.length===bulkSelection.size&&valid.every(i=>bulkSelection.has(i));
  bulkOverride=isSelection?null:valid;
  bulkAction='promote';resetBulkAnalysis();renderBulkPopover();draw();
  runBulkAnalyze(true);
}
const BULK_DEFAULT_RATIONALE={promote:'Pushed to the top of the planning order from the story list.',
  defer:'Deferred from the story list.',release:'Released from backlog from the story list.'};
const BULK_LABELS={promote:'Push to top',defer:'Defer',release:'Release from backlog'};
function bulkRationaleText(){return bulkRationaleEdited?bulkRationale:BULK_DEFAULT_RATIONALE[bulkAction];}
function bulkResultModel(){
  const bulk=bulkAnalysis?.bulk;
  const title=id=>{const i=nodeById.get(id);return i===undefined?id:DATA.nodes[i].t;};
  return{readOnly:!SERVED,error:bulkError,retry:Boolean(bulkApplied),
    busyText:bulkBusy?(bulkBusy==='apply'?'Applying…':'Analyzing…'):'',
    summary:bulk?{eligible:bulk.counts.eligible,unchanged:bulk.counts.unchanged,rejected:bulk.counts.rejected}:undefined,
    rejected:bulk?bulk.rejected.map(entry=>({title:title(entry.item),reason:entry.reason})):[]};
}
const bulkHeaders=()=>({'Content-Type':'application/json','X-Vizzer-CSRF':planContext?.csrfToken||''});
let bulkAnalyzeSeq=0;
async function runBulkAnalyze(focusApply=false){
  if(!SERVED||!bulkActiveIndexes().length||bulkBusy==='apply')return;
  // Analyses answer in any order; only the newest request may write the result.
  const seq=++bulkAnalyzeSeq;
  bulkBusy='analyze';bulkAnalysis=null;renderBulkPopover();
  try{
    const response=await fetch('/api/plan/bulk-analyze',{method:'POST',headers:bulkHeaders(),body:JSON.stringify({action:bulkAction,itemIds:bulkSelectionIds()})});
    const body=await response.json();if(seq!==bulkAnalyzeSeq)return;
    if(!response.ok)throw new Error(body.error||'bulk analysis failed');
    bulkAnalysis=body.analysis;bulkError='';
  }catch(error){if(seq!==bulkAnalyzeSeq)return;bulkError=error.message||String(error);bulkAnalysis=null;}
  bulkBusy='';renderBulkPopover();
  if(focusApply)document.querySelector('#bulkplan [data-bulk-apply]')?.focus?.();
}
// Pull the served engine's overlay and ranks and re-render the rail in place
// (no page reload). Not refreshed here: the plan's base targets and the map's
// punt links, which only a rebuilt page carries.
async function refreshPlanRanks(){
  const response=await fetch('/api/plan');
  const body=await response.json();if(!response.ok)throw new Error(body.error||'planning refresh failed');
  planContext=body;planDraft=JSON.parse(JSON.stringify(body.overlay.state));planAnalysis=null;
  for(const key of ['promote','defer','order'])ACCEPTED_PLAN[key]=[...(body.overlay.state[key]||[])];
  for(const key of ['revision','author','updatedAt','rationale'])ACCEPTED_PLAN[key]=body.overlay[key];
  for(const node of DATA.nodes){
    // A story the engine no longer reports must not keep a stale rank.
    const r=(body.ranks||{})[node.id];
    node.pr=r?r.rank:null;node.ps=r?r.score:null;node.pw=r?r.why:'';node.pu=r?r.targetDependents:0;
  }
  ownerPromoted.clear();ownerDeferred.clear();ownerOrdered.clear();
  for(const id of ACCEPTED_PLAN.promote){const i=nodeById.get(id);if(i!==undefined)ownerPromoted.add(i);}
  for(const id of ACCEPTED_PLAN.defer){const i=nodeById.get(id);if(i!==undefined)ownerDeferred.add(i);}
  ACCEPTED_PLAN.order.forEach((id,rank)=>{const i=nodeById.get(id);if(i!==undefined)ownerOrdered.set(i,rank+1);});
  if(typeof railRerender==='function')railRerender(railPrio.acted||null);else renderRail();
  if(typeof refreshDossier==='function'&&sel>=0)refreshDossier();
}
async function runBulkApply(){
  if(bulkBusy||!bulkAnalysis?.bulk?.counts?.eligible)return;
  const rationale=bulkRationaleText().trim();
  if(!rationale){document.querySelector('#bulkplan #bulkreason')?.focus?.();return;}
  const ids=bulkSelectionIds();
  // Snapshot what is submitted: checkboxes stay active during the request.
  const submitted={ids:new Set(bulkActiveIndexes()),override:bulkOverride};
  bulkBusy='apply';bulkError='';renderBulkPopover();
  let response,body;
  try{
    response=await fetch('/api/plan/bulk-apply',{method:'POST',headers:bulkHeaders(),body:JSON.stringify({action:bulkAction,itemIds:ids,expectedRevision:planContext?.overlay?.revision,rationale})});
    body=await response.json();
  }catch(error){bulkBusy='';bulkError=error.message||String(error);renderBulkPopover();return;}
  if(response.status===409){
    // Someone else changed the plan: take their revision and ranks, keep the
    // selection, and ask for a fresh analysis instead of a reload.
    bulkAnalysis=null;
    try{await refreshPlanRanks();bulkError='The plan changed elsewhere; re-analyze.';}
    catch(error){bulkError='The plan changed elsewhere and could not be re-read: '+(error.message||String(error));}
    bulkBusy='';renderBulkPopover();return;
  }
  if(!response.ok){bulkBusy='';bulkError=body.error||'bulk apply failed';renderBulkPopover();return;}
  // Applied. Record the new revision now so a failed refresh cannot leave a
  // stale one behind; the selection stays until the ranks are really shown.
  if(planContext)planContext.overlay=body.overlay;
  bulkAnalysis=null;bulkApplied={revision:body.overlay.revision,ids:submitted.ids,override:submitted.override};
  await finishBulkApply();
}
async function finishBulkApply(){
  if(!bulkApplied)return;
  // Selection edits during the refresh reset bulkApplied; keep our own copy.
  const applied=bulkApplied,revision=applied.revision;
  bulkBusy='apply';bulkError='';renderBulkPopover();
  try{await refreshPlanRanks();}
  catch(error){
    bulkBusy='';bulkApplied=applied;
    bulkError=`Applied as revision ${revision}, but the ranks shown could not be refreshed: ${error.message||String(error)}`;
    renderBulkPopover();return;
  }
  // Remove only the stories that were submitted; ones picked since stay selected
  // and need a fresh analysis before they can be applied.
  bulkBusy='';bulkApplied=null;bulkAnalysis=null;bulkRationale='';bulkRationaleEdited=false;
  // A one-off menu action never touched the selection, so it leaves it alone and
  // closes only its own override, not a different one opened since.
  if(applied.override){if(bulkOverride===applied.override)bulkOverride=null;}
  else{for(const i of applied.ids)bulkSelection.delete(i);}
  renderBulkPopover();draw();scheduleBulkAnalyze();
}
function bulkPlanModel(){
  const count=bulkActiveIndexes().length;if(!count)return null;
  // Sit above the session history strip, when it is shown, instead of over it.
  const dock=document.getElementById('historydock')?.getBoundingClientRect?.();
  const noun=count===1?'Story':'Stories';
  return{ariaLabel:`${count} selected stories planning actions`,busy:Boolean(bulkBusy),
    bottom:dock?.height?`${Math.round(innerHeight-dock.top+12)}px`:'',
    title:bulkOverride?`${count} ${noun} from the menu${bulkSelection.size?` · selection of ${bulkSelection.size} kept`:''}`:`${count} selected ${noun}`,
    actions:Object.entries(BULK_LABELS).map(([id,label])=>({id,label,selected:id===bulkAction,disabled:Boolean(bulkBusy)||!SERVED})),
    rationale:bulkRationaleText(),applyLabel:`Apply: ${BULK_LABELS[bulkAction]}`,
    applyDisabled:Boolean(bulkBusy)||!bulkAnalysis?.bulk?.counts?.eligible,...bulkResultModel()};
}
const bulkPlanActions={
  clear:()=>clearBulkSelection(),
  choose:id=>{if(bulkBusy)return;bulkAction=id;resetBulkAnalysis();renderBulkPopover();runBulkAnalyze();},
  input:value=>{bulkRationale=value;bulkRationaleEdited=true;drawBulkPlan();},
  apply:()=>runBulkApply(),
  retry:()=>finishBulkApply(),
};
// React keeps this keyed skeleton mounted while requests update its model, so
// focus, half-typed rationale and the textarea caret survive every redraw.
function drawBulkPlan(){window.VizzerReact?.renderRegion('bulk-plan',bulkPlanModel(),bulkPlanActions);}
function renderBulkPopover(){
  if(typeof railSyncChecks==='function')railSyncChecks();
  drawBulkPlan();
}
document.addEventListener?.('keydown',event=>{if(event.key==='Escape'&&!event.defaultPrevented&&bulkActiveIndexes().length){event.preventDefault();clearBulkSelection();}});
// The rail is first built before this file loads; now that the selection exists
// it can mark filtered rows and prune hidden stories from the selection.
railPrio.ready=true;railAfterViewState();

// Other files change these through a setter: an imported variable is read-only.
function setPlanAnalysis(value){return planAnalysis=value;}
function setPlanRationale(value){return planRationale=value;}
function setPlanError(value){return planError=value;}
function setPlanContext(value){return planContext=value;}
function setPlanDraft(value){return planDraft=value;}

export {
  addBulkSelection, bulkSelection, planAnalysis, planContext, planDraft, planError, planRationale,
  pruneBulkSelection, setPlanAnalysis, setPlanContext, setPlanDraft, setPlanError, setPlanRationale,
  startBulkPush, toggleBulkSelection,
};

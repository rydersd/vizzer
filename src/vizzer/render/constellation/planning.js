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
function bulkResultMarkup(){
  const readOnly=SERVED?'':'<div class="planresult">Read-only file. Run <b>vizzer serve</b> to change the planning order.</div>';
  if(bulkError)return `${readOnly}<div class="planresult" role="alert">${esc(bulkError)}</div>${bulkApplied?'<button type="button" data-bulk-retry>Retry rank refresh</button>':''}`;
  if(bulkBusy)return `${readOnly}<div class="planresult" aria-live="polite">${bulkBusy==='apply'?'Applying…':'Analyzing…'}</div>`;
  const bulk=bulkAnalysis?.bulk;if(!bulk)return readOnly;
  const title=id=>{const i=nodeById.get(id);return i===undefined?id:DATA.nodes[i].t;};
  const rejected=bulk.rejected.map(r=>`<li>${esc(title(r.item))}: ${esc(r.reason)}</li>`).join('');
  return `${readOnly}<div class="planresult" aria-live="polite">eligible ${bulk.counts.eligible} · unchanged ${bulk.counts.unchanged} · rejected ${bulk.counts.rejected}</div>${rejected?`<ul class="planrejected">${rejected}</ul>`:''}`;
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
// The bar's skeleton is built once; later calls only update counts, button
// states and the result region, so focus and the rationale caret survive an
// analysis result arriving.
function renderBulkPopover(){
  let host=document.getElementById('bulkplan');
  if(typeof railSyncChecks==='function')railSyncChecks();
  const count=bulkActiveIndexes().length;
  if(!count){if(host){delete host.dataset.built;host.remove();}return;}
  if(!host){host=document.createElement('section');host.id='bulkplan';host.className='bulkplan';host.setAttribute('role','dialog');host.setAttribute('aria-modal','false');document.body.appendChild(host);}
  if(!host.dataset.built){
    host.innerHTML=`<header><strong data-bulk-count></strong><button type="button" data-bulk-close aria-label="Clear bulk selection">Clear</button></header>
    <div class="planbuttons" role="group" aria-label="Bulk planning action">
      ${Object.keys(BULK_LABELS).map(action=>`<button type="button" data-bulk-action="${action}">${BULK_LABELS[action]}</button>`).join('')}
    </div>
    <label for="bulkreason">Rationale</label><textarea id="bulkreason"></textarea>
    <div class="bulkactions"><button type="button" class="primary" data-bulk-apply></button></div><div data-bulk-result></div>`;
    host.dataset.built='1';
    host.querySelector('[data-bulk-close]')?.addEventListener('click',clearBulkSelection);
    host.querySelectorAll('[data-bulk-action]').forEach(button=>button.addEventListener('click',()=>{
      if(bulkBusy)return;
      bulkAction=button.dataset.bulkAction;resetBulkAnalysis();renderBulkPopover();runBulkAnalyze();
    }));
    host.querySelector('#bulkreason')?.addEventListener('input',event=>{bulkRationale=event.currentTarget.value;bulkRationaleEdited=true;});
    host.querySelector('[data-bulk-apply]')?.addEventListener('click',runBulkApply);
    host.querySelector('[data-bulk-result]')?.addEventListener('click',event=>{if(event.target?.closest?.('[data-bulk-retry]'))finishBulkApply();});
  }
  // Sit above the session history strip, when it is shown, instead of over it.
  const dock=document.getElementById('historydock')?.getBoundingClientRect?.();
  if(host.style)host.style.bottom=dock?.height?`${Math.round(innerHeight-dock.top+12)}px`:'';
  const noun=count===1?'Story':'Stories';
  host.setAttribute('aria-label',`${count} selected stories planning actions`);
  host.setAttribute('aria-busy',String(Boolean(bulkBusy)));
  const title=host.querySelector('[data-bulk-count]');
  if(title)title.textContent=bulkOverride?`${count} ${noun} from the menu${bulkSelection.size?` · selection of ${bulkSelection.size} kept`:''}`:`${count} selected ${noun}`;
  host.querySelectorAll('[data-bulk-action]').forEach(button=>{
    const on=button.dataset.bulkAction===bulkAction;
    button.classList.toggle('on',on);button.setAttribute('aria-pressed',String(on));
    // aria-disabled, not disabled: a disabled button would drop keyboard focus.
    button.setAttribute('aria-disabled',String(Boolean(bulkBusy)||!SERVED));
  });
  const reason=host.querySelector('#bulkreason');
  if(reason&&document.activeElement!==reason&&reason.value!==bulkRationaleText())reason.value=bulkRationaleText();
  const apply=host.querySelector('[data-bulk-apply]');
  if(apply){apply.textContent=`Apply: ${BULK_LABELS[bulkAction]}`;apply.disabled=Boolean(bulkBusy)||!bulkAnalysis?.bulk?.counts?.eligible;}
  const result=host.querySelector('[data-bulk-result]');
  if(result)result.innerHTML=bulkResultMarkup();
}
document.addEventListener?.('keydown',event=>{if(event.key==='Escape'&&!event.defaultPrevented&&bulkActiveIndexes().length){event.preventDefault();clearBulkSelection();}});
// The rail is first built before this file loads; now that the selection exists
// it can mark filtered rows and prune hidden stories from the selection.
railPrio.ready=true;railAfterViewState();
function planSection(n){
  if(!n.id||n.foundation) return '';
  const i=nodeById.get(n.id), acceptedCourse=ownerCourseText(i), impact=ownerImpactText(i);
  const ownerLabel=ACCEPTED_PLAN.author==='owner'?'owner':(ACCEPTED_PLAN.author||'owner');
  const acceptedSummary=`${acceptedCourse?`<span class="ownercourse">${esc(ownerLabel+' '+acceptedCourse)}</span>`:''}${impact?`<div class="planimpact">${esc(impact)}</div>`:''}`;
  if(!SERVED){
    const labels=[];
    if((ACCEPTED_PLAN.promote||[]).includes(n.id)) labels.push('promoted');
    if((ACCEPTED_PLAN.defer||[]).includes(n.id)) labels.push('deferred');
    const oi=(ACCEPTED_PLAN.order||[]).indexOf(n.id); if(oi>=0) labels.push(`course #${oi+1}`);
    return `<div class="plancard"><h3>Planning · accepted r${ACCEPTED_PLAN.revision||0}</h3>${acceptedSummary}<div class="planresult">${labels.length?esc(labels.join(' · '))+'\n':''}Read-only file. Run <b>vizzer serve</b> to analyze or accept a course change.</div></div>`;
  }
  if(planError) return `<div class="plancard"><h3>Planning</h3><div class="planresult">${esc(planError)}</div></div>`;
  if(!planContext||!planDraft) return `<div class="plancard"><h3>Planning</h3><div class="planresult">Loading accepted course…</div></div>`;
  const promoted=planDraft.promote.includes(n.id), deferred=planDraft.defer.includes(n.id);
  const first=planDraft.order[0]===n.id;
  const a=planAnalysis;
  const result=!a?'':[
    `new prerequisites: ${a.delta.newPrerequisites.length?a.delta.newPrerequisites.join(', '):'none'}`,
    `ready uptake: ${a.recommendations.after.length?a.recommendations.after.join(', '):'none'}`,
    `pushed out: ${a.recommendations.displaced.length?a.recommendations.displaced.join(', '):'none'}`,
    `V1 targets deferred: ${a.opportunityCost.displacedCurrentV1Targets.length?a.opportunityCost.displacedCurrentV1Targets.join(', '):'none'}`,
    `releases affected: ${a.releaseImplications.affectedReleases.length?a.releaseImplications.affectedReleases.join(', '):'none'}`,
    ...(a.warnings||[]).map(value=>'warning: '+value),
  ].join('\n');
  return `<div class="plancard"><h3>Planning · accepted r${planContext.overlay.revision}</h3>${acceptedSummary}
    <div class="planbuttons">
      <button type="button" data-plan="promote" class="${promoted?'on':''}">promote</button>
      <button type="button" data-plan="defer" class="${deferred?'on':''}">${deferred?'release from backlog':'defer'}</button>
      <button type="button" data-plan="first" class="${first?'on':''}">take first</button>
    </div>
    <label for="planreason">Rationale</label><textarea id="planreason" placeholder="Why change course? What evidence changed?">${esc(planRationale)}</textarea>
    <button type="button" class="planaction" data-plan="analyze">analyze tradeoffs</button>
    <button type="button" class="planaction primary" data-plan="apply" ${a?'':'disabled'}>accept course</button>
    <div class="planresult" aria-live="polite">${esc(result)}</div></div>`;
}
function bindPlanControls(n){
  if(!planContext||!planDraft) return;
  const toggle=(field)=>{
    const values=planDraft[field], index=values.indexOf(n.id);
    if(index>=0) values.splice(index,1); else values.push(n.id);
    const opposite=field==='promote'?'defer':'promote';
    const oi=planDraft[opposite].indexOf(n.id); if(oi>=0) planDraft[opposite].splice(oi,1);
    planAnalysis=null; refreshDossier();
  };
  dbody.querySelector('[data-plan="promote"]')?.addEventListener('click',()=>toggle('promote'));
  dbody.querySelector('[data-plan="defer"]')?.addEventListener('click',()=>toggle('defer'));
  dbody.querySelector('[data-plan="first"]')?.addEventListener('click',()=>{
    if(!(ACCEPTED_PLAN.baseTargets||[]).includes(n.id)&&!planDraft.promote.includes(n.id)) planDraft.promote.push(n.id);
    planDraft.defer=planDraft.defer.filter(id=>id!==n.id);
    planDraft.order=planDraft.order.filter(id=>id!==n.id); planDraft.order.unshift(n.id);
    planAnalysis=null; refreshDossier();
  });
  dbody.querySelector('#planreason')?.addEventListener('input',event=>{
    planRationale=event.currentTarget.value;
  });
  dbody.querySelector('[data-plan="analyze"]')?.addEventListener('click',async event=>{
    event.currentTarget.disabled=true;
    try{
      const response=await fetch('/api/plan/analyze',{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':planContext.csrfToken},body:JSON.stringify({state:planDraft})});
      const body=await response.json(); if(!response.ok) throw new Error(body.error||'analysis failed');
      planAnalysis=body.analysis; refreshDossier();
    }catch(error){planError=error.message||String(error);refreshDossier();}
  });
  dbody.querySelector('[data-plan="apply"]')?.addEventListener('click',async event=>{
    const rationale=planRationale.trim();
    if(!rationale){dbody.querySelector('#planreason')?.focus();return;}
    event.currentTarget.disabled=true;
    try{
      const response=await fetch('/api/plan/apply',{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':planContext.csrfToken},body:JSON.stringify({state:planDraft,expectedRevision:planContext.overlay.revision,rationale})});
      const body=await response.json(); if(!response.ok) throw new Error(body.error||'course apply failed');
      location.reload();
    }catch(error){planError=error.message||String(error);refreshDossier();}
  });
}

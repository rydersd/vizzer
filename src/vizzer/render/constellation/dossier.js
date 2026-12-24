// ---- dossier ----
function storySidebarSectionBody(content,missing){
  return content?`<div class="storymd">${renderStoryMarkdown(content)}</div>`
    :`<p class="storysectionmissing">${esc(missing)}</p>`;
}
function storyDeepLink(id){
  const raw=location.hash.replace(/^#/,'');
  const view=ROUTE_VIEWS.has(raw.split('?')[0])?raw.split('?')[0]:currentView;
  const query=(raw.includes('?')?raw.slice(raw.indexOf('?')+1):'').split('&')
    .filter(pair=>pair&&decodeURIComponent(pair.split('=',1)[0])!=='story');
  query.push(`story=${encodeURIComponent(id)}`);
  const base=String(location.href||location.pathname||'constellation.html').split('#',1)[0];
  return `${base}#${view}?${query.join('&')}`;
}
function storyDeepLinkMarkup(n){
  if(!n.id)return '';
  const link=storyDeepLink(n.id);
  return `<div class="deeplink"><label>Share this object<input type="text" readonly value="${esc(link)}"></label><button type="button" data-copy-story-link>Copy link</button></div>`;
}
function storyFullBodyMarkup(n){
  if(!SERVED||!n.id)return '';
  return `<section class="storyaccordion"><button type="button" data-story-accordion="full-story" aria-expanded="false">Full story</button>`
    +`<div data-story-accordion-panel="full-story" hidden>`
    +`<p class="storysectionmissing" data-story-body="${esc(n.id)}">Loading story…</p></div></section>`;
}
function storySidebarSectionsMarkup(n){
  if(n.foundation)return '';
  return `${n.blockers?`<section class="reviewsteps declaredblockers" data-story-section="blockers"><h3>Declared blockers</h3>${storySidebarSectionBody(n.blockers,'')}</section>`:''}`
    +`${n.nextAction?`<section class="reviewsteps nextaction" data-story-section="next-action"><h3>Next action</h3>${storySidebarSectionBody(n.nextAction,'')}</section>`:''}`
    +`<section class="reviewsteps" data-story-section="review-steps"><h3>Review steps</h3>`
    +storySidebarSectionBody(n.rs,'No review steps written yet for this item.')+`</section>`
    +`<section class="storyaccordion acceptance"><button type="button" data-story-accordion="acceptance" aria-expanded="true">Acceptance criteria</button>`
    +`<div data-story-accordion-panel="acceptance">`
    +storySidebarSectionBody(n.acx,'No acceptance criteria written yet for this item.')+`</div></section>`
    +`<section class="storyaccordion acceptance"><button type="button" data-story-accordion="definition-of-done" aria-expanded="false">Definition of done</button>`
    +`<div data-story-accordion-panel="definition-of-done" hidden>`
    +storySidebarSectionBody(n.dod,'No definition of done written yet for this item.')+`</div></section>`
    +storyFullBodyMarkup(n);
}
function bindStorySidebar(container){
  container.querySelector('[data-copy-story-link]')?.addEventListener('click',async event=>{
    const button=event.currentTarget,input=button.parentElement?.querySelector('input');
    if(!input)return;
    try{await navigator.clipboard.writeText(input.value);button.textContent='Copied';}
    catch(_){input.select();button.textContent='Select and copy';}
  });
  container.querySelectorAll('[data-story-accordion]').forEach(button=>{
    const key=button.dataset.storyAccordion;
    const panel=container.querySelector(`[data-story-accordion-panel="${key}"]`);
    if(!panel)return;
    button.addEventListener('click',async()=>{
      const expanded=button.getAttribute('aria-expanded')!=='true';
      button.setAttribute('aria-expanded',String(expanded));panel.hidden=!expanded;
      const host=expanded&&key==='full-story'?panel.querySelector('[data-story-body]'):null;
      if(!host||host.dataset.loading==='true')return;
      host.dataset.loading='true';
      try{
        const response=await fetch('/api/story/'+encodeURIComponent(host.dataset.storyBody)+'/body');
        if(!response.ok)throw new Error('story body fetch failed');
        const rendered=document.createElement('div');
        rendered.className='storymd storyfull';rendered.innerHTML=renderStoryMarkdown(await response.text());
        host.replaceWith(rendered);
      }catch(_){host.textContent='Could not load the story body.';host.dataset.loading='false';}
    });
  });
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
  dossierSliver.innerHTML=`<b title="${esc(title)}">${esc(title)}</b>`+(state?`<span><button type="button" tabindex="-1" data-sliver-step="-1" ${state.previous?'':'disabled'}>‹</button>${state.position+1} of ${state.total}<button type="button" tabindex="-1" data-sliver-step="1" ${state.next?'':'disabled'}>›</button></span>`:'');
  dossierSliver.querySelectorAll('[data-sliver-step]').forEach(button=>
    button.addEventListener('click',()=>navigateOwnerQuestion(+button.dataset.sliverStep)));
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
function dismissDossier({focusCanvas=true}={}){
  if(typeof questionEditor!=='undefined'&&questionEditor)return false;
  leaveNodeZoom();sel=-1;clearDependencyFocus({restoreCamera:true});clearDependencyPeriphery({restoreCamera:true});
  if(typeof clearRailContext==='function')clearRailContext();
  // A closed panel has no counted question: reopening starts at the top.
  leaveOwnerQuestions();
  activePlanningArea=null;areaRequest++;
  dossier.classList.remove('open');
  dossier.setAttribute('aria-hidden','true');
  document.documentElement.classList.remove('dossier-open');
  if(focusCanvas)cv.focus();
}
document.getElementById('close').onclick = ()=>dismissDossier();
addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!event.defaultPrevented&&dossier.classList.contains('open')){
    event.preventDefault();dismissDossier();
  }
});
function refreshDossier(){
  if(sel>=0)openNode(sel,{inPlace:true});
}
function nodeTestReviews(i){
  return (DATA.nodes[i].tr||[]).map(ref=>(DATA.testReviews||[])[ref]).filter(Boolean);
}
function testReviewMarkup(i){
  const packets=nodeTestReviews(i);if(!packets.length)return'';
  const cards=packets.slice().reverse().map(packet=>{
    const snag=packet.snag?`<p class="testsnag"><b>Snag</b> ${esc(packet.snag)}</p>`:'';
    const designGate=packet.risk==='A'?''
      :packet.verdict==='PASS'
        ?`<p class="testownergate approved"><b>Independent design review</b> PASS for this exact bounded packet.</p>`
        :`<p class="testownergate rejected"><b>Independent design review required</b> Risk ${esc(packet.risk)} must not run until a separate testing agent returns PASS.<button type="button" data-review-test>Discuss</button></p>`;
    const facts=[["Goal",packet.goal],["Selectors",packet.selectors],["Bounds",packet.bounds],
      ["Evidence",packet.evidence],["Defect",packet.defect],["Challenge",packet.challenge],
      ["Opportunity",packet.opportunity],["Source boundary",packet.sourceBoundary],
      ["Falsifiers",packet.falsifiers],["Environment",packet.environment],
      ["Executor",packet.executor],["Current phase",packet.phase],["Elapsed",packet.elapsed],
      ["Reviewer",packet.reviewer],["Reviewer session",packet.reviewerSession],
      ["Reviewed at",packet.reviewedAt]].filter(([,value])=>value);
    const factsMarkup=facts.length?`<dl class="testreviewfacts">${facts.map(([label,value])=>`<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>`:'';
    return `<details class="testreviewcard risk-${esc(packet.risk.toLowerCase())} outcome-${esc(packet.outcome)} state-${esc(packet.state)}" open><summary><b>Test Risk ${esc(packet.risk)}</b><span>${esc(packet.state)} · ${esc(packet.verdict)} · ${esc(packet.outcome)}</span></summary>${designGate}${snag}${factsMarkup}<div class="storymd">${renderStoryMarkdown(packet.body)}</div><small>${esc(packet.author||'unknown author')} · ${esc(packet.createdAt||'undated')} · ${esc(packet.workstreamId)}</small></details>`;
  }).join('');
  return `<section class="testreviews"><h3>Test reviews</h3>${cards}</section>`;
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
function createTestActionMarkup(i){
  const n=DATA.nodes[i];if(!storyNeedsTestReview(n)||nodeTestReviews(i).length)return'';
  const queued=activeTestDesignRequest(n.id,discussionContext?.queue);
  if(queued)return `<section class="createtestcallout queued"><b>Test design queued</b><span>${esc(queued.provider)} · fingerprint ${esc(queued.fingerprint.slice(0,12))}</span></section>`;
  return `<section class="createtestcallout"><b>Review needs stronger evidence</b><span>No bounded test-review packet is recorded.</span><button type="button" data-create-test="${i}">Create bounded test</button></section>`;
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
// Where the story lives: root > nested groups, each crumb opening that level's
// details, plus how far along the innermost group is.
function dossierLocationMarkup(n){
  if(typeof nodeHierarchyPath!=='function')return '';
  const path=nodeHierarchyPath(n);
  const levels=[path.root,...path.groups].filter(Boolean);
  if(!levels.length)return '';
  const crumbs=levels.map(group=>`<button type="button" class="crumb" data-crumb-group="${esc(group.id)}" title="Open ${esc(structuralKindLabel(group.kind)||'group')} details">${esc(group.parent?structuralTitle(group):group.title)}</button>`).join('<span class="crumbsep" aria-hidden="true">›</span>');
  // A story directly under a top-level group reports that group's progress.
  const inner=path.groups[path.groups.length-1]||path.root;
  const siblings=inner?deliveryNodes.filter(node=>nodeBelongsToGroup(node,inner.id)):[];
  const progress=inner&&siblings.length?`<small>${siblings.filter(node=>node.g==='shipped').length}/${siblings.length} shipped in this ${esc(structuralKindLabel(inner.kind)||'group')}</small>`:'';
  return `<nav class="dossiercrumbs" aria-label="Story location">${crumbs}${progress}</nav>`;
}
function bindDossierLocation(container,capability){
  container.querySelectorAll('[data-crumb-group]').forEach(button=>button.addEventListener('click',()=>{
    if(typeof questionEditor!=='undefined'&&questionEditor)return;
    const group=hierarchyGroups.get(button.dataset.crumbGroup);
    if(!group)return;
    // The group's details replace the story, so the rail stops marking it current.
    if(typeof clearRailContext==='function')clearRailContext();
    enterClusterFocus(capability);openHierarchyDetails(group.id);
  }));
}
function openNode(i,{inPlace=false}={}){
  activePlanningArea=null;areaRequest++;
  if(typeof questionEditor!=='undefined'&&questionEditor)return false;
  if(!Number.isInteger(i)||i<0||i>=DATA.nodes.length)return;
  const transfer=sel!==i&&zoomReturn&&zoomReturn.cluster===clusterFocus&&!dependencyFocus;
  if(sel!==i&&!transfer)leaveNodeZoom();
  if(dependencyFocus&&dependencyFocus.root!==i)clearDependencyFocus({restoreCamera:true});
  if(dependencyPeriphery&&!dependencyPeriphery.roots.has(i))clearDependencyPeriphery({restoreCamera:true});
  const previousScroll=inPlace&&sel===i?dbody.scrollTop:0;
  const previousScrollExtent=inPlace&&sel===i?(dbody.scrollHeight||0):0;
  sel = i; const n = DATA.nodes[i];
  if(!inPlace&&!dependencyFocus)openDependencyPeriphery([i],{groupId:n.group||'',capability:n.c||''});
  if(!inPlace&&typeof revealNodeInRail==='function')revealNodeInRail(n);
  const dep = (list,label)=> list.length ? `<h4>${esc(label)}</h4>`+list.map(j=>{
    const m = DATA.nodes[j];
    return `<button data-j="${j}"><i style="background:var(--${esc(m.g)},var(--faint))"></i>${esc(m.t)}</button>`;}).join('') : '';
  const rel = (list,label,incoming=false)=> list.length ? `<h4>${esc(label)}</h4>`+list.map(([j,k])=>{
    const m=DATA.nodes[j], kind=k.replace(/_/g,' ');
    return `<button data-j="${j}"><i style="background:var(--${esc(m.g)},var(--faint))"></i>${esc(incoming?kind+' by: '+m.t:kind+': '+m.t)}</button>`;
  }).join('') : '';
  const agentWork = lens.activity ? (n.aw||[]).map(wi=>{
    const w=DATA.work[wi], stale=Date.now()>=Date.parse(w.staleAt);
    const progress=w.total?`${w.done}/${w.total} checkpoints`:'0/0 checkpoints (not estimated)';
    const state=[w.state,stale?'stale':''].filter(Boolean).join(' · ');
    const checkpoint=!w.checkpoint?'':' · now: '+esc(w.checkpoint);
    return `<div class="workcard ${esc(w.state)}${stale?' stale':''}"><b>${esc(w.agent)} · ${esc(state)}</b>
      ${esc(w.task)}<small>${esc(progress)}${checkpoint}<br>
      updated ${esc(w.updatedAt)} · stale after ${esc(w.staleAt)}</small></div>`;
  }).join('') : '';
  const unresolvedOwnerQuestions=ownerQuestions(i);
  const ownerQuestionCards=unresolvedOwnerQuestions.map(questionCard).join('');
  const questionBlocker=unresolvedOwnerQuestions.length
    ?`<div class="questionblocker" role="status"><strong>Blocked — answer required</strong><span>${unresolvedOwnerQuestions.length} owner decision${unresolvedOwnerQuestions.length===1?'':'s'} must be resolved before this story is dispatchable. Select an option below or suggest something else.</span></div>`:'';
  const storyActions=storyDiscussionActions(n,unresolvedOwnerQuestions);
  const ownerDecisionCards=ownerDecisions(i).map(decisionCard).join('');
  const historicalQuestionCards=historicalQuestions(i).map(question=>
    `<article class="historicalquestion"><h4>Historical owner question</h4><b>${esc(question.owner)}</b><p>${esc(question.prompt)}</p><small>${esc(question.storyId)} → ${esc(question.canonicalTarget)} · ${esc(question.sourceReason)}</small></article>`
  ).join('');
  const touched = n.ts ? new Date(n.ts*1000).toISOString().slice(0,10) : '—';
  const trail = lens.progress ? progressText(n) : '';
  const assessment=n.assess||null;
  const assessedRange=assessment&&assessment.range
    ?assessment.range.filter(Boolean).join('–'):'?';
  const dimensionText=assessment
    ?Object.entries(assessment.dimensions||{}).map(([name,value])=>`${name} ${value.band||'?'} (${value.provenance||'unknown'})`).join(' · '):'';
  const burdenEstablished=assessment?assessment.burdenEstablished===true:false;
  const deliverySizeText=!assessment?'':burdenEstablished
    ?`${assessment.band||'unassessed'} · ${assessment.uncertainty||'U3'} · plausible ${assessedRange} · ${assessment.provenance||'unknown'}`
    :`unassessed · authored-appetite proxy ${assessment.appetiteBand||'?'} · ${assessment.uncertainty||'U3'} · plausible ${assessedRange}`;
  const assessmentEvidence=assessment
    ?(assessment.evidence||[]).slice(0,4).join(' · '):'';
  const assessmentUnknowns=assessment
    ?(assessment.unknowns||[]).slice(0,4).join(' · '):'';
  const facetText=Object.entries(n.facets||{}).map(([name,values])=>`${name}: ${(values||[]).join(', ')}`).join(' · ');
  const pinnedSummary=n.summary||trail||'';
  dossierIdentity.innerHTML=`${dossierLocationMarkup(n)}${questionNavigatorMarkup(questionNavigatorState(i))}<h2>${esc(n.t)}</h2><div class="dossierpills"><span class="pill" style="background:var(--${esc(n.g)},var(--faint))">${esc(n.st)}</span>${n.rec?'<span class="pill" style="background:var(--accent)">'+icon('star-fill',true)+' next step</span>':''}</div>${pinnedSummary?`<p class="dossiersummary">${esc(pinnedSummary)}</p>`:''}${workNavigationHint()}`;
  dbody.innerHTML = `<div class="kv"><span>role</span><b>${esc(ROLE_LABELS[n.role||'delivery']||n.role||'delivery')}</b>
      <span>area</span><b>${esc((n.c||'uncategorized').replace(/-/g,' '))}</b>
      ${facetText?`<span>facets</span><b>${esc(facetText)}</b>`:''}
      ${(n.tags||[]).length?`<span>tags</span><b>${esc(n.tags.join(', '))}</b>`:''}
      <span>epic</span><b>${esc(n.e)}</b><span>release</span><b>${esc(n.r||'—')}</b>
      <span>activity</span><b>${n.ac} spec commit${n.ac===1?'':'s'} · ${n.am} doc mention${n.am===1?'':'s'}</b>
      <span>visual</span><b>${Math.round(progressOpacity(n)*100)}% fill progress · ${esc(relKey(n))} ${Math.round(versionOpacity(n)*100)}% version ${versionChannelName(n)}</b>
      <span>touched</span><b>${touched}</b>
      ${trail?`<span>progress</span><b>${esc(trail)}</b>`:''}
      ${!assessment?'':`<span>delivery size</span><b>${esc(deliverySizeText)}</b>
      <span>authored appetite</span><b>${esc(assessment.rawAuthoredAppetite||'—')}</b>
      <span>burden</span><b>${esc(dimensionText||'dimensions not established')}</b>
      <span>structural impact</span><b>${assessment.targetReach||0} target(s) · ${assessment.immediateUnlock||0} immediate unlock(s) · ${assessment.frontierReach||0} frontier · ${esc(assessment.impactProvenance||'unknown')}</b>
      <span>parallel safety</span><b>${esc(assessment.parallel||'unknown')}${assessment.lane?' · '+esc(assessment.lane)+' lane':''}</b>
      ${assessmentEvidence?`<span>assessment evidence</span><b>${esc(assessmentEvidence)}</b>`:''}
      ${assessmentUnknowns?`<span>assessment unknowns</span><b>${esc(assessmentUnknowns)}</b>`:''}`}
      ${!lens.delivery||n.ps==null?'':`<span>priority</span><b>#${n.pr} · ${n.ps} · ${n.pu||0} target dependents</b>
      <span>why</span><b>${esc(n.pw||'')}</b>`}
      ${!lens.delivery||n.dr==null?'':`<span>known-reach rank</span><b>#${n.dr} · ${n.dt||0} V1 targets · ${n.dd||0} downstream · ${n.dl==='bug-against'?'linked contract':'story-only estimate'}</b>
      <span>known graph reach</span><b>${esc(n.dw||'')}</b>`}</div>
    ${questionBlocker}
    ${agentWork}
    ${ownerQuestionCards}
    ${ownerDecisionCards}
    ${historicalQuestionCards?`<section class="historicalquestions"><h3>Historical questions</h3>${historicalQuestionCards}</section>`:''}
    ${planSection(n)}
    ${storyDeepLinkMarkup(n)}
    ${storySidebarSectionsMarkup(n)}
    ${n.h&&!SERVED?`<a class="story" href="${esc(n.h)}">open Markdown ${icon('arrow-up-right')}</a>`:''}
    ${n.id&&SERVED?`<button class="story" type="button" data-open-item="${esc(n.id)}">read story</button>`:''}
    ${DATA.root&&n.p?`<a class="story" href="obsidian://open?path=${esc(encodeURIComponent(DATA.root+'/'+n.p))}">obsidian</a>`:''}
    ${REPO&&n.p?`<a class="story" href="${esc(REPO+n.p)}" target="_blank" rel="noopener">source ${icon('arrow-up-right')}</a>`:''}
    <div id="deps">${dependencyFocus?dep([...dependencyFocus.indices].filter(j=>j!==i),'all hard dependencies'):''}${lens.structure?dep(nbr[i].up,'depends on')+dep(nbr[i].dn,'unblocks')+
      rel(relNbr[i].out,'lineage')+rel(relNbr[i].inc,'reverse lineage',true):''}</div>`;
  dbody.innerHTML=createTestActionMarkup(i)+testReviewMarkup(i)+dbody.innerHTML;
  if(n.role==='reference'){
    dbody.innerHTML=storyFullBodyMarkup(n)+storyDeepLinkMarkup(n)
      +(n.h?`<a class="story" href="${esc(n.h)}" target="_blank" rel="noopener">Open source document</a>`:'');
  }
  dbody.innerHTML=nodeInsightMarkup(i)+storyJourneys(i)+dbody.innerHTML;
  dossierFooter.innerHTML=n.role==='reference'?'':storyActions;
  if(SERVED&&n.id?.startsWith('story:')){
    const edit=document.createElement('button');edit.type='button';edit.className='story';edit.dataset.editStory=n.id;edit.textContent='Edit story';edit.onclick=()=>openStoryEditor(n);
    dbody.prepend(edit);
  }

  dbody.querySelectorAll('[data-create-test]').forEach(button=>
    button.addEventListener('click',()=>queueTestDesignRequest(Number(button.dataset.createTest),button)));
  dbody.querySelectorAll('[data-review-test]').forEach(button=>button.addEventListener('click',()=>{
    dossierFooter.querySelector('[data-chat-primary]')?.click();
  }));

  bindNodeInsights();
  dbody.querySelectorAll('.jm-uses a').forEach(link=>link.onclick=e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    if(dismissDossier({focusCanvas:false})===false)e.preventDefault();
  });
  dbody.querySelectorAll('#deps button').forEach(b=> b.onclick = ()=> openNode(+b.dataset.j));
  dbody.querySelectorAll('[data-open-item]').forEach(b=> b.onclick = async ()=>{
    b.disabled = true;
    try {
      const response = await fetch('/api/open/'+encodeURIComponent(b.dataset.openItem), {method:'POST'});
      if (!response.ok) throw new Error('open failed');
      b.textContent = 'story opened';
    } catch (_) {
      b.textContent = 'could not open'; b.disabled = false;
    }
  });
  bindQuestionControls(n);
  bindQuestionNavigator();
  bindPlanControls(n);
  bindStorySidebar(dbody);
  bindDossierLocation(dossierIdentity,n.c);
  if(n.role==='reference'){
    const documentToggle=dbody.querySelector('[data-story-accordion="full-story"]');
    if(documentToggle){documentToggle.textContent='Document';documentToggle.click();}
  }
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
  dossier.classList.add('open');dossier.setAttribute('aria-hidden','false');
  document.documentElement.classList.add('dossier-open');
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
  document.getElementById('planningareas')?.remove();
  if(!planningAreas.length)return;
  const section=document.createElement('section');section.id='planningareas';
  section.innerHTML='<h2 class="railhead">Planning areas</h2>';
  planningAreas.forEach(area=>{
    const button=document.createElement('button');button.type='button';button.className='cap';
    button.textContent=area.title;button.onclick=()=>openPlanningArea(area.id);section.appendChild(button);
  });rail.appendChild(section);
}
async function openPlanningArea(id){
  const ticket=++areaRequest;activePlanningArea=id;sel=-1;clearDependencyFocus({restoreCamera:true});clearDependencyPeriphery({restoreCamera:true});
  if(typeof leaveOwnerQuestions==='function')leaveOwnerQuestions();
  dossierIdentity.innerHTML='<h2>Capability planning</h2>';
  dossierFooter.innerHTML='';dbody.innerHTML='<p>Loading purpose, plans and discussion…</p>';
  dossier.classList.add('open');dossier.setAttribute('aria-hidden','false');document.documentElement.classList.add('dossier-open');
  try{
    const response=await fetch('/api/area-chat/'+encodeURIComponent(id));
    const area=await response.json();if(!response.ok)throw new Error(area.error||'Could not load discussion');
    if(ticket!==areaRequest||activePlanningArea!==id||!dossier.classList.contains('open'))return;
    dossierIdentity.innerHTML=`<h2>${esc(area.title)}</h2><p class="dossiersummary">${esc(area.project)} · Capability planning</p>`;
    dbody.innerHTML=`<div class="seg areatabs" role="group" aria-label="Capability view"><button type="button" data-area-view="overview" aria-pressed="true" class="on">Overview & plans</button><button type="button" data-area-view="chat" aria-pressed="false">Chat</button></div><div data-area-overview><section class="areapurpose storymd"><h3>Purpose</h3>${renderStoryMarkdown(area.purpose||'Purpose has not been recorded.')}</section>
      <details class="structuregroup" open><summary><span><b>Plans</b></span></summary><div class="structurebody storymd">${renderStoryMarkdown(area.plans||'No plans recorded yet.')}</div></details>
      </div><section class="areachat" hidden><h3>Discussion</h3><p>${esc(area.storageNote||'Saved in this project’s product spec.')}</p>
      <p>Codex checks on a 15-minute desktop timer when available. Replies appear here automatically.</p>
      <div class="areamessages" aria-label="Planning messages"></div>
      <p class="areastatus" role="status"></p>
      <form><label for="areaquestion">Ask about this capability</label><textarea id="areaquestion" rows="4" maxlength="16000" placeholder="Ask a question, explore alternatives, or propose a plan…"></textarea><button type="submit">Send to planning</button></form></section>`;
    const messages=dbody.querySelector('.areamessages'),status=dbody.querySelector('.areastatus'),form=dbody.querySelector('form'),input=form.querySelector('textarea'),send=form.querySelector('button');
    dbody.querySelectorAll('[data-area-view]').forEach(button=>button.onclick=()=>{
      const chat=button.dataset.areaView==='chat';dbody.querySelector('[data-area-overview]').hidden=chat;dbody.querySelector('.areachat').hidden=!chat;
      dbody.querySelectorAll('[data-area-view]').forEach(tab=>{const on=tab===button;tab.classList.toggle('on',on);tab.setAttribute('aria-pressed',String(on));});
    });
    input.value=areaDrafts.get(id)||'';input.oninput=()=>areaDrafts.set(id,input.value);
    let signature='';
    const update=data=>{
      const pending=areaPending.get(id);
      if(pending&&data.messages.some(message=>message.id===pending.id&&message.author==='Owner'&&message.text===pending.text)){
        if((areaDrafts.get(id)||'').trim()===pending.text){areaDrafts.delete(id);input.value='';}
        areaPending.delete(id);
      }
      const next=JSON.stringify(data.messages);if(next===signature)return;signature=next;
      messages.innerHTML=data.messages.map(message=>`<article><b>${esc(message.author)}</b><time>${esc(new Date(message.createdAt).toLocaleString())}</time><div class="areamessagebody">${esc(message.text)}</div></article>`).join('')||'<p>No messages yet. Start the discussion below.</p>';
      status.textContent=!data.messages.length?'Ready for your first question':data.pending?`${data.pending} question${data.pending===1?'':'s'} saved · awaiting desktop response`:'All saved questions answered';
    };update(area);
    form.onsubmit=async event=>{
      event.preventDefault();const text=input.value.trim();if(!text)return;
      let pending=areaPending.get(id);
      if(!pending||pending.text!==text){pending={id:crypto.randomUUID(),text};areaPending.set(id,pending);}
      send.disabled=true;status.textContent='Saving…';
      try{
        const result=await fetch('/api/area-chat/'+encodeURIComponent(id),{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':area.csrfToken},body:JSON.stringify({id:pending.id,text})});
        const data=await result.json();if(!result.ok)throw new Error(data.error||'Could not save message');
        if((areaDrafts.get(id)||'').trim()===text){areaDrafts.delete(id);if(input.value.trim()===text)input.value='';}if(areaPending.get(id)===pending)areaPending.delete(id);update(data);
      }catch(error){status.textContent=error.message+' · Your draft is retained.';}finally{send.disabled=false;}
    };
    const poll=async()=>{
      if(ticket!==areaRequest||!form.isConnected||!dossier.classList.contains('open'))return;
      try{const response=await fetch('/api/area-chat/'+encodeURIComponent(id));if(response.ok)update(await response.json());}catch(_){}
      if(ticket===areaRequest&&form.isConnected)setTimeout(poll,5000);
    };setTimeout(poll,5000);
  }catch(error){if(ticket===areaRequest)dbody.textContent=error.message;}
}
if(SERVED)setTimeout(loadPlanningAreas,0);

// Source hierarchy metadata is optional in the generic renderer. When it is
// present, its drawer is a read-only explanation of the same group filter the
// rail applies; it never invents plans or a foundation tier from dependencies.
function openHierarchyDetails(groupId){
  if(typeof questionEditor!=='undefined'&&questionEditor)return false;
  const group=(DATA.groups||[]).find(candidate=>candidate.id===groupId);if(!group)return;
  activePlanningArea=null;areaRequest++;sel=-1;clearDependencyFocus();clearDependencyPeriphery();
  if(typeof leaveOwnerQuestions==='function')leaveOwnerQuestions();
  const nodes=deliveryNodes.filter(node=>nodeBelongsToGroup(node,groupId));
  openGroupDependencyPeriphery(groupId);
  const shipped=nodes.filter(node=>node.g==='shipped').length;
  const progress=groupProgressDetails(nodes);
  const stuckRows=nodes.map(node=>{
    const index=DATA.nodes.indexOf(node);
    const work=(node.aw||[]).map(workIndex=>DATA.work[workIndex]).filter(entry=>entry?.state==='blocked');
    const unmet=(DATA.edges||[]).filter(([from,to])=>to===index&&DATA.nodes[from]?.g!=='shipped').map(([from])=>DATA.nodes[from]?.t).filter(Boolean);
    if(!node.blockers&&!work.length&&!unmet.length)return '';
    return `<article class="groupstuck"><button type="button" data-j="${index}"><b>${esc(node.t)}</b> · ${esc(node.st)}</button>`
      +`${node.blockers?`<div><b>Declared blockers</b>${storySidebarSectionBody(node.blockers,'')}</div>`:''}`
      +`${work.length?`<div><b>Blocked agent work</b><ul>${work.map(entry=>`<li>${esc(entry.agent)}: ${esc(entry.task)}${entry.blockedBy?.length?` · waiting on ${esc(entry.blockedBy.join(', '))}`:''}</li>`).join('')}</ul></div>`:''}`
      +`${unmet.length?`<div><b>Unmet prerequisites</b><ul>${unmet.map(title=>`<li>${esc(title)}</li>`).join('')}</ul></div>`:''}`
      +`${node.nextAction?`<div><b>Next action</b>${storySidebarSectionBody(node.nextAction,'')}</div>`:''}</article>`;
  }).join('');
  const remaining=typeof foundationRemaining==='function'?foundationRemaining(nodes):0;
  const tier=group.foundationTier?` · Foundation tier ${esc(group.foundationTier)}`:'';
  dossierIdentity.innerHTML=`<h2>${esc(group.title)}</h2><p class="dossiersummary">${esc(structuralKindLabel(group.kind))}${tier}</p>`;
  dossierFooter.innerHTML='';
  dbody.innerHTML=`<p>${remaining?`${foundationCountMarkup(remaining)} `:''}${shipped}/${nodes.length} delivery stories shipped</p>`
    +`<ul class="groupstatus"><li>${progress.declaredBlockers} stories with declared blocker notes</li><li>${progress.blockedTasks} blocked agent-work records</li><li>${progress.unmetPrerequisites} stories with unmet prerequisites</li><li>${progress.workStories} stories with agent work</li>${progress.checkpointTotal?`<li>${progress.checkpointDone}/${progress.checkpointTotal} reported checkpoints</li>`:'<li>Checkpoint progress not estimated</li>'}</ul>`
    +`<section class="groupstucklist"><h3>Blockers and next actions</h3>${stuckRows||'<p>No declared blockers, blocked agent-work records, or unmet prerequisites in this group.</p>'}</section>`
    +`<details open><summary>Purpose & details</summary><div class="storymd">${renderStoryMarkdown(group.purpose||group.summary||'No purpose has been recorded for this group.')}</div></details>`
    +`<details open><summary>Plans</summary><div class="storymd">${renderStoryMarkdown(group.plans||'No candidate plans have been recorded for this group.')}</div></details>`
    +(group.h?`<p><a class="story" href="${esc(group.h)}">Open ${esc(structuralKindLabel(group.kind))} source</a></p>`:'');
  dossier.classList.add('open');dossier.setAttribute('aria-hidden','false');document.documentElement.classList.add('dossier-open');
}

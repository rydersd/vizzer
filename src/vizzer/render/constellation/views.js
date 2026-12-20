// ---- routed interactive views ----
// Every panel below reads the exact DATA object and shared filter state used by
// the constellation. Markdown is a deliberate export, never a second UI truth.
const viewPanel=document.getElementById('viewpanel');
const viewMenu=document.getElementById('viewmenu');
const exportMenu=document.getElementById('exportmenu');
const viewBackdrop=document.getElementById('bgcv');
const viewCanvas=document.getElementById('cv');
const viewEntries=()=>DATA.nodes.map((node,index)=>({node,index})).filter(({node,index})=>
  !node.foundation&&visible(node)&&searchMatches[index]);
const viewMeta=n=>[ROLE_LABELS[n.role||'delivery']||n.role,n.st,n.r||'unversioned',n.assess?.band?`size ${n.assess.band}/${n.assess.uncertainty}`:'size unassessed'].join(' · ');
function viewCard(index,detail=''){
  const n=DATA.nodes[index], blocked=(n.oq||[]).length>0;
  return `<button type="button" class="viewcard${blocked?' blocked':''}" data-view-node="${index}"><b>${esc(n.t)}</b><small>${blocked?'<span class="viewflag">answer required · </span>':''}${esc(detail||viewMeta(n))}</small></button>`;
}
const emptyPanel=message=>`<div class="viewemptycopy">${esc(message)}</div>`;
const panelHead=(title,copy)=>`<header class="viewhead"><div><h1>${esc(title)}</h1><p>${esc(copy)}</p></div></header>`;
const velRate=value=>Number(value||0).toFixed(2),velLead=(days,samples)=>days==null?`— (n=${samples||0})`:`${Number(days).toFixed(1)} d (n=${samples})`,velTokens=value=>value==null?'—':String(value),velCount=(n,noun)=>`${n} ${noun}${n===1?'':'s'}`;
const velocityStat=(value,unit,detail='')=>`<div class="velocitystat"><strong>${esc(value)}</strong><span>${esc(unit)}</span>${detail?`<small>${esc(detail)}</small>`:''}</div>`;
const VELOCITY_EMPTY='No persisted lifecycle, merge, build, or spend evidence yet.';
function velocityStats(v){const w=v.window,r=v.recent,span=`${w.days} days`,stats=[velocityStat(velRate(w.shippedPerDay),'shipped / day',`${w.shipped} shipped in ${span}`),velocityStat(velRate(w.prsPerDay),'PRs merged / day',`${velCount(w.prs,'PR')} in ${span}`),velocityStat(velLead(w.leadMedianDays,w.leadSamples),'median lead time, in-flight → shipped','items that jumped straight to shipped are not counted'),velocityStat(velRate(w.buildsPerDay),'owner builds / day',`${velCount(w.builds,'build')} in ${span}`),velocityStat(String(v.wip.length),'in flight now','currently in-flight/building; not evidence of completion')].join(''),recent=r.days?`<p class="viewsubmeta">Last ${r.days} days: ${velRate(r.shippedPerDay)} shipped/day · ${velRate(r.prsPerDay)} PRs/day · lead ${velLead(r.leadMedianDays,r.leadSamples)} · ${velRate(r.buildsPerDay)} builds/day</p>`:'';return {span,stats,recent};}
function renderVelocityStrip(){const v=DATA.velocity,head='<section class="viewsection velocity velocitystrip"><h2>Velocity',link='<p class="viewsubmeta"><a class="velocitylink" href="#velocity">Open Velocity →</a></p>';if(!v||!v.window||!v.window.days)return `${head}</h2><p class="viewsubmeta">${VELOCITY_EMPTY}</p>${link}</section>`;const {span,stats,recent}=velocityStats(v);return `${head} <span>${esc(span)}</span></h2><div class="velocitystats">${stats}</div>${recent}${link}</section>`;}
function renderVelocityView(){const v=DATA.velocity;if(!v||!v.window||!v.window.days)return panelHead('Velocity','Flow metrics over persisted evidence only: lifecycle flips, merged PRs, owner builds, declared spend.')+`<p class="viewsubmeta">${VELOCITY_EMPTY}</p>`;const {span,stats,recent}=velocityStats(v),dayRows=v.days.map(day=>`<tr><td>${esc(day.day)}</td><td>${esc(day.host||'—')}</td><td class="num">${day.shipped}</td><td class="num">${day.prs} (${day.prsVisible}/${day.prsInfra})</td><td class="num">${day.builds}</td><td class="num">${day.started}</td><td class="num">${day.bugOpened}/${day.bugClosed}</td><td class="num">${esc(velTokens(day.tokensM))}</td></tr>`).join(''),hostRows=(v.hosts||[]).map(host=>`<tr><td>${esc(host.host)}</td><td class="num">${host.days}</td><td class="num">${host.shipped}</td><td class="num">${velRate(host.shippedPerDay)}</td><td class="num">${host.prs}</td><td class="num">${velRate(host.prsPerDay)}</td><td class="num">${esc(velLead(host.leadMedianDays,host.leadSamples))}</td><td class="num">${esc(velTokens(host.tokensM))}</td></tr>`).join(''),days=`<details class="velocitydetails" open><summary>Per day, newest first · ${v.days.length} days</summary><table class="viewtable velocitytable"><thead><tr><th>Day</th><th>Host</th><th class="num">Shipped</th><th class="num">PRs</th><th class="num">Owner builds</th><th class="num">→ In flight</th><th class="num">Bug-gaps opened/closed</th><th class="num">Tokens (M)</th></tr></thead><tbody>${dayRows}</tbody></table><p class="velocitycaveat">Tokens show — when no spend was declared for that day; zero is not inferred.</p></details>`,hosts=`<h3>By host — baseline</h3><table class="viewtable velocitytable"><thead><tr><th>Host</th><th class="num">Days</th><th class="num">Shipped</th><th class="num">Shipped / day</th><th class="num">PRs</th><th class="num">PRs / day</th><th class="num">Lead median</th><th class="num">Tokens (M)</th></tr></thead><tbody>${hostRows}</tbody></table>`,warnings=(v.warnings||[]).length?`<p class="velocitycaveat">${v.warnings.map(esc).join('<br>')}</p>`:'',meta=`Window: last ${v.window.days} days ending ${v.anchor||'unrecorded'} · host ${v.currentHost||'unrecorded'} · merges read from ${v.mergeRef||'no git'}`;return panelHead('Velocity','Flow metrics over persisted evidence only: lifecycle flips, merged PRs, owner builds, declared spend.')+`<p class="viewsubmeta">${esc(meta)}</p><div class="velocitystats">${stats}</div>${recent}${days}${hosts}${warnings}`;}
function renderDashboard(entries){
  const radar=DATA.radar?.enabled?`<section class="viewsection"><h2>Cross-project change radar</h2><p>${Object.entries(DATA.radar.counts||{}).map(([state,count])=>`${count} ${esc(state)}`).join(' · ')||'Register a project to begin'} · ${esc(DATA.radar.scannedAt||'Not scanned')}</p><a class="viewcard" href="radar.html">Open change proposals and adoption map →</a></section>`:'';
  // Project navigation is persistent, independently of delivery/search filters.
  const documents=(DATA.projectDocuments||[]).map(id=>nodeById.get(id))
    .filter(index=>index!==undefined);
  const projectHome=documents.length?`<section class="viewsection"><h2>Project library</h2><p>Product specification, change history, wiki and documentation. These shortcuts stay available while you filter work.</p><div class="viewgrid">${documents.map(index=>viewCard(index,'Open project document')).join('')}</div></section>`:'';
  const register=documents.length?`<section class="viewsection"><h2>Work register</h2><p>Tracked work under the current filters. Completion counts these Stories, not the whole product.</p><div class="viewgrid">${entries.filter(({node})=>(node.role||'delivery')==='delivery').map(({index})=>viewCard(index)).join('')||emptyPanel('No delivery Stories match the current filters.')}</div></section>`:'';
  const available=new Set(entries.map(({node})=>node.id));
  const portfolio=DATA.assessment?.portfolio||{};
  const lanes=[
    ['small','High structural-leverage small candidates'],
    ['anchors','Larger anchors'],
    ['defects','Defects by known blast radius'],
    ['questions','Owner decisions'],
    ['occupied','Freshly owned work'],
    ['blocked','Unresolved blockers'],
  ];
  const sections=lanes.map(([key,label])=>{
    const indexes=(Array.isArray(portfolio[key])?portfolio[key]:[])
      .filter(id=>available.has(id)).map(id=>nodeById.get(id)).filter(index=>index!==undefined);
    if(!indexes.length)return '';
    return `<section class="viewsection"><h2>${esc(label)} <span>${indexes.length}</span></h2><div class="viewgrid">${indexes.map(index=>viewCard(index)).join('')}</div></section>`;
  }).join('');
  const fallback=entries.filter(({node})=>(node.role||'delivery')==='delivery'&&node.rec).map(({index})=>viewCard(index)).join('');
  return panelHead('Dashboard','Project documents, recommended next actions, and tracked work.')+renderVelocityStrip()+radar+projectHome+
    (sections||fallback&&`<section class="viewsection"><h2>Recommended</h2><div class="viewgrid">${fallback}</div></section>`||emptyPanel('No dashboard candidates match the current filters.'))+register;
}
const roadmapParams=requestedViewParams();
const roadmapQuery={
  release:roadmapParams.get('column')||'',
  capability:roadmapParams.get('capability')||'',
  order:['default','dependency','modified'].includes(roadmapParams.get('order'))
    ?roadmapParams.get('order'):'default',
};
function roadmapCapabilityId(node){
  return globalThis.VizzerViewQuery.rootGroupId(node.group,structureGroups);
}
function dependencyOrderedIndexes(indexes){
  return globalThis.VizzerViewQuery.dependencyOrder(indexes,DATA.nodes,DATA.edges);
}
function updateRoadmapRoute(){
  const pairs=[];
  if(roadmapQuery.release)pairs.push(`column=${encodeURIComponent(roadmapQuery.release)}`);
  if(roadmapQuery.capability)pairs.push(`capability=${encodeURIComponent(roadmapQuery.capability)}`);
  if(roadmapQuery.order!=='default')pairs.push(`order=${encodeURIComponent(roadmapQuery.order)}`);
  const suffix=pairs.length?`?${pairs.join('&')}`:'';
  if(typeof history!=='undefined'&&typeof history.replaceState==='function')history.replaceState(null,'',`#roadmap${suffix}`);
}
function renderRoadmap(entries){
  const capabilityGroups=(DATA.groups||[]).filter(group=>group.kind==='capability'&&!group.parent)
    .sort((a,b)=>a.title.localeCompare(b.title));
  if(roadmapQuery.release&&!RELS.includes(roadmapQuery.release))roadmapQuery.release='';
  if(roadmapQuery.capability&&!capabilityGroups.some(group=>group.id===roadmapQuery.capability))roadmapQuery.capability='';
  const scoped=entries.filter(({node})=>!roadmapQuery.capability||roadmapCapabilityId(node)===roadmapQuery.capability);
  const dependencyOrder=new Map(dependencyOrderedIndexes(scoped.map(({index})=>index)).map((index,rank)=>[index,rank]));
  const sorter=(a,b)=>roadmapQuery.order==='dependency'
    ?(dependencyOrder.get(a.index)??999999)-(dependencyOrder.get(b.index)??999999)
    :roadmapQuery.order==='modified'
      ?globalThis.VizzerViewQuery.compareModified(a,b)
      :(a.node.pr??999999)-(b.node.pr??999999)||a.node.t.localeCompare(b.node.t);
  const releases=roadmapQuery.release?[roadmapQuery.release]:RELS;
  const columns=releases.map(release=>{
    const rows=scoped.filter(({node})=>relKey(node)===release).sort(sorter);
    const detail=({node})=>roadmapQuery.order==='modified'
      ?`modified ${node.ts?new Date(node.ts*1000).toISOString().slice(0,10):'unknown'} · ${viewMeta(node)}`
      :viewMeta(node);
    return `<section class="viewcolumn" data-roadmap-column="${esc(release)}"><h2>${esc(release.replace('R','v'))} · ${rows.length}</h2>${rows.length?rows.map(({index,node})=>viewCard(index,detail({node}))).join(''):emptyPanel('No matching items')}</section>`;
  }).join('');
  const activeCapability=capabilityGroups.find(group=>group.id===roadmapQuery.capability)?.title||'All capabilities';
  const controls=`<form class="roadmapcontrols" aria-label="Roadmap filters"><label>Column <select data-roadmap-filter="release"><option value="">All columns</option>${RELS.map(release=>`<option value="${esc(release)}"${roadmapQuery.release===release?' selected':''}>${esc(release.replace('R','v'))}</option>`).join('')}</select></label><label>Capability <select data-roadmap-filter="capability"><option value="">All capabilities</option>${capabilityGroups.map(group=>`<option value="${esc(group.id)}"${roadmapQuery.capability===group.id?' selected':''}>${esc(group.title)}</option>`).join('')}</select></label><label>Order <select data-roadmap-filter="order"><option value="default"${roadmapQuery.order==='default'?' selected':''}>Default</option><option value="dependency"${roadmapQuery.order==='dependency'?' selected':''}>Dependency</option><option value="modified"${roadmapQuery.order==='modified'?' selected':''}>Last modified</option></select></label><button type="button" data-roadmap-clear>Clear</button></form>`;
  const empty=!scoped.length?emptyPanel(`No Roadmap items match ${roadmapQuery.release||'all columns'} and ${activeCapability}.`):'';
  return panelHead('Roadmap','Scope release lanes and capabilities, then choose dependency or evidence-backed recency order. Every item opens the shared dossier.')+controls+empty+`<div class="viewcolumns">${columns}</div>`;
}
const structureGroups=new Map((DATA.groups||[]).map(group=>[group.id,group]));
const structureChildren=new Map();
for(const group of structureGroups.values()){
  const parent=group.parent||'';
  if(!structureChildren.has(parent))structureChildren.set(parent,[]);
  structureChildren.get(parent).push(group);
}
for(const children of structureChildren.values())children.sort((a,b)=>a.title.localeCompare(b.title));
function renderStructure(entries){
  const direct=new Map(),includedGroups=new Set();
  for(const entry of entries){
    const group=structureGroups.has(entry.node.group)?entry.node.group:'';
    if(!direct.has(group))direct.set(group,[]);
    direct.get(group).push(entry);
    let current=group,seen=new Set();
    while(current&&structureGroups.has(current)&&!seen.has(current)){
      includedGroups.add(current);seen.add(current);
      current=structureGroups.get(current).parent||'';
    }
  }
  // Product foundations are structural contracts even when no current Story
  // relation points at them. Omitting an unreferenced invariant makes the
  // hierarchy look healthier precisely when its wiring is incomplete.
  for(const group of structureGroups.values())if(group.kind==='foundation'){
    let current=group.id,seen=new Set();
    while(current&&structureGroups.has(current)&&!seen.has(current)){
      includedGroups.add(current);seen.add(current);
      current=structureGroups.get(current).parent||'';
    }
  }
  const descendants=new Map();
  const entriesUnder=id=>{
    if(descendants.has(id))return descendants.get(id);
    const result=[...(direct.get(id)||[])];
    for(const child of structureChildren.get(id)||[]){
      if(includedGroups.has(child.id))result.push(...entriesUnder(child.id));
    }
    descendants.set(id,result);return result;
  };
  const branch=(group,depth)=>{
    const rows=entriesUnder(group.id),delivery=rows.filter(({node})=>(node.role||'delivery')==='delivery');
    const shipped=delivery.filter(({node})=>node.g==='shipped').length;
    const own=(direct.get(group.id)||[]).sort((a,b)=>a.node.t.localeCompare(b.node.t));
    const children=(structureChildren.get(group.id)||[]).filter(child=>includedGroups.has(child.id));
    const open=depth<2||searchTerms.length?' open':'';
    const progress=delivery.length?` · ${shipped}/${delivery.length} delivery shipped`:'';
    const contract=group.p
      ?`<div class="structurecontract">${group.summary?`<p>${esc(group.summary)}</p>`:''}${group.h&&!SERVED?`<a href="${esc(group.h)}">read contract ${icon('arrow-up-right')}</a>`:`<button type="button" data-open-group="${esc(group.id)}">read contract</button>`}</div>`:'';
    return `<details class="structuregroup depth-${depth}"${open}><summary><span><b>${esc(group.title)}${foundationalGroup(group,delivery.map(row=>row.node))?foundationChip():''}</b><small>${esc(group.kind)} · ${rows.length} item${rows.length===1?'':'s'}${esc(progress)}</small></span></summary><div class="structurebody">${contract}${children.map(child=>branch(child,depth+1)).join('')}${own.length?`<div class="structureitems">${own.map(({index})=>viewCard(index)).join('')}</div>`:''}</div></details>`;
  };
  const roots=[...includedGroups].map(id=>structureGroups.get(id)).filter(group=>
    group&&(!group.parent||!includedGroups.has(group.parent))).sort((a,b)=>a.title.localeCompare(b.title));
  const ungrouped=(direct.get('')||[]).sort((a,b)=>a.node.t.localeCompare(b.node.t));
  const body=roots.map(group=>branch(group,0)).join('')+
    (ungrouped.length?`<section class="viewsection"><h2>Ungrouped <span>${ungrouped.length}</span></h2><div class="viewgrid">${ungrouped.map(({index})=>viewCard(index)).join('')}</div></section>`:'');
  return panelHead('Project hierarchy','The source-owned hierarchy under the current area, role, lifecycle, release, and search filters. Facets describe cross-project membership; this tree shows where work is structurally owned.')+(body||emptyPanel('No structured items match the current filters.'));
}
function renderFeatures(entries){
  const grouped=new Map();
  for(const entry of entries){
    const keys=entry.node.facets?.capability?.length?entry.node.facets.capability:[entry.node.c||'uncategorized'];
    for(const key of keys){if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(entry);}
  }
  const sections=[...grouped.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([capability,rows])=>
    `<section class="viewsection"><h2>${esc(capability.replace(/-/g,' '))} <span>${rows.length}</span></h2><div class="viewgrid">${rows.sort((a,b)=>a.node.t.localeCompare(b.node.t)).map(({index})=>viewCard(index)).join('')}</div></section>`).join('');
  return panelHead('Features','A searchable capability index over the same visible item slice. Cross-capability items appear in every capability they serve.')+(sections||emptyPanel('No features match the current filters.'));
}
function renderCompletion(entries){
  const grouped=new Map();
  for(const entry of entries){const role=entry.node.role||'delivery';if(!grouped.has(role))grouped.set(role,[]);grouped.get(role).push(entry);}
  const sections=[...grouped.entries()].map(([role,roleEntries])=>{
    const total=roleEntries.length;
    const metrics=Object.entries(GLAB).map(([group,label])=>{
      const count=roleEntries.filter(({node})=>node.g===group).length;
      return `<button type="button" class="metric" data-view-group="${esc(group)}"><strong>${count}</strong><span>${esc(label)} · ${total?Math.round(100*count/total):0}%</span></button>`;
    }).join('');
    const questionCount=roleEntries.reduce((sum,{node})=>sum+(node.oq||[]).length,0);
    return `<section class="viewsection"><h2>${esc(ROLE_LABELS[role]||role)} <span>${total}</span></h2><div class="metricgrid">${metrics}${role==='delivery'?`<button type="button" class="metric" data-question-metric><strong>${questionCount}</strong><span>answers required</span></button>`:''}</div></section>`;
  }).join('');
  return panelHead('Completion','Lifecycle and regression debt are computed within each item role, so supporting records cannot inflate or dilute delivery completion.')+
    (sections||emptyPanel('No completion records match the current filters.'));
}
function renderWorkstreams(entries){
  const payload=DATA.workstreams||{}, streams=Array.isArray(payload.workstreams)?payload.workstreams:[];
  const sessions=Array.isArray(payload.sessions)?payload.sessions:[], discussions=Array.isArray(payload.discussions)?payload.discussions:[];
  const collisions=Array.isArray(payload.collisions)?payload.collisions:[];
  const visibleIds=new Set(entries.map(({node})=>node.id));
  const rows=streams.filter(stream=>!stream.storyIds.length||stream.storyIds.some(id=>visibleIds.has(id)));
  const sourceSummary=(DATA.sourceAreas||[]).map(area=>`${area.title} · ${area.role}`).join(' | ');
  const collisionCopy=collisions.length?`<section class="workstreamalerts"><h2>Coordination warnings <span>${collisions.length}</span></h2>${collisions.map(collision=>
    `<div class="workstreamalert"><b>${esc(collision.kind.replace(/-/g,' '))}</b><span>${esc(collision.workstreams.join(' ↔ '))}</span><small>${esc(collision.values.join(', '))}</small></div>`).join('')}</section>`:'';
  const cards=rows.map(stream=>{
    const streamSessions=sessions.filter(session=>session.workstreamId===stream.id);
    const streamDiscussions=discussions.filter(entry=>entry.workstreamId===stream.id);
    const stories=stream.storyIds.map(id=>nodeById.get(id)).filter(index=>index!==undefined&&visibleIds.has(DATA.nodes[index].id));
    const live=streamSessions.filter(session=>session.state==='active'&&Date.now()<Date.parse(session.leaseExpiresAt));
    const sessionRows=streamSessions.length?streamSessions.map(session=>{
      const fresh=session.state==='active'&&Date.now()<Date.parse(session.leaseExpiresAt);
      return `<li class="worksession ${fresh?'fresh':'stale'}"><b>${esc(session.actor)}</b><span>${esc(session.model)} · ${esc(session.role)} · ${fresh?'live':'stale/stopped'}</span><small>${esc(session.branch)} · lease ${esc(session.leaseExpiresAt)}</small></li>`;
    }).join(''):'<li class="worksession stale"><span>No registered session</span></li>';
    const discussionRows=streamDiscussions.length?streamDiscussions.slice(-8).map(entry=>
      `<li class="workdiscussion ${esc(entry.kind)}"><b>${esc(entry.author)} · ${esc(entry.kind)} · ${esc(entry.scope)}</b><span>${esc(entry.body)}</span>${entry.ownerQuestionId?`<small>owner question: ${esc(entry.ownerQuestionId)}</small>`:''}</li>`).join(''):'<li class="workdiscussion"><span>No peer discussion recorded</span></li>';
    return `<article class="workstreamcard" data-workstream="${esc(stream.id)}"><header><div><span class="workstatus">${esc(stream.status)}</span><h2>${esc(stream.title)}</h2><p>${esc(stream.objective)}</p></div><strong>${stream.total?`${stream.completed}/${stream.total}`:'unestimated'}</strong></header><div class="workprogress"><i style="width:${stream.total?Math.round(100*stream.completed/stream.total):0}%"></i></div><dl><div><dt>Lead</dt><dd>${esc(stream.lead)}</dd></div><div><dt>Reviewer</dt><dd>${esc(stream.reviewer)}</dd></div><div><dt>Checkpoint</dt><dd>${esc(stream.checkpoint)}</dd></div><div><dt>Live sessions</dt><dd>${live.length}</dd></div></dl><div class="workstories">${stories.map(index=>viewCard(index)).join('')}</div><details><summary>Sessions · ${streamSessions.length}</summary><ul>${sessionRows}</ul></details><details><summary>Peer discussion · ${streamDiscussions.length}</summary><ul>${discussionRows}</ul></details><details><summary>Scopes and sequencing</summary><p><b>Depends on:</b> ${esc(stream.dependsOn.join(', ')||'none')}</p><p><b>Allowed paths:</b> ${esc(stream.allowedPaths.join(', ')||'none')}</p><p><b>Shared paths:</b> ${esc(stream.sharedPaths.join(', ')||'none')}</p></details></article>`;
  }).join('');
  const meta=`Revision ${payload.revision??0} · runtime ${payload.runtimeRevision??0}${sourceSummary?` · sources: ${sourceSummary}`:''}`;
  return panelHead('Workstreams','Concurrent ownership, leased sessions, path scopes, peer discussion, escalation, and integration warnings. Chat memory is not coordination state.')+`<p class="viewsubmeta">${esc(meta)}</p>${collisionCopy}${cards?`<div class="workstreamgrid">${cards}</div>`:emptyPanel('No configured workstream intersects the current filters.')}`;
}
function renderLedgers(entries){
  const available=new Set(entries.map(({index})=>index));
  const rows=(DATA.work||[]).map((work,index)=>({work,index})).filter(({work})=>available.has(work.n))
    .sort((a,b)=>String(b.work.updatedAt).localeCompare(String(a.work.updatedAt)));
  if(!rows.length)return panelHead('Ledgers','Active ownership and checkpoint state under the current filters.')+emptyPanel('No ledger records match the current filters.');
  const body=rows.map(({work})=>`<tr><td><button type="button" data-view-node="${work.n}">${esc(DATA.nodes[work.n].t)}</button></td><td>${esc(work.agent)}</td><td>${esc(work.state)}</td><td>${work.total?`${work.done}/${work.total}`:'unestimated'}</td><td>${esc(work.checkpoint||'—')}</td><td>${esc(work.updatedAt)}</td></tr>`).join('');
  return panelHead('Ledgers','Sortable-by-source ownership, progress, blockers, and staleness; story rows open the shared dossier.')+`<table class="viewtable"><thead><tr><th>Story</th><th>Owner</th><th>State</th><th>Progress</th><th>Checkpoint</th><th>Updated</th></tr></thead><tbody>${body}</tbody></table>`;
}
function bindInteractiveView(){
  viewPanel.querySelectorAll('[data-roadmap-filter]').forEach(control=>control.addEventListener('change',()=>{
    roadmapQuery[control.dataset.roadmapFilter]=control.value;updateRoadmapRoute();renderCurrentView();
  }));
  viewPanel.querySelector('[data-roadmap-clear]')?.addEventListener('click',()=>{
    roadmapQuery.release='';roadmapQuery.capability='';roadmapQuery.order='default';updateRoadmapRoute();renderCurrentView();
  });
  viewPanel.querySelectorAll('[data-view-node]').forEach(button=>button.addEventListener('click',()=>{
    const index=Number(button.dataset.viewNode);
    if(Number.isInteger(index)&&index>=0&&index<DATA.nodes.length)openNode(index);
  }));
  viewPanel.querySelectorAll('[data-view-group]').forEach(button=>button.addEventListener('click',()=>{
    const selected=button.dataset.viewGroup;
    for(const group of Object.keys(filt)){filt[group]=group===selected;lifecycleButtons[group]?.classList.toggle('on',filt[group]);}
    applyViewState(button);
  }));
  viewPanel.querySelector('[data-question-metric]')?.addEventListener('click',()=>setQuestionFilter(true));
  viewPanel.querySelectorAll('[data-open-group]').forEach(button=>button.addEventListener('click',async()=>{
    button.disabled=true;
    try{
      const response=await fetch('/api/open/'+encodeURIComponent(button.dataset.openGroup),{method:'POST'});
      if(!response.ok)throw new Error('open failed');
      button.textContent='contract opened';
    }catch(_){button.textContent='could not open';button.disabled=false;}
  }));
}
function renderCurrentView(){
  if(currentView==='constellation'){viewPanel.hidden=true;return;}
  const entries=viewEntries();
  viewPanel.hidden=false;
  viewPanel.innerHTML=currentView==='dashboard'?renderDashboard(entries)
    :currentView==='velocity'?renderVelocityView()
    :currentView==='journeys'?renderJourneys(entries)
    :currentView==='roadmap'?renderRoadmap(entries)
    :currentView==='structure'?renderStructure(entries)
    :currentView==='features'?renderFeatures(entries)
    :currentView==='completion'?renderCompletion(entries)
    :currentView==='workstreams'?renderWorkstreams(entries)
    :currentView==='reviews'?renderReviews()
    :renderLedgers(entries);
  bindInteractiveView();
  if(currentView==='reviews')bindReviewView();
}
function switchView(view,focus=false){
  currentView=ROUTE_VIEWS.has(view)?view:'constellation';
  document.documentElement.setAttribute('data-view',currentView);
  viewBackdrop.hidden=currentView!=='constellation';
  viewCanvas.hidden=currentView!=='constellation';
  document.getElementById('hint').hidden=currentView!=='constellation';
  viewMenu.querySelectorAll('[data-view]').forEach(link=>{
    const active=link.dataset.view===currentView;
    if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  });
  viewMenu.open=false;exportMenu.open=false;
  renderCurrentView();
  if(focus)(currentView==='constellation'?viewCanvas:viewPanel).focus();
}
function openRequestedStory(){
  const id=requestedViewParams().get('story');
  if(!id)return false;
  const canonicalId=DATA.storyAliases?.[id]||id;
  const index=nodeById.get(canonicalId);
  if(index===undefined)return false;
  openNode(index);return true;
}
addEventListener('hashchange',()=>{switchView(requestedView(),true);openRequestedStory();});

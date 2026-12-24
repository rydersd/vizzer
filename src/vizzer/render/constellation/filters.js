// ---- top bar ----
const itemNodes = DATA.nodes.filter(n=>!n.foundation);
const deliveryNodes = itemNodes.filter(n=>(n.role||'delivery')==='delivery');
const questionStoryN = deliveryNodes.filter(nodeHasOwnerQuestions).length;
const meterFill=document.getElementById('meterfill'), meterLabel=document.getElementById('meterlab');
meterLabel.innerHTML = `<span id="shippedcount"></span> · <span id="defectcount" class="defectcount"></span> · <button type="button" id="questionfilter" class="questioncount" aria-pressed="false" aria-controls="cv"></button> · <span id="completioncount"></span>`;
const shippedCount=document.getElementById('shippedcount');
const defectCount=document.getElementById('defectcount');
const completionCount=document.getElementById('completioncount');
const questionFilter=document.getElementById('questionfilter');
const searchForm=document.getElementById('search'), searchInput=document.getElementById('searchinput');
const searchClear=document.getElementById('searchclear'), searchCount=document.getElementById('searchcount');
const viewEmpty=document.getElementById('viewempty');
const capabilityMeters=new Map();
let currentQuestionCountLabel='';
let currentQuestionButtonLabel='';
function updateVisibleCounts(){
  // Delivery health is intentionally scoped to delivery items. Catalog rows,
  // evidence ledgers, decisions, and references are useful context, not stories.
  const metricNodes=deliveryNodes.filter(n=>filt[n.g]&&rfilt[relKey(n)]&&passesAreaFilters(n)
    &&(!questionOnly||nodeHasOwnerQuestions(n))&&passesHierarchyFocus(n));
  const shipped=metricNodes.filter(n=>n.g==='shipped').length;
  const bugGaps=metricNodes.filter(n=>n.st==='bug-gap').length;
  const questionStories=metricNodes.filter(nodeHasOwnerQuestions).length;
  const questions=metricNodes.reduce((total,n)=>total+(n.oq||[]).length,0);
  const completion=100*shipped/Math.max(1,metricNodes.length);
  currentQuestionCountLabel=`${questions} open owner question${questions===1?'':'s'} across ${questionStories} stor${questionStories===1?'y':'ies'}`;
  currentQuestionButtonLabel=`${questions} answer${questions===1?'':'s'} required · ${questionStories} blocked stor${questionStories===1?'y':'ies'}`;
  meterFill.style.width=completion.toFixed(1)+'%';
  shippedCount.textContent=`${shipped}/${metricNodes.length} delivery shipped`;
  defectCount.textContent=`${bugGaps} bug gap${bugGaps===1?'':'s'} open`;
  questionFilter.textContent=currentQuestionButtonLabel;
  syncQuestionCountAttention(questions>0);
  completionCount.textContent=completion.toFixed(0)+'%';
  questionFilter.disabled=questions===0&&!questionOnly;
  const action=questionOnly?'Remove owner-question filter':'Show only stories with explicit owner questions';
  questionFilter.title=questions===0&&!questionOnly?'No explicit owner questions in the current filters':action;
  questionFilter.setAttribute('aria-label',questions===0&&!questionOnly?questionFilter.title:`${action}. ${currentQuestionCountLabel}.`);
}
function updateViewStatus(){
  let visibleCount=0, matchingCount=0, visibleQuestionCount=0;
  DATA.nodes.forEach((node,i)=>{
    if(node.foundation||!visible(node))return;
    visibleCount++;
    visibleQuestionCount+=(node.oq||[]).length;
    if(searchMatches[i])matchingCount++;
  });
  searchCount.textContent=searchTerms.length
    ?`${matchingCount} search result${matchingCount===1?'':'s'} within ${visibleCount} visible item${visibleCount===1?'':'s'}`
    :questionOnly
      ?`${visibleQuestionCount} owner question${visibleQuestionCount===1?'':'s'} across ${visibleCount} visible stor${visibleCount===1?'y':'ies'}`
      :`${visibleCount} items`;
  const empty=visibleCount===0;
  viewEmpty.textContent=empty
    ?(questionOnly?'No stories with owner questions match the current filters.':'No items match the current filters.')
    :'';
  viewEmpty.classList.toggle('show',empty);
  updateVisibleCounts();
  railAfterViewState();
  renderCurrentView();
}
function applyViewState(focusFallback=null){
  clearPointerState();
  retarget();
  updateViewStatus();
  refreshDossier();
}
function setQuestionFilter(active){
  questionOnly=Boolean(active&&questionStoryN);
  questionFilter.classList.toggle('on',questionOnly);
  questionFilter.setAttribute('aria-pressed',String(questionOnly));
  applyViewState(questionFilter);
}
questionFilter.addEventListener('click',()=>setQuestionFilter(!questionOnly));
function updateSearch(){
  searchTerms=searchInput.value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  searchMatches=DATA.nodes.map(matchesSearch);
  searchClear.disabled=searchTerms.length===0;
  updateViewStatus();
}
searchForm.addEventListener('submit',event=>event.preventDefault());
searchInput.addEventListener('input',updateSearch);
searchClear.addEventListener('click',()=>{ searchInput.value=''; updateSearch(); searchInput.focus(); });
addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!event.defaultPrevented&&searchTerms.length&&
      !document.getElementById('dossier').classList.contains('open')){
    event.preventDefault(); searchInput.value=''; updateSearch(); searchInput.focus();
  }
});
updateSearch();
const chips = document.getElementById('chips');
function bindToggleOrSolo(button,key,keys,state,sync){
  let holdTimer=null,held=false,suppressClick=false;
  const clearHold=()=>{if(holdTimer!==null){clearTimeout(holdTimer);holdTimer=null;}};
  button.addEventListener('pointerdown',event=>{
    if(event.button!=null&&event.button!==0)return;
    held=false;suppressClick=false;clearHold();
    holdTimer=setTimeout(()=>{
      held=true;suppressClick=true;
      for(const candidate of keys)state[candidate]=candidate===key;
      sync();applyViewState(button);
    },700);
  });
  button.addEventListener('pointerup',clearHold);
  button.addEventListener('pointercancel',()=>{clearHold();held=false;suppressClick=false;});
  button.addEventListener('pointerleave',clearHold);
  button.addEventListener('click',event=>{
    clearHold();
    if(held||suppressClick){event.preventDefault();held=false;suppressClick=false;return;}
    state[key]=!state[key];sync();applyViewState(button);
  });
}
function syncLifecycle(){
  for(const group of Object.keys(GLAB)){
    lifecycleButtons[group].classList.toggle('on',filt[group]);
    lifecycleButtons[group].setAttribute('aria-pressed',String(filt[group]));
  }
}
for (const g of Object.keys(GLAB)){
  const b = document.createElement('button'); b.className='chip on'; b.innerHTML=`<i></i>${GLAB[g]}`;
  b.setAttribute('data-group',g);b.setAttribute('aria-pressed','true');
  b.title=`Click to toggle ${GLAB[g]}; hold to show only ${GLAB[g]}`;
  const dot = b.querySelector('i');
  if (g==='specced'){ dot.style.border = `1.5px solid var(--${g})`; }
  else if(g!=='shipped'&&g!=='buggap')dot.style.background = `var(--${g})`;
  lifecycleButtons[g]=b;
  bindToggleOrSolo(b,g,Object.keys(GLAB),filt,syncLifecycle);
  chips.appendChild(b);
}
// releases: segmented control (v0–v3 map to R0–R3, v? = unset) · click toggles ·
// press-and-hold ~1s solos that version · × resets to all
const rsep = document.createElement('span');
rsep.style.cssText = 'width:1px;align-self:stretch;background:var(--line);margin:0 4px';
chips.appendChild(rsep);
const seg = document.createElement('div'); seg.className='seg';
const segBtns = {};
function syncSeg(){ for (const r of RELS){segBtns[r].classList.toggle('on', rfilt[r]);segBtns[r].setAttribute('aria-pressed',String(rfilt[r]));} }
for (const r of RELS){
  const b = document.createElement('button'); b.className='on';
  b.textContent = r.replace('R','v');
  b.setAttribute('aria-pressed','true');
  b.title=`Click to toggle ${b.textContent}; hold to show only ${b.textContent}`;
  segBtns[r] = b; seg.appendChild(b);
  bindToggleOrSolo(b,r,RELS,rfilt,syncSeg);
}
chips.appendChild(seg);
const xb = document.createElement('button'); xb.className='clearx';
xb.innerHTML = icon('xmark'); xb.title = 'reset version filter'; xb.setAttribute('aria-label','reset version filter');
xb.onclick = ()=>{ for (const k of RELS) rfilt[k] = true; syncSeg(); applyViewState(xb); };
chips.appendChild(xb);
// Item roles keep delivery truth separate from supporting project records.
chips.appendChild(rsep.cloneNode());
const roleSeg=document.createElement('div');roleSeg.className='seg';
roleSeg.setAttribute('role','group');roleSeg.setAttribute('aria-label','Item role');
const roleButtons={};
const orderedRoles=['delivery','coverage','evidence','decision','reference'].filter(role=>availableRoles.includes(role));
for(const role of ['all',...orderedRoles]){
  const b=document.createElement('button');b.textContent=ROLE_LABELS[role]||role;
  b.className=roleFocus===role?'on':'';b.setAttribute('aria-pressed',String(roleFocus===role));
  b.onclick=()=>{roleFocus=role;
    for(const [key,button] of Object.entries(roleButtons)){
      button.classList.toggle('on',key===roleFocus);button.setAttribute('aria-pressed',String(key===roleFocus));
    }
    applyViewState(b);
  };
  roleButtons[role]=b;roleSeg.appendChild(b);
}
chips.appendChild(roleSeg);
// size-mode chips (radio): time concentration vs delivery-size evidence
chips.appendChild(rsep.cloneNode());
const sizeChips = {};
for (const m of ['time','delivery']){
  const b = document.createElement('button'); b.className = 'chip'+(sizeMode===m?' on':'');
  b.textContent = 'size: '+m;
  b.onclick = ()=>{ if (sizeMode===m) return; sizeMode = m;
    for (const k in sizeChips) sizeChips[k].classList.toggle('on', k===sizeMode);
    layout(); retarget(); };
  sizeChips[m] = b; chips.appendChild(b);
}
// Switchable lenses. Risk/history/judgment remain future data contracts, not placebo UI.
chips.appendChild(rsep.cloneNode());
const lensSeg = document.createElement('div'); lensSeg.className='seg';
lensSeg.setAttribute('role','group'); lensSeg.setAttribute('aria-label','Graph lenses');
for (const [key,label] of [['delivery','Delivery'],['activity','Activity'],['structure','Structure'],['progress','Progress']]){
  const b=document.createElement('button'); b.className='on'; b.textContent=label;
  b.setAttribute('aria-pressed','true'); b.setAttribute('aria-label',label+' lens');
  b.onclick=()=>{ lens[key]=!lens[key]; b.classList.toggle('on',lens[key]);
    b.setAttribute('aria-pressed',String(lens[key]));
    refreshDossier(); };
  lensButtons[key]=b;
  lensSeg.appendChild(b);
}
chips.appendChild(lensSeg);
// ---- rail ----
const rail = document.getElementById('rail');
const structuralKindLabel=kind=>({capability:'capability',subcapability:'sub-capability',tool:'tool',utility:'utility',assistance:'assistance'}[kind]||kind||'');
const structuralTitle=group=>group.title.replace(/^(?:Subcapability|Tool|Utility|Assistance)\s*·\s*/i,'');
const railStorageScope=`${String(DATA.projectId||DATA.title||'project')}|${String(location.pathname||'')}`;
const railDisclosureKey=`vizzer.rail.expanded.${encodeURIComponent(railStorageScope)}`;
let savedRailDisclosure={};
if(DATA.projectIdConfigured){try{savedRailDisclosure=JSON.parse(sessionStorage.getItem(railDisclosureKey)||'{}');if(!savedRailDisclosure||typeof savedRailDisclosure!=='object'||Array.isArray(savedRailDisclosure))savedRailDisclosure={};}catch(_){savedRailDisclosure={};}}
function railDisclosureOpen(id,fallback=false){return Object.prototype.hasOwnProperty.call(savedRailDisclosure,id)?Boolean(savedRailDisclosure[id]):fallback;}
function saveRailDisclosure(id,open){savedRailDisclosure[id]=Boolean(open);if(DATA.projectIdConfigured){try{sessionStorage.setItem(railDisclosureKey,JSON.stringify(savedRailDisclosure));}catch(_){}}}
const capTail=id=>id.includes(':')?id.slice(id.indexOf(':')+1):id;
function foundationalGroup(group,nodes=[]){
  const seen=new Set();let current=group;
  while(current&&!seen.has(current.id)){
    seen.add(current.id);
    if(current.kind==='foundation'||current.foundational===true)return true;
    current=(DATA.groups||[]).find(parent=>parent.id===current.parent);
  }
  return nodes.some(node=>nodeFoundationTier(node)!==null);
}
const groupsById=new Map((DATA.groups||[]).map(group=>[group.id,group]));
function nodeFoundationTier(node){
  if(node.foundational===true||(node.tags||[]).some(tag=>/^(foundation|foundational)$/i.test(tag)))return 'tagged';
  let groupId=node.group||'',seen=new Set();
  while(groupId&&!seen.has(groupId)){
    seen.add(groupId);const group=groupsById.get(groupId);if(!group)break;
    if(group.foundationTier!=null)return group.foundationTier;
    if(group.kind==='foundation'||group.foundational===true)return 'foundation';
    groupId=group.parent||'';
  }
  return null;
}
function foundationRemaining(nodes=[]){
  return new Set(nodes.filter(node=>!node.foundation&&(node.role||'delivery')==='delivery'&&node.g!=='shipped'&&nodeFoundationTier(node)!==null).map(node=>node.id)).size;
}
// Every item that waits on something not shipped yet.
function unmetPrerequisiteIds(){
  const waiting=new Set();
  for(const [from,to] of DATA.edges||[]){
    const dependency=DATA.nodes[from],dependent=DATA.nodes[to];
    if(dependent&&dependency&&dependency.g!=='shipped')waiting.add(dependent.id);
  }
  return waiting;
}
function groupProgressDetails(nodes=[],waiting=unmetPrerequisiteIds()){
  const prerequisites=new Set(nodes.filter(node=>waiting.has(node.id)).map(node=>node.id));
  const work=nodes.flatMap(node=>(node.aw||[]).map(index=>DATA.work[index]).filter(Boolean));
  const blockedTasks=work.filter(entry=>entry.state==='blocked').length;
  const checkpointDone=work.reduce((sum,entry)=>sum+(Number.isFinite(entry.done)?entry.done:0),0);
  const checkpointTotal=work.reduce((sum,entry)=>sum+(Number.isFinite(entry.total)?entry.total:0),0);
  return {declaredBlockers:nodes.filter(node=>Boolean(node.blockers)).length,
    blockedTasks,unmetPrerequisites:prerequisites.size,
    workStories:nodes.filter(node=>(node.aw||[]).length>0).length,
    checkpointDone,checkpointTotal,prerequisites};
}
// Feedback on a capability: ruled items by their verdict, then unruled drafts
// as proposed (never folded into a verdict). No feedback, no badge.
function feedbackBadgeText(entry){
  if(!entry)return '';
  const parts=['fits','extends','conflicts','outside']
    .filter(verdict=>(entry.verdicts||{})[verdict]>0)
    .map(verdict=>`${entry.verdicts[verdict]} ${verdict}`);
  if(entry.proposed>0)parts.push(`${entry.proposed} proposed`);
  return parts.length?`Feedback: ${parts.join(' · ')}`:'';
}
function selectHierarchy(capability,groupId=null){
  if(typeof questionEditor!=='undefined'&&questionEditor)return false;
  const alreadySelected=capFocus===capability&&groupFocus===groupId;
  capFocus=alreadySelected?null:capability;
  groupFocus=alreadySelected?null:groupId;
  applyViewState();
  const area=planningAreaFor(capability,groupId);
  if(area)openPlanningArea(area.id);
  else if(groupId&&typeof openHierarchyDetails==='function')openHierarchyDetails(groupId);
  else openCapabilityDependencyPeriphery(capability);
}
function railMeterStats(nodes){
  const shown=nodes.filter(node=>filt[node.g]&&rfilt[relKey(node)]&&(!questionOnly||nodeHasOwnerQuestions(node)));
  return {nodes:shown,shipped:shown.filter(node=>node.g==='shipped').length,bugs:shown.filter(node=>node.st==='bug-gap').length};
}
// Read once per drawing of the list, not once per group.
let railWaitingIds=new Set();
function railMeterModel(key,label,nodes,{kind='',foundational=false,rank}={}){
  const stats=railMeterStats(nodes),remaining=foundationRemaining(stats.nodes);
  const detail=groupProgressDetails(nodes,railWaitingIds),signals=[];
  if(detail.declaredBlockers)signals.push(`${detail.declaredBlockers} declared blocker${detail.declaredBlockers===1?'':'s'}`);
  if(detail.blockedTasks)signals.push(`${detail.blockedTasks} blocked task${detail.blockedTasks===1?'':'s'}`);
  if(detail.unmetPrerequisites)signals.push(`${detail.unmetPrerequisites} unmet prerequisite${detail.unmetPrerequisites===1?'':'s'}`);
  if(detail.workStories)signals.push(`${detail.workStories} stories with agent work`);
  if(detail.checkpointTotal)signals.push(`${detail.checkpointDone}/${detail.checkpointTotal} checkpoints`);
  const aria=`${label}, ${stats.shipped} of ${stats.nodes.length} delivery items shipped, ${stats.bugs} bug gap${stats.bugs===1?'':'s'} open`;
  const model={key,label,kind:structuralKindLabel(kind),foundational,foundationRemaining:remaining,
    count:`${stats.shipped}/${stats.nodes.length}`,
    shippedWidth:(100*stats.shipped/Math.max(1,stats.nodes.length)).toFixed(1)+'%',
    bugsWidth:(100*stats.bugs/Math.max(1,stats.nodes.length)).toFixed(1)+'%',
    ariaLabel:remaining?`${aria}, ${remaining} unfinished foundational ${remaining===1?'story':'stories'}`:aria,
    signals:signals.join(' · '),rank};
  capabilityMeters.set(key,{label,nodes,foundational,model});
  return model;
}
const focusExitActions={exit:()=>exitClusterFocus()};
function focusExitModel(){return{text:clusterFocus?`Exit ${capabilityTitle(clusterFocus)} focus (Esc)`:'',shown:Boolean(clusterFocus)};}
function syncFocusExitControl(){
  window.VizzerReact?.renderRegion('focus-exit',focusExitModel(),focusExitActions);
}
addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.defaultPrevented||document.getElementById('dossier').classList.contains('open'))return;
  if(exitClusterFocus()){event.preventDefault();syncFocusExitControl();}
});
// With a configured cluster level, a cluster is every group of that kind with
// the cluster's slug (ipad/painting and shared/painting are both `painting`).
const groupSlug=group=>group.id.split(':').pop().split('/').pop();
const clusterLevelHeading=level=>{const t=level.replace(/-/g,' ');const p=/y$/.test(t)?t.slice(0,-1)+'ies':t+'s';return p.charAt(0).toUpperCase()+p.slice(1);};
function railRankModel(node){
  const info=railRankInfo(node);
  return {kind:info.kind,label:info.label,title:railWhyRank(node),ariaLabel:info.kind==='ranked'?`priority rank ${info.rank}`:info.label};
}
function railGroupRankModel(info){return{kind:info.kind,label:info.label,title:RAIL_EPIC_RANK_RULE};}
function railStoryModel(node){
  const index=nodeById.get(node.id),passes=railStoryPasses(index);
  return{id:node.id,index,title:node.t,wrapped:railPrioHasRanks()||railCanPlan(),checkbox:railCanPlan()&&!node.foundation,
    checked:railPrio.ready&&bulkSelection.has(index),disabled:!passes,filtered:!passes,
    context:railContext?.storyId===node.id,menu:Boolean(railCanPlan()&&railPrio.ready),rank:railPrioHasRanks()?railRankModel(node):undefined};
}
let railContext=null;
// The groups that have a row of their own; a cluster's own group is its heading.
const railListedGroups=new Set();
const railRoots=new Map((DATA.groups||[]).filter(group=>!group.parent).map(group=>[capTail(group.id),group]));
const railClusterGroups=capability=>DATA.clusterLevel
  ?(DATA.groups||[]).filter(group=>group.kind===DATA.clusterLevel&&groupSlug(group)===capability).sort((a,b)=>a.id.localeCompare(b.id)):[];
function railRootGroup(capability){
  if(!DATA.clusterLevel)return railRoots.get(capability);
  const clusters=railClusterGroups(capability);
  return clusters.length===1?clusters[0]:null;
}
const railRootId=capability=>`root:${railRootGroup(capability)?.id||capability}`;
let railPlanningAreaModels=[];
function renderCapabilityModel(){
  const heading=DATA.clusterLevel?clusterLevelHeading(DATA.clusterLevel):(DATA.groups||[]).some(group=>!group.parent&&group.kind==='platform')?'Platforms':'Capabilities';
  const groups=DATA.groups||[];
  const capOrder=(a,b)=>DATA.caps[b].total-DATA.caps[a].total||a.localeCompare(b);
  const orderedCaps=railCapabilityOrder([...caps].sort(capOrder),capOrder);
  const capabilities=orderedCaps.map((capability,index)=>{
    const clusterGroups=railClusterGroups(capability),root=railRootGroup(capability);
    const summaryNodes=deliveryNodes.filter(node=>node.c===capability),rootRailId=railRootId(capability);
    const clusterTitle=DATA.clusterTitles?.[capability]||root?.title||capability.replace(/-/g,' ')||'Project';
    const feedbackText=feedbackBadgeText(DATA.feedback[capability]);
    const kindOrder={platform:0,capability:1,epic:2,tool:3,subcapability:4,utility:5,assistance:6};
    const byKindThenTitle=(a,b)=>(kindOrder[a.kind]??9)-(kindOrder[b.kind]??9)||structuralTitle(a).localeCompare(structuralTitle(b));
    const childrenByParent=new Map();
    for(const group of groups){const siblings=childrenByParent.get(group.parent)||[];siblings.push(group);childrenByParent.set(group.parent,siblings);}
    // `label` names a cluster group by its parent when one cluster spans several
    // parents, so two `Painting` rows read as `Shared` and `iPad`.
    const renderGroup=(group,depth,label='')=>{
      const title=label||structuralTitle(group);
      const matches=node=>nodeBelongsToGroup(node,group.id),nodes=deliveryNodes.filter(matches);
      if(!nodes.length)return null;
      railListedGroups.add(group.id);
      const childGroups=(childrenByParent.get(group.id)||[]).slice().sort(railGroupCompare(byKindThenTitle));
      const direct=deliveryNodes.filter(node=>node.group===group.id);
      const hasChildren=childGroups.length>0||direct.length>0;
      const foundational=foundationalGroup(group,nodes),rank=railPrioHasRanks()?railGroupRankModel(railGroupInfoFor(group)):undefined;
      if(!hasChildren){
        return{id:group.id,capability,depth,details:false,open:false,context:railContext?.groupId===group.id,
          meter:railMeterModel(`${capability}\u0000${group.id}`,title,nodes,{kind:group.kind,foundational,rank}),
          selected:groupFocus===group.id,children:[]};
      }
      const railId=`group:${group.id}`;
      return{id:group.id,capability,railId,depth,details:true,
        open:groupFocus===group.id||railDisclosureOpen(railId,false),context:railContext?.groupId===group.id,
        meter:railMeterModel(`${capability}\u0000${group.id}`,title,nodes,{kind:group.kind,foundational,rank}),
        all:railMeterModel(`all:${group.id}`,`All ${structuralKindLabel(group.kind)||'work'}`,nodes,{kind:group.kind,foundational}),
        selected:groupFocus===group.id,
        children:[...childGroups.map(child=>renderGroup(child,depth+1)).filter(Boolean),...railSortStories(direct).map(railStoryModel)]};
    };
    const children=railSortStories(deliveryNodes.filter(node=>node.group===root?.id||(node.c===capability&&!node.group))).map(railStoryModel);
    if(clusterGroups.length>1){
      const byId=new Map(groups.map(group=>[group.id,group]));
      children.push(...clusterGroups.map(group=>renderGroup(group,1,structuralTitle(byId.get(group.parent)||group))).filter(Boolean));
    }else children.push(...(childrenByParent.get(root?.id)||[]).slice().sort(railGroupCompare(byKindThenTitle)).map(group=>renderGroup(group,1)).filter(Boolean));
    const foundational=foundationalGroup(root,summaryNodes),rank=railPrioHasRanks()?railGroupRankModel(railCapabilityInfo(capability)):undefined;
    return{id:capability,groupId:root?.id,railId:rootRailId,
      open:capFocus===capability||railDisclosureOpen(rootRailId,!capFocus&&index===0),context:railContext?.capability===capability,
      meter:railMeterModel(`capability:${capability}`,clusterTitle,summaryNodes,{foundational,rank}),feedback:feedbackText,
      all:railMeterModel(`all:${capability}`,'All work',summaryNodes,{kind:'capability',foundational}),
      selected:capFocus===capability&&!groupFocus,children};
  });
  return{heading,capabilities};
}
// Where a story lives: its capability, the root group and the chain of nested
// groups between the root and the story.
function nodeHierarchyPath(node){
  const chain=[],seen=new Set();let current=node?.group||'';
  while(current&&!seen.has(current)){
    seen.add(current);const group=hierarchyGroups.get(current);
    if(!group)break;chain.unshift(group);current=group.parent||'';
  }
  const capability=node?.c||'';
  const root=chain.find(group=>!group.parent)||(DATA.groups||[]).find(group=>!group.parent&&capTail(group.id)===capability)||null;
  return {capability,root,groups:chain.filter(group=>group!==root)};
}
function clearRailContext(){railContext=null;renderRail();}
// Selecting a story opens its capability and every ancestor group, marks the
// deepest listed group as the location and the story leaf as current, and
// scrolls the leaf into view. Other open disclosures are left as they are.
function revealNodeInRail(node,{scroll=true}={}){
  railContext=null;
  if(!node)return null;
  const path=nodeHierarchyPath(node);
  const rootId=railRootId(path.capability);
  saveRailDisclosure(rootId,true);
  for(const group of path.groups)saveRailDisclosure(`group:${group.id}`,true);
  const deepest=[...path.groups].reverse().find(group=>railListedGroups.has(group.id))||null;
  railContext={capability:path.capability,groupId:deepest?.id||null,storyId:node.id||null};
  renderRail();
  const leaf=[...rail.querySelectorAll('.railstory')].find(button=>button.dataset.storyId===node.id);
  const group=deepest?[...rail.querySelectorAll('.railgroup')].find(details=>details.dataset.railId===`group:${deepest.id}`)?.querySelector('summary'):null;
  const root=[...rail.querySelectorAll('.railcapability')].find(details=>details.dataset.railId===rootId)?.querySelector('summary');
  const target=leaf||group||root;
  if(scroll&&target&&typeof target.scrollIntoView==='function')
    target.scrollIntoView({block:'nearest',behavior:reducedMotion?'auto':'smooth'});
  return {capability:path.capability,groupId:deepest?.id||null,storyId:leaf?node.id:null};
}
function railModel(){
  railPriorityBeforeRender();
  railWaitingIds=unmetPrerequisiteIds();
  capabilityMeters.clear();railListedGroups.clear();
  const model={planningAreas:railPlanningAreaModels};
  if(hasAreaFacets){
    const values=currentArea()?.values||[];
    model.areas={active:areaMode,definitions:areaDefinitions.map(area=>({id:area.id,title:area.title})),meters:values.map(value=>{
      const matches=n=>nodeAreaValues(n).includes(value);
      const nodes=deliveryNodes.filter(matches);
      const label=value.charAt(0).toUpperCase()+value.slice(1);
      return{id:value,selected:areaFocus===value,meter:railMeterModel(value,label,nodes,{foundational:foundationalGroup(null,nodes)})};
    })};
    // A configured cluster level turns the levels above it into areas; the
    // cluster hierarchy still follows them rather than being replaced.
    if(!DATA.clusterLevel)return model;
  }
  model.hierarchy=renderCapabilityModel();
  if(railPrioHasRanks()||railCanPlan())model.controls={mode:railSortMode(),showSort:railPrioHasRanks(),showSelectAll:railCanPlan(),rankRule:RAIL_EPIC_RANK_RULE};
  return model;
}
const railActions={
  sort:value=>{railPrio.sort=value;railRerender();rail.querySelector('.railsort')?.focus?.();},
  selectAll:()=>addBulkSelection(railVisibleRowIds().map(id=>nodeById.get(id))),
  chooseAreaMode:id=>{if(areaMode===id)return;areaMode=id;areaFocus=null;applyViewState();},
  chooseArea:id=>{areaFocus=areaFocus===id?null:id;applyViewState();},
  chooseHierarchy:(capability,groupId)=>selectHierarchy(capability,groupId||null),
  openCapability:(capability,groupId)=>{
    if(typeof questionEditor!=='undefined'&&questionEditor)return false;
    const area=planningAreaFor(capability);
    if(area)openPlanningArea(area.id);
    else{enterClusterFocus(capability);if(groupId)openHierarchyDetails(groupId);else openCapabilityDependencyPeriphery(capability);}
    return true;
  },
  openGroup:(capability,groupId)=>{
    if(typeof questionEditor!=='undefined'&&questionEditor)return false;
    enterClusterFocus(capability);openHierarchyDetails(groupId);return true;
  },
  disclosure:(id,open)=>saveRailDisclosure(id,open),
  openStory:index=>{if(index!==undefined)openNode(index);},
  checkStory:(id,checked,shift)=>railCheckStory(id,checked,shift),
  openMenu:(id,x,y)=>openRailMenu(id,x,y),
  openPlanningArea:id=>openPlanningArea(id),
};
function renderRail(){
  window.VizzerReact?.renderRegion('rail',railModel(),railActions);
}
renderRail();
updateViewStatus();
switchView(currentView);

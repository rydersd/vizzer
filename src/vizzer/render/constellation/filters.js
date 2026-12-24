// ---- top bar ----
const itemNodes = DATA.nodes.filter(n=>!n.foundation);
const deliveryNodes = itemNodes.filter(n=>(n.role||'delivery')==='delivery');
const questionStoryN = deliveryNodes.filter(nodeHasOwnerQuestions).length;
const searchForm=document.getElementById('search');
const viewEmpty=document.getElementById('viewempty');
const capabilityMeters=new Map();
let currentQuestionCountLabel='';
let currentQuestionButtonLabel='';
let searchText='';
const drawTopRegion=(name,model,actions={})=>window.VizzerReact?.renderRegion?.(name,model,actions);
function filterChipsModel(){
  const orderedRoles=['delivery','coverage','evidence','decision','reference'].filter(role=>availableRoles.includes(role));
  return {
    lifecycle:Object.keys(GLAB).map(key=>({key,label:GLAB[key],on:Boolean(filt[key]),dot:key!=='shipped'&&key!=='buggap',title:`Click to toggle ${GLAB[key]}; hold to show only ${GLAB[key]}`})),
    releases:RELS.map(key=>({key,label:key.replace('R','v'),on:Boolean(rfilt[key]),title:`Click to toggle ${key.replace('R','v')}; hold to show only ${key.replace('R','v')}`})),
    roles:['all',...orderedRoles].map(key=>({key,label:ROLE_LABELS[key]||key,on:roleFocus===key})),
    sizes:['time','delivery'].map(key=>({key,label:'size: '+key,on:sizeMode===key})),
    lenses:[['delivery','Delivery'],['activity','Activity'],['structure','Structure'],['progress','Progress']].map(([key,label])=>({key,label,on:Boolean(lens[key])}))
  };
}
let chipHold={timer:null,kind:'',key:'',held:false,suppress:false};
function chipState(kind){return kind==='lifecycle'?filt:rfilt;}
function chipKeys(kind){return kind==='lifecycle'?Object.keys(GLAB):RELS;}
function clearChipHold(){if(chipHold.timer!==null){clearTimeout(chipHold.timer);chipHold.timer=null;}}
const filterActions={
  holdStart(kind,key,target,button){
    if(button!=null&&button!==0)return;
    clearChipHold();chipHold={timer:null,kind,key,held:false,suppress:false};
    chipHold.timer=setTimeout(()=>{chipHold.timer=null;chipHold.held=true;chipHold.suppress=true;
      const state=chipState(kind);for(const candidate of chipKeys(kind))state[candidate]=candidate===key;
      renderFilterChips();applyViewState(target);
    },700);
  },
  holdEnd(){clearChipHold();},
  holdCancel(){clearChipHold();chipHold.held=false;chipHold.suppress=false;},
  toggle(kind,key,target,event){
    clearChipHold();
    if(chipHold.kind===kind&&chipHold.key===key&&(chipHold.held||chipHold.suppress)){
      event.preventDefault();chipHold.held=false;chipHold.suppress=false;return;
    }
    const state=chipState(kind);state[key]=!state[key];renderFilterChips();applyViewState(target);
  },
  resetRelease(){for(const key of RELS)rfilt[key]=true;renderFilterChips();applyViewState(document.querySelector('#chips .clearx'));},
  role(key,target){roleFocus=key;renderFilterChips();applyViewState(target);},
  size(key){if(sizeMode===key)return;sizeMode=key;renderFilterChips();layout();retarget();},
  lens(key){lens[key]=!lens[key];renderFilterChips();refreshDossier();}
};
function renderFilterChips(){drawTopRegion('chips',filterChipsModel(),filterActions);syncChromeMetrics?.();}
const searchActions={
  search(value){searchText=value;updateSearch();},
  clearSearch(){searchText='';updateSearch();document.getElementById('searchinput')?.focus();}
};
const meterActions={toggleQuestions(){setQuestionFilter(!questionOnly);}};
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
  const action=questionOnly?'Remove owner-question filter':'Show only stories with explicit owner questions';
  const questionTitle=questions===0&&!questionOnly?'No explicit owner questions in the current filters':action;
  drawTopRegion('meter',{completion:Number(completion.toFixed(0)),completionPrecise:completion.toFixed(1),
    shipped:`${shipped}/${metricNodes.length} delivery shipped`,defects:`${bugGaps} bug gap${bugGaps===1?'':'s'} open`,
    questionLabel:currentQuestionButtonLabel,questionOnly,questionDisabled:questions===0&&!questionOnly,questionTitle,
    questionAriaLabel:questions===0&&!questionOnly?questionTitle:`${action}. ${currentQuestionCountLabel}.`},meterActions);
  syncQuestionCountAttention(questions>0);
  for(const [cap,meter] of capabilityMeters){
    const nodes=deliveryNodes.filter(n=>meter.matches(n)&&filt[n.g]&&rfilt[relKey(n)]
      &&(!questionOnly||nodeHasOwnerQuestions(n)));
    const capShipped=nodes.filter(n=>n.g==='shipped').length;
    const capBugs=nodes.filter(n=>n.st==='bug-gap').length;
    const unfinished=foundationRemaining(nodes);
    if(unfinished||meter.foundational)meter.count.innerHTML=foundationCountMarkup(unfinished,meter.foundational)+`${capShipped}/${nodes.length}`;
    else meter.count.textContent=`${capShipped}/${nodes.length}`;
    meter.shipped.style.width=(100*capShipped/Math.max(1,nodes.length)).toFixed(1)+'%';
    meter.bugs.style.width=(100*capBugs/Math.max(1,nodes.length)).toFixed(1)+'%';
    const label=`${meter.label}, ${capShipped} of ${nodes.length} delivery items shipped, ${capBugs} bug gap${capBugs===1?'':'s'} open`;
    meter.element.setAttribute('aria-label',unfinished?`${label}, ${unfinished} unfinished foundational ${unfinished===1?'story':'stories'}`:label);
  }
}
function updateViewStatus(){
  let visibleCount=0, matchingCount=0, visibleQuestionCount=0;
  DATA.nodes.forEach((node,i)=>{
    if(node.foundation||!visible(node))return;
    visibleCount++;
    visibleQuestionCount+=(node.oq||[]).length;
    if(searchMatches[i])matchingCount++;
  });
  const count=searchTerms.length
    ?`${matchingCount} search result${matchingCount===1?'':'s'} within ${visibleCount} visible item${visibleCount===1?'':'s'}`
    :questionOnly
      ?`${visibleQuestionCount} owner question${visibleQuestionCount===1?'':'s'} across ${visibleCount} visible stor${visibleCount===1?'y':'ies'}`
      :`${visibleCount} items`;
  const empty=visibleCount===0;
  const emptyText=empty
    ?(questionOnly?'No stories with owner questions match the current filters.':'No items match the current filters.')
    :'';
  drawTopRegion('search',{value:searchText,clearDisabled:searchTerms.length===0,count},searchActions);
  drawTopRegion('viewempty',{text:emptyText});
  viewEmpty?.classList.toggle('show',empty);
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
  applyViewState(document.getElementById('questionfilter'));
}
function updateSearch(){
  searchTerms=searchText.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  searchMatches=DATA.nodes.map(matchesSearch);
  updateViewStatus();
}
searchForm?.addEventListener('submit',event=>event.preventDefault());
addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!event.defaultPrevented&&searchTerms.length&&
      !document.getElementById('dossier').classList.contains('open')){
    event.preventDefault(); searchText=''; updateSearch(); document.getElementById('searchinput')?.focus();
  }
});
renderFilterChips();
updateSearch();
// ---- rail ----
const rail = document.getElementById('rail');
// Rail elements by hierarchy id, so selecting a story on the canvas can open
// and mark where it lives (capability > nested groups > story leaf).
const railCapabilityDetails=new Map(),railGroupDetails=new Map(),railGroupRows=new Map(),railStoryButtons=new Map();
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
const foundationChip=()=>'<span class="foundationchip" title="Foundational work" aria-label="Foundational">F</span>';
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
const foundationCountMarkup=(count,show=false)=>show||count?`<span class="foundationcount" title="${count} unfinished foundational ${count===1?'story':'stories'}">${count} F</span>`:'';
function groupProgressDetails(nodes=[]){
  const ids=new Set(nodes.map(node=>node.id));
  const prerequisites=new Set();
  for(const [from,to] of DATA.edges||[]){
    const dependency=DATA.nodes[from],dependent=DATA.nodes[to];
    if(dependent&&ids.has(dependent.id)&&dependency&&dependency.g!=='shipped')prerequisites.add(dependent.id);
  }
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
function meterMarkup(label,total,shipped,bugs,kind='',foundational=false,nodes=[]){
  const remaining=foundationRemaining(nodes);
  const detail=groupProgressDetails(nodes),signals=[];
  if(detail.declaredBlockers)signals.push(`${detail.declaredBlockers} declared blocker${detail.declaredBlockers===1?'':'s'}`);
  if(detail.blockedTasks)signals.push(`${detail.blockedTasks} blocked task${detail.blockedTasks===1?'':'s'}`);
  if(detail.unmetPrerequisites)signals.push(`${detail.unmetPrerequisites} unmet prerequisite${detail.unmetPrerequisites===1?'':'s'}`);
  if(detail.workStories)signals.push(`${detail.workStories} stories with agent work`);
  if(detail.checkpointTotal)signals.push(`${detail.checkpointDone}/${detail.checkpointTotal} checkpoints`);
  return `<span class="caphead"><span class="caplabel">${kind?`<small>${esc(structuralKindLabel(kind))}</small>`:''}<span>${esc(label)}${foundational?foundationChip():''}</span></span><span class="capcount">${foundationCountMarkup(remaining,foundational)}${shipped}/${total} delivery shipped</span>${signals.length?`<span class="capactivity">${signals.map(esc).join(' · ')}</span>`:''}</span>
    <span class="capbar"><i style="width:${100*shipped/Math.max(1,total)}%"></i><b style="width:${100*bugs/Math.max(1,total)}%"></b></span>`;
}
function registerMeter(key,element,label,matches,foundational=false){
  capabilityMeters.set(key,{element,label,matches,foundational,count:element.querySelector('.capcount'),shipped:element.querySelector('.capbar i'),bugs:element.querySelector('.capbar b')});
}
function meterButton(key,label,matches,total,shipped,bugs,onSelect,container=rail,kind=''){
  const d=document.createElement('button');d.type='button';d.className='cap';d.setAttribute('aria-pressed','false');
  const group=(DATA.groups||[]).find(group=>group.id===key);
  const nodes=deliveryNodes.filter(matches);
  d.innerHTML=meterMarkup(label,total,shipped,bugs,kind,foundationalGroup(group,nodes),nodes);
  registerMeter(key,d,label,matches,foundationalGroup(group,nodes));
  d.onclick=()=>onSelect(d);container.appendChild(d);
  return d;
}
function syncRailSelection(active){
  rail.querySelectorAll('.cap').forEach(button=>{
    const selected=button===active&&Boolean(capFocus||groupFocus);
    button.classList.toggle('on',selected);
    button.setAttribute('aria-pressed',String(selected));
  });
}
function selectHierarchy(button,capability,groupId=null){
  if(typeof questionEditor!=='undefined'&&questionEditor)return false;
  const alreadySelected=capFocus===capability&&groupFocus===groupId;
  capFocus=alreadySelected?null:capability;
  groupFocus=alreadySelected?null:groupId;
  syncRailSelection(button);
  applyViewState(button);
  const area=planningAreaFor(capability,groupId);
  if(area)openPlanningArea(area.id);
  else if(groupId&&typeof openHierarchyDetails==='function')openHierarchyDetails(groupId);
  else openCapabilityDependencyPeriphery(capability);
}
function syncFocusExitControl(){
  let button=document.getElementById('focusexit');
  if(!button){
    button=document.createElement('button');button.type='button';button.id='focusexit';button.className='flycap';
    button.addEventListener('click',()=>exitClusterFocus());document.body.appendChild(button);
  }
  button.textContent=clusterFocus?`Exit ${capabilityTitle(clusterFocus)} focus (Esc)`:'';
  button.classList.toggle('show',Boolean(clusterFocus));button.setAttribute('aria-hidden',String(!clusterFocus));
}
addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.defaultPrevented||document.getElementById('dossier').classList.contains('open'))return;
  if(exitClusterFocus()){event.preventDefault();syncFocusExitControl();}
});
// With a configured cluster level, a cluster is every group of that kind with
// the cluster's slug (ipad/painting and shared/painting are both `painting`).
const groupSlug=group=>group.id.split(':').pop().split('/').pop();
const clusterLevelHeading=level=>{const t=level.replace(/-/g,' ');const p=/y$/.test(t)?t.slice(0,-1)+'ies':t+'s';return p.charAt(0).toUpperCase()+p.slice(1);};
function renderCapabilityAccordions(){
  const heading=document.createElement('h2');heading.className='railhead';heading.textContent=DATA.clusterLevel?clusterLevelHeading(DATA.clusterLevel):(DATA.groups||[]).some(group=>!group.parent&&group.kind==='platform')?'Platforms':'Capabilities';rail.appendChild(heading);
  const groups=DATA.groups||[];
  const roots=new Map(groups.filter(group=>!group.parent).map(group=>[capTail(group.id),group]));
  const capOrder=(a,b)=>DATA.caps[b].total-DATA.caps[a].total||a.localeCompare(b);
  const orderedCaps=railCapabilityOrder([...caps].sort(capOrder),capOrder);
  orderedCaps.forEach((capability,index)=>{
    const clusterGroups=DATA.clusterLevel?groups.filter(group=>group.kind===DATA.clusterLevel&&groupSlug(group)===capability).sort((a,b)=>a.id.localeCompare(b.id)):[];
    const root=DATA.clusterLevel?(clusterGroups.length===1?clusterGroups[0]:null):roots.get(capability),summaryMatches=node=>node.c===capability;
    const clusterGroupIds=new Set(clusterGroups.map(group=>group.id));
    const summaryNodes=deliveryNodes.filter(summaryMatches);
    const summaryShipped=summaryNodes.filter(node=>node.g==='shipped').length;
    const summaryBugs=summaryNodes.filter(node=>node.st==='bug-gap').length;
    const details=document.createElement('details');details.className='railcapability';
    details.open=capFocus===capability||railDisclosureOpen(`root:${root?.id||capability}`,!capFocus&&index===0);
    details.setAttribute('data-rail-id',`root:${root?.id||capability}`);
    railCapabilityDetails.set(capability,details);
    const clusterTitle=DATA.clusterTitles?.[capability]||root?.title||capability.replace(/-/g,' ')||'Project';
    const summary=document.createElement('summary');summary.innerHTML=meterMarkup(clusterTitle,summaryNodes.length,summaryShipped,summaryBugs,'',foundationalGroup(root,summaryNodes),summaryNodes);
    summary.addEventListener('click',event=>{
      if(typeof questionEditor!=='undefined'&&questionEditor){event.preventDefault();return;}
      const area=planningAreaFor(capability);
      if(area)openPlanningArea(area.id);
      else{enterClusterFocus(capability);if(root)openHierarchyDetails(root.id);else openCapabilityDependencyPeriphery(capability);}
    });
    const feedbackText=feedbackBadgeText(DATA.feedback[capability]);
    if(feedbackText){const badge=document.createElement('span');badge.className='railfeedback';badge.textContent=feedbackText;summary.appendChild(badge);}
    details.appendChild(summary);
    registerMeter(`capability:${capability}`,summary,clusterTitle,summaryMatches,foundationalGroup(root,summaryNodes));
    details.addEventListener('toggle',()=>saveRailDisclosure(details.getAttribute('data-rail-id'),details.open));
    const children=document.createElement('div');children.className='railcapabilitybody';
    const appendStoryLeaf=(container,node)=>{
      const story=document.createElement('button');story.type='button';story.className='railstory';story.setAttribute('data-story-id',node.id);story.textContent=node.t;story.title=node.t;story.setAttribute('aria-label',`Open story: ${node.t}`);
      story.onclick=()=>{const nodeIndex=nodeById.get(node.id);if(nodeIndex!==undefined)openNode(nodeIndex);};
      railMountStory(container,story,node);railStoryButtons.set(node.id,story);
    };
    meterButton(`all:${capability}`,'All work',summaryMatches,summaryNodes.length,summaryShipped,summaryBugs,
      button=>selectHierarchy(button,capability),children,'capability');
    const kindOrder={platform:0,capability:1,epic:2,tool:3,subcapability:4,utility:5,assistance:6};
    const byKindThenTitle=(a,b)=>(kindOrder[a.kind]??9)-(kindOrder[b.kind]??9)||structuralTitle(a).localeCompare(structuralTitle(b));
    const childrenByParent=new Map();
    for(const group of groups){const siblings=childrenByParent.get(group.parent)||[];siblings.push(group);childrenByParent.set(group.parent,siblings);}
    // `label` names a cluster group by its parent when one cluster spans several
    // parents, so two `Painting` rows read as `Shared` and `iPad`.
    const renderGroup=(group,container,depth,label='')=>{
      const title=label||structuralTitle(group);
      const matches=node=>nodeBelongsToGroup(node,group.id),nodes=deliveryNodes.filter(matches);
      if(!nodes.length)return;
      const childGroups=(childrenByParent.get(group.id)||[]).slice().sort(railGroupCompare(byKindThenTitle));
      const direct=deliveryNodes.filter(node=>node.group===group.id);
      const hasChildren=childGroups.length>0||direct.length>0;
      if(!hasChildren){
        const shipped=nodes.filter(node=>node.g==='shipped').length,bugs=nodes.filter(node=>node.st==='bug-gap').length;
        const button=meterButton(group.id,title,matches,nodes.length,shipped,bugs,
          selected=>selectHierarchy(selected,capability,group.id),container,group.kind);
        button.classList.add('railgroup-leaf');railGroupRows.set(group.id,button);
        if(groupFocus===group.id){button.classList.add('on');button.setAttribute('aria-pressed','true');}
        return;
      }
      const detailsGroup=document.createElement('details');detailsGroup.className='railgroup';detailsGroup.setAttribute('data-rail-id',`group:${group.id}`);
      detailsGroup.open=groupFocus===group.id||railDisclosureOpen(detailsGroup.getAttribute('data-rail-id'),false);
      const summaryGroup=document.createElement('summary');summaryGroup.innerHTML=meterMarkup(title,nodes.length,nodes.filter(node=>node.g==='shipped').length,nodes.filter(node=>node.st==='bug-gap').length,group.kind,foundationalGroup(group,nodes),nodes);
      registerMeter(`group-summary:${group.id}`,summaryGroup,title,matches,foundationalGroup(group,nodes));
      summaryGroup.addEventListener('click',event=>{if(typeof questionEditor!=='undefined'&&questionEditor)event.preventDefault();else{enterClusterFocus(capability);openHierarchyDetails(group.id);}});
      detailsGroup.appendChild(summaryGroup);
      railGroupDetails.set(group.id,detailsGroup);railGroupRows.set(group.id,summaryGroup);
      const body=document.createElement('div');body.className='railgroupbody';body.setAttribute('data-depth',String(depth));
      detailsGroup.addEventListener('toggle',()=>saveRailDisclosure(detailsGroup.getAttribute('data-rail-id'),detailsGroup.open));
      const selected=meterButton(`all:${group.id}`,`All ${structuralKindLabel(group.kind)||'work'}`,matches,nodes.length,nodes.filter(node=>node.g==='shipped').length,nodes.filter(node=>node.st==='bug-gap').length,
        button=>selectHierarchy(button,capability,group.id),body,group.kind);
      detailsGroup.appendChild(body);
      if(groupFocus===group.id){selected.classList.add('on');selected.setAttribute('aria-pressed','true');}
      for(const child of childGroups)renderGroup(child,body,depth+1);
      for(const node of railSortStories(direct))appendStoryLeaf(body,node);
      container.appendChild(detailsGroup);
    };
    for(const node of railSortStories(deliveryNodes.filter(node=>node.group===root?.id||(node.c===capability&&!node.group))))appendStoryLeaf(children,node);
    if(clusterGroups.length>1){
      const byId=new Map(groups.map(group=>[group.id,group]));
      for(const group of clusterGroups)renderGroup(group,children,1,structuralTitle(byId.get(group.parent)||group));
    }else (childrenByParent.get(root?.id)||[]).slice().sort(railGroupCompare(byKindThenTitle)).forEach(group=>renderGroup(group,children,1));
    details.appendChild(children);rail.appendChild(details);
  });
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
function clearRailContext(){
  railGroupRows.forEach(row=>{row.classList.remove('context');row.removeAttribute('aria-current');});
  railStoryButtons.forEach(button=>{button.classList.remove('context');button.removeAttribute('aria-current');});
  railCapabilityDetails.forEach(details=>details.classList.remove('context'));
}
// Selecting a story opens its capability and every ancestor group, marks the
// deepest listed group as the location and the story leaf as current, and
// scrolls the leaf into view. Other open disclosures are left as they are.
function revealNodeInRail(node,{scroll=true}={}){
  clearRailContext();
  if(!node)return null;
  const path=nodeHierarchyPath(node);
  const details=railCapabilityDetails.get(path.capability);
  if(!details)return null;
  details.open=true;details.classList.add('context');
  for(const group of path.groups){const nested=railGroupDetails.get(group.id);if(nested)nested.open=true;}
  const deepest=[...path.groups].reverse().find(group=>railGroupRows.has(group.id))||null;
  const row=deepest?railGroupRows.get(deepest.id):null;
  if(row){row.classList.add('context');row.setAttribute('aria-current','location');}
  const leaf=railStoryButtons.get(node.id)||null;
  if(leaf){leaf.classList.add('context');leaf.setAttribute('aria-current','true');}
  const target=leaf||row||details.querySelector('summary');
  if(scroll&&target&&typeof target.scrollIntoView==='function')
    target.scrollIntoView({block:'nearest',behavior:reducedMotion?'auto':'smooth'});
  return {capability:path.capability,groupId:deepest?deepest.id:null,storyId:leaf?node.id:null};
}
function renderRail(){
  if(SERVED)setTimeout(()=>renderPlanningAreaLinks(),0);
  railPriorityBeforeRender();
  rail.replaceChildren();capabilityMeters.clear();
  railCapabilityDetails.clear();railGroupDetails.clear();railGroupRows.clear();railStoryButtons.clear();
  if(hasAreaFacets){
    const heading=document.createElement('h2');heading.className='railhead';heading.textContent='Areas';rail.appendChild(heading);
    const modes=document.createElement('div');modes.className='seg railseg';modes.setAttribute('role','group');modes.setAttribute('aria-label','Area type');
    for(const area of areaDefinitions){
      const b=document.createElement('button');b.textContent=area.title;b.className=areaMode===area.id?'on':'';
      b.setAttribute('aria-pressed',String(areaMode===area.id));
      b.onclick=()=>{if(areaMode===area.id)return;areaMode=area.id;areaFocus=null;renderRail();applyViewState(b);};
      modes.appendChild(b);
    }
    rail.appendChild(modes);
    const values=currentArea()?.values||[];
    for(const value of values){
      const matches=n=>nodeAreaValues(n).includes(value);
      const nodes=deliveryNodes.filter(matches), shipped=nodes.filter(n=>n.g==='shipped').length, bugs=nodes.filter(n=>n.st==='bug-gap').length;
      const label=value.charAt(0).toUpperCase()+value.slice(1);
      meterButton(value,label,matches,nodes.length,shipped,bugs,d=>{
        areaFocus=areaFocus===value?null:value;
        rail.querySelectorAll('.cap').forEach(x=>{x.classList.toggle('on',x===d&&Boolean(areaFocus));x.setAttribute('aria-pressed',String(x===d&&Boolean(areaFocus)));});
        applyViewState(d);
      });
    }
    // A configured cluster level turns the levels above it into areas; the
    // cluster hierarchy still follows them rather than being replaced.
    if(!DATA.clusterLevel)return;
  }
  renderCapabilityAccordions();
  railPriorityAfterRender();
  if(sel>=0)revealNodeInRail(DATA.nodes[sel],{scroll:false});
}
renderRail();
updateViewStatus();
switchView(currentView);

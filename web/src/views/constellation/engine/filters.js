import {
  RAIL_EPIC_RANK_RULE, openRailMenu, railAfterViewState, railCanPlan, railCapabilityInfo,
  railCapabilityOrder, railCheckStory, railGroupCompare, railGroupInfoFor, railPrio, railPrioHasRanks,
  railPriorityBeforeRender, railRankInfo, railRerender, railSortMode, railSortStories, railStoryPasses,
  railVisibleRowIds, railWhyRank,
} from "./rail_priority.js";
import {
  broughtForward, chosenCounters, countersActive, setWaitingStories, toggleCounter, passesMapFilters, GLAB, RELS, releaseLabel, ROLE_LABELS, areaDefinitions, areaFocus, areaMode, availableRoles, capFocus, caps,
  clusterFocus, currentArea, currentView, enterClusterFocus, exitClusterFocus, filt, groupFocus,
  hasAreaFacets, hierarchyGroups, layout, lens, matchesSearch, nodeAreaValues, nodeBelongsToGroup, nodeById,
  nodeHasOwnerQuestions, openCapabilityDependencyPeriphery, passesAreaFilters, passesHierarchyFocus,
  questionOnly, reducedMotion, relKey, retarget, rfilt, roleFocus, searchMatches, searchTerms, setAreaFocus,
  setAreaMode, setCapFocus, setGroupFocus, setQuestionOnly, setRoleFocus, setSearchMatches, setSearchTerms,
  setSizeMode, setSplitOnly, sizeMode, initialSizeMode, splitOnly, storageScope, visible, syncQuestionFocus,
} from "./state.js";
import { syncChromeMetrics } from "./chrome_layout.js";
import { syncQuestionCountAttention } from "./attention.js";
import { renderCurrentView, switchView } from "./views.js";
import { questionEditor } from "./questions.js";
import { addBulkSelection, bulkSelection } from "./planning.js";
import {
  nodeTestReviews, storyNeedsTestReview, openHierarchyDetails, openNode, openPlanningArea, planningAreaFor, refreshDossier,
} from "./dossier.js";
import { capabilityTitle, clearPointerState } from "./canvas.js";

// ---- top bar ----
const itemNodes = DATA.nodes.filter(n=>!n.foundation);
const deliveryNodes = itemNodes.filter(n=>(n.role||'delivery')==='delivery');
const splitCount = deliveryNodes.filter(n=>n.size?.state==='known'&&n.size.size===5).length;
const initialRole=roleFocus;
let reviewStoryIds=new Set();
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
    releases:RELS.map(key=>({key,label:releaseLabel(key),on:Boolean(rfilt[key]),title:`Click to toggle ${releaseLabel(key)}; hold to show only ${releaseLabel(key)}`})),
    roles:['all',...orderedRoles].map(key=>({key,label:ROLE_LABELS[key]||key,on:roleFocus===key})),
    sizes:[['time',DATA.hasSizes?'size: recent activity':'size: time'],['delivery',DATA.hasSizes?'size: story size':'size: delivery']].map(([key,label])=>({key,label,on:sizeMode===key})),
    splitCount, splitOnly, hasSizes:Boolean(DATA.hasSizes),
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
  resetAll(){
    const pressed=document.activeElement;
    for(const key of Object.keys(filt))filt[key]=true;
    for(const key of RELS)rfilt[key]=true;
    for(const key of Object.keys(lens))lens[key]=true;
    setRoleFocus(initialRole);setSplitOnly(false);if(sizeMode!==initialSizeMode){setSizeMode(initialSizeMode);layout();}renderFilterChips();applyViewState();keepHeaderFocus(pressed);
  },
  resetRelease(){for(const key of RELS)rfilt[key]=true;renderFilterChips();applyViewState(document.querySelector('#chips .clearx'));},
  role(key,target){setRoleFocus(key);renderFilterChips();applyViewState(target);},
  size(key){if(sizeMode===key)return;setSizeMode(key);renderFilterChips();layout();retarget();},
  split(){setSplitOnly(!splitOnly);renderFilterChips();applyViewState();},
  lens(key){lens[key]=!lens[key];renderFilterChips();refreshDossier();}
};
// A button that goes quiet drops the focus; the menu that can bring it back takes it.
function keepHeaderFocus(pressed){
  if(pressed?.disabled&&pressed.closest?.('#top'))document.getElementById('filtermenu')?.querySelector?.('summary')?.focus();
}
function changedFilters(){
  return [...Object.values(filt),...Object.values(rfilt),...Object.values(lens)].filter(value=>!value).length
    +Number(roleFocus!==initialRole)+Number(sizeMode!==initialSizeMode)+Number(splitOnly);
}
function renderFilterChips(){
  const changed=changedFilters(),count=document.getElementById('filterchanges');
  drawTopRegion('chips',{...filterChipsModel(),changed},filterActions);
  if(count)count.textContent=changed||'';
  count?.parentElement?.setAttribute('aria-label',changed?`Filters, ${changed} changed`:'Filters');
  syncChromeMetrics?.();
}
const searchActions={
  search(value){searchText=value;updateSearch();},
  clearSearch(){searchText='';updateSearch();document.getElementById('searchinput')?.focus();}
};
function updateVisibleCounts(){
  const tests=new Set(), reviews=new Set();
  DATA.nodes.forEach((n,i)=>{
    if(n.foundation)return;
    const latest=nodeTestReviews(i).at(-1);
    if(latest&&!['finished','invalidated','cancelled'].includes(String(latest.state).toLowerCase()))tests.add(n.id);
    if(storyNeedsTestReview(n)||reviewStoryIds.has(n.id))reviews.add(n.id);
  });
  setWaitingStories(tests,reviews);
  // The counters follow every filter, the role too, so each one counts what it brings forward.
  const metricNodes=itemNodes.filter(n=>passesMapFilters(n)&&passesHierarchyFocus(n));
  // Delivery health is about delivery items whatever role is on the map: catalog
  // rows, evidence, decisions and references are useful context, not stories.
  const progressNodes=deliveryNodes.filter(n=>filt[n.g]&&rfilt[relKey(n)]&&passesAreaFilters(n)
    &&passesHierarchyFocus(n)&&(!countersActive()||broughtForward(n)));
  const shipped=progressNodes.filter(n=>n.g==='shipped').length;
  const bugGaps=progressNodes.filter(n=>n.st==='bug-gap').length;
  const questionStories=metricNodes.filter(nodeHasOwnerQuestions).length;
  const questions=metricNodes.reduce((total,n)=>total+(n.oq||[]).length,0);
  const completion=100*shipped/Math.max(1,progressNodes.length);
  currentQuestionCountLabel=`${questions} open owner question${questions===1?'':'s'} across ${questionStories} stor${questionStories===1?'y':'ies'}`;
  currentQuestionButtonLabel=`${questions} answer${questions===1?'':'s'} required · ${questionStories} blocked stor${questionStories===1?'y':'ies'}`;
  const action=questionOnly?chosenCounters.size>1?'Stop bringing owner questions forward':'Bring the rest of the map forward again':'Bring owner questions forward and fade everything else';
  drawTopRegion('meter',{completion:Number(completion.toFixed(0)),completionPrecise:completion.toFixed(1),shipped:`${shipped}/${progressNodes.length} delivery shipped`,defects:bugGaps?`${bugGaps} bug gap${bugGaps===1?'':'s'} open`:'',questionLabel:currentQuestionButtonLabel,questionOnly,questionDisabled:questions===0&&!questionOnly});
  const items=[['questions','Questions',questions,questionOnly],['tests','Tests',metricNodes.filter(n=>tests.has(n.id)).length,chosenCounters.has('tests')],['review','In review',metricNodes.filter(n=>reviews.has(n.id)).length,chosenCounters.has('review')]].map(([key,label,count,on])=>({key,label,count,on,disabled:count===0&&!on,title:key==='questions'?action:`${label}: ${count}`,ariaLabel:key==='questions'?`Questions. ${currentQuestionCountLabel}. ${action}`:`${label}: ${count} stories`}));
  drawTopRegion('counters',{items},{toggle(key){
    const pressed=document.activeElement;foldedInCounter.clear();
    if(key==='questions')setQuestionFilter(!questionOnly);else{toggleCounter(key);syncQuestionFocus();applyViewState();}
    keepHeaderFocus(pressed);
  }});
  syncQuestionCountAttention(questions>0);
}
addEventListener('vizzer-review-stories',event=>{
  const pressed=document.activeElement;reviewStoryIds=new Set(event.detail||[]);updateViewStatus();keepHeaderFocus(pressed);
});
function updateViewStatus(){
  updateVisibleCounts();
  let visibleCount=0, matchingCount=0, visibleQuestionCount=0;
  DATA.nodes.forEach((node,i)=>{
    if(node.foundation||!visible(node))return;
    visibleCount++;
    visibleQuestionCount+=(node.oq||[]).length;
    if(searchMatches[i])matchingCount++;
  });
  const count=searchTerms.length
    ?`${matchingCount} search result${matchingCount===1?'':'s'} within ${visibleCount} visible item${visibleCount===1?'':'s'}`
    :questionOnly&&chosenCounters.size<=1
      ?`${visibleQuestionCount} owner question${visibleQuestionCount===1?'':'s'} across ${visibleCount} visible stor${visibleCount===1?'y':'ies'}`
      :`${visibleCount} items`;
  const empty=visibleCount===0;
  const emptyText=empty
    ?(questionOnly&&chosenCounters.size<=1?'No stories with owner questions match the current filters.':'No items match the current filters.')
    :'';
  drawTopRegion('search',{value:searchText,clearDisabled:searchTerms.length===0,count},searchActions);
  drawTopRegion('viewempty',{text:emptyText});
  viewEmpty?.classList.toggle('show',empty);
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
  setQuestionOnly(Boolean(active));
  syncQuestionFocus();
  applyViewState(document.getElementById('questionfilter'));
}
function updateSearch(){
  setSearchTerms(searchText.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean));
  setSearchMatches(DATA.nodes.map(matchesSearch));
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
const structuralKindLabel=kind=>({capability:'capability',subcapability:'sub-capability',tool:'tool',utility:'utility',assistance:'assistance'}[kind]||kind||'');
const structuralTitle=group=>group.title.replace(/^(?:Subcapability|Tool|Utility|Assistance)\s*·\s*/i,'');
const railDisclosureKey=`vizzer.rail.expanded.${encodeURIComponent(storageScope)}`;
let savedRailDisclosure={};
if(DATA.projectIdConfigured){try{savedRailDisclosure=JSON.parse(sessionStorage.getItem(railDisclosureKey)||'{}');if(!savedRailDisclosure||typeof savedRailDisclosure!=='object'||Array.isArray(savedRailDisclosure))savedRailDisclosure={};}catch(_){savedRailDisclosure={};}}
function railDisclosureOpen(id,fallback=false){if(countersActive())return !foldedInCounter.has(id);return Object.prototype.hasOwnProperty.call(savedRailDisclosure,id)?Boolean(savedRailDisclosure[id]):fallback;}
// A counter's list starts fully open. What is folded there is forgotten with the
// counter, so the owner's own list comes back as it was.
const foldedInCounter=new Set();
function saveRailDisclosure(id,open,{reveal=false}={}){
  if(countersActive()){if(open)foldedInCounter.delete(id);else foldedInCounter.add(id);if(!reveal)return;}
  savedRailDisclosure[id]=Boolean(open);if(DATA.projectIdConfigured){try{sessionStorage.setItem(railDisclosureKey,JSON.stringify(savedRailDisclosure));}catch(_){}}}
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
function nodeFoundationTier(node){
  if(node.foundational===true||(node.tags||[]).some(tag=>/^(foundation|foundational)$/i.test(tag)))return 'tagged';
  let groupId=node.group||'',seen=new Set();
  while(groupId&&!seen.has(groupId)){
    seen.add(groupId);const group=hierarchyGroups.get(groupId);if(!group)break;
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
  setCapFocus(alreadySelected?null:capability);
  setGroupFocus(alreadySelected?null:groupId);
  applyViewState();
  const area=planningAreaFor(capability,groupId);
  if(area)openPlanningArea(area.id);
  else if(groupId&&typeof openHierarchyDetails==='function')openHierarchyDetails(groupId);
  else openCapabilityDependencyPeriphery(capability);
}
function railMeterStats(nodes){
  const shown=nodes.filter(node=>filt[node.g]&&rfilt[relKey(node)]&&(!countersActive()||broughtForward(node)));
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
// Which stories sit under a group never changes while the page is open.
const railNodesByGroup=new Map();
function railGroupNodes(id){
  if(!railNodesByGroup.has(id))railNodesByGroup.set(id,deliveryNodes.filter(node=>nodeBelongsToGroup(node,id)));
  return railNodesByGroup.get(id);
}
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
  // With a counter on, the list holds that counter's stories and the groups they sit in.
  // Every role counts there: a decision can wait for an answer as well.
  const listed=countersActive()?itemNodes.filter(visible):null,pool=listed||deliveryNodes;
  const heading=DATA.clusterLevel?clusterLevelHeading(DATA.clusterLevel):(DATA.groups||[]).some(group=>!group.parent&&group.kind==='platform')?'Platforms':'Capabilities';
  const groups=DATA.groups||[];
  const capOrder=(a,b)=>DATA.caps[b].total-DATA.caps[a].total||a.localeCompare(b);
  const orderedCaps=railCapabilityOrder([...caps].sort(capOrder),capOrder);
  const capabilities=orderedCaps.map((capability,index)=>{
    const clusterGroups=railClusterGroups(capability),root=railRootGroup(capability);
    const summaryNodes=deliveryNodes.filter(node=>node.c===capability),rootRailId=railRootId(capability);
    if(listed&&!listed.some(node=>node.c===capability))return null;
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
      const nodes=railGroupNodes(group.id);
      if(!(listed?listed.some(node=>nodeBelongsToGroup(node,group.id)):nodes.length))return null;
      railListedGroups.add(group.id);
      const childGroups=(childrenByParent.get(group.id)||[]).slice().sort(railGroupCompare(byKindThenTitle));
      const direct=pool.filter(node=>node.group===group.id);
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
    const children=railSortStories(pool.filter(node=>node.group===root?.id||(node.c===capability&&!node.group))).map(railStoryModel);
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
  }).filter(Boolean);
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
  saveRailDisclosure(rootId,true,{reveal:true});
  for(const group of path.groups)saveRailDisclosure(`group:${group.id}`,true,{reveal:true});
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
  chooseAreaMode:id=>{if(areaMode===id)return;setAreaMode(id);setAreaFocus(null);applyViewState();},
  chooseArea:id=>{setAreaFocus(areaFocus===id?null:id);applyViewState();},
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
  // Drawn again with a counter on: else the page would not know a fold it has to undo later.
  disclosure:(id,open)=>{const changed=countersActive()&&foldedInCounter.has(id)===open;saveRailDisclosure(id,open);if(changed)renderRail();},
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

// Other files change these through a setter: an imported variable is read-only.
function setRailPlanningAreaModels(value){return railPlanningAreaModels=value;}

export {
  applyViewState, clearRailContext, deliveryNodes, foundationRemaining, foundationalGroup,
  groupProgressDetails, nodeHierarchyPath, rail, railGroupNodes, renderFilterChips, renderRail,
  revealNodeInRail, setQuestionFilter, setRailPlanningAreaModels, structuralKindLabel, structuralTitle,
  syncFocusExitControl, updateViewStatus,
};

import "./attention.js"; // runs first
import {
  GLAB, RELS, releaseLabel, ROLE_LABELS, ROUTE_VIEWS, currentView, filt, nodeById, requestedView, requestedViewParams,
  searchMatches, searchTerms, setCurrentView, visible,
} from "./state.js";
import { openStoryReader } from "./story_reader.js";
import { applyViewState, foundationalGroup, renderFilterChips, setQuestionFilter } from "./filters.js";
import { openNode } from "./dossier.js";

// ---- routed interactive views ----
// Every panel below reads the exact DATA object; React receives that object directly.
const viewPanel=document.getElementById('viewpanel');
const viewMenu=document.getElementById('viewmenu');
const exportMenu=document.getElementById('exportmenu');
const viewBackdrop=document.getElementById('bgcv');
const viewCanvas=document.getElementById('cv');
const viewEntries=()=>DATA.nodes.map((node,index)=>({node,index})).filter(({node,index})=>
  !node.foundation&&visible(node)&&searchMatches[index]);
function reactSnapshot(){
  return {entries:viewEntries(),data:DATA,rels:RELS,relLabels:Object.fromEntries(RELS.map(release=>[release,releaseLabel(release)])),glab:GLAB,roleLabels:ROLE_LABELS,
    searchActive:searchTerms.length>0,served:SERVED,
    isFoundational:(group,nodes)=>foundationalGroup(group,nodes)};
}
function reactActions(){
  return {openNode:index=>openNode(index),filterLifecycle:(selected,pressed)=>{
    for(const group of Object.keys(filt))filt[group]=group===selected;
    renderFilterChips();
    applyViewState(pressed);
  },filterQuestions:()=>setQuestionFilter(true),openGroup:(id,opener)=>openStoryReader(id,opener)};
}
function renderCurrentView(){
  if(currentView==='constellation'){
    globalThis.VizzerReact?.clear(viewPanel);
    viewPanel.hidden=true;return;
  }
  viewPanel.hidden=false;
  // Node-only render probes intentionally omit the bundle. Leave a harmless,
  // empty panel rather than executing an obsolete second renderer.
  if(globalThis.VizzerReact)globalThis.VizzerReact.renderView(currentView,viewPanel,reactSnapshot(),reactActions());
  else viewPanel.textContent='';
}
function switchView(view,focus=false){
  setCurrentView(ROUTE_VIEWS.has(view)?view:'constellation');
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

export { openRequestedStory, renderCurrentView, switchView, viewBackdrop };

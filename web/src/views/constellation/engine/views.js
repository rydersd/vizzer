import "./attention.js"; // runs first
import {
  GLAB, RELS, releaseLabel, ROLE_LABELS, ROUTE_VIEWS, currentView, filt, nodeById, requestedView, requestedViewParams,
  searchMatches, searchTerms, sel, setCurrentView, storageScope, visible,
} from "./state.js";
import { openStoryReader } from "./story_reader.js";
import { applyViewState, foundationalGroup, renderFilterChips, setQuestionFilter } from "./filters.js";
import { dismissDossier, openNode } from "./dossier.js";
import { capabilityTitle } from "./canvas.js";
import { rememberView } from "./last_view.js";
import { DRAWINGS } from "../drawings.ts";

// ---- routed interactive views ----
// Every panel below reads the exact DATA object; React receives that object directly.
const viewPanel=document.getElementById('viewpanel');
const viewMenu=document.getElementById('viewmenu');
const topMenus=['filtermenu','lookmenu','viewmenu','exportmenu'].map(id=>document.getElementById(id)).filter(Boolean);
for(const menu of topMenus)menu.addEventListener('toggle',()=>{if(menu.open)for(const other of topMenus)if(other!==menu)other.open=false;});
// On the press, not the click: a filter held and let go outside must not fold its menu.
addEventListener('pointerdown',event=>{for(const menu of topMenus)if(menu.open&&!menu.contains(event.target))menu.open=false;});
addEventListener('keydown',event=>{if(event.key!=='Escape')return;const menu=topMenus.find(item=>item.open);if(menu){event.preventDefault();event.stopImmediatePropagation();menu.open=false;menu.querySelector('summary')?.focus();}},true);
const viewBackdrop=document.getElementById('bgcv');
const viewCanvas=document.getElementById('cv');
const viewEntries=()=>DATA.nodes.map((node,index)=>({node,index})).filter(({node,index})=>
  !node.foundation&&visible(node)&&searchMatches[index]);
function reactSnapshot(){
  return {entries:viewEntries(),data:DATA,rels:RELS,relLabels:Object.fromEntries(RELS.map(release=>[release,releaseLabel(release)])),glab:GLAB,roleLabels:ROLE_LABELS,
    searchActive:searchTerms.length>0,allFiltered:!DATA.nodes.some(node=>!node.foundation&&visible(node)),served:SERVED,selected:sel,storageScope,
    groveName:cluster=>cluster?capabilityTitle(cluster):DATA.projectName,
    isFoundational:(group,nodes)=>foundationalGroup(group,nodes)};
}
function reactActions(){
  return {openNode:(index,opener=null)=>openNode(index,{opener}),closeNode:()=>dismissDossier({focusCanvas:false}),filterLifecycle:(selected,pressed)=>{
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
  rememberView(storageScope,currentView,location.hash||'');
  const menu={drawings:DRAWINGS,current:currentView};
  globalThis.VizzerReact?.renderRegion?.('drawings',menu,{});
  globalThis.VizzerReact?.renderRegion?.('viewsbutton',menu,{});
  viewMenu.querySelectorAll('[data-view]').forEach(link=>{
    const active=link.dataset.view===currentView;
    if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  });
  for(const menu of topMenus)menu.open=false;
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

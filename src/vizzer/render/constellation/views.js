// ---- routed interactive views ----
// React owns the migrated panels. Journeys and reviews remain deliberately
// imperative until their own migration; these helpers are their sole template API.
// Every panel below reads the exact DATA object; React receives that object directly.
const viewPanel=document.getElementById('viewpanel');
const viewMenu=document.getElementById('viewmenu');
const exportMenu=document.getElementById('exportmenu');
const viewBackdrop=document.getElementById('bgcv');
const viewCanvas=document.getElementById('cv');
const viewEntries=()=>DATA.nodes.map((node,index)=>({node,index})).filter(({node,index})=>
  !node.foundation&&visible(node)&&searchMatches[index]);
const emptyPanel=message=>`<div class="viewemptycopy">${esc(message)}</div>`;
const panelHead=(title,copy)=>`<header class="viewhead"><div><h1>${esc(title)}</h1><p>${esc(copy)}</p></div></header>`;
const REACT_VIEWS=new Set(['dashboard','velocity','roadmap','structure','features','completion','workstreams','ledgers']);
function reactSnapshot(){
  return {entries:viewEntries(),data:DATA,rels:RELS,glab:GLAB,roleLabels:ROLE_LABELS,
    searchActive:searchTerms.length>0,served:SERVED,
    isFoundational:(group,nodes)=>foundationalGroup(group,nodes)};
}
function reactActions(){
  return {openNode:index=>openNode(index),filterLifecycle:(selected,pressed)=>{
    for(const group of Object.keys(filt)){
      filt[group]=group===selected;lifecycleButtons[group]?.classList.toggle('on',filt[group]);
    }
    applyViewState(pressed);
  },filterQuestions:()=>setQuestionFilter(true),openGroup:async id=>{
    try{return (await fetch('/api/open/'+encodeURIComponent(id),{method:'POST'})).ok;}catch(_){return false;}
  }};
}
function bindLegacyView(){
  viewPanel.querySelectorAll('[data-view-node]').forEach(button=>button.addEventListener('click',()=>openNode(Number(button.dataset.viewNode))));
}
function renderCurrentView(){
  if(currentView==='constellation'){
    globalThis.VizzerReact?.clear(viewPanel);
    viewPanel.hidden=true;return;
  }
  viewPanel.hidden=false;
  if(REACT_VIEWS.has(currentView)){
    // Node-only render probes intentionally omit the bundle. Leave a harmless,
    // empty panel rather than executing an obsolete second renderer.
    if(globalThis.VizzerReact)globalThis.VizzerReact.renderView(currentView,viewPanel,reactSnapshot(),reactActions());
    else viewPanel.textContent='';
    return;
  }
  globalThis.VizzerReact?.clear(viewPanel);
  viewPanel.innerHTML=currentView==='journeys'?renderJourneys(viewEntries()):renderReviews();
  if(currentView==='journeys')bindLegacyView();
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

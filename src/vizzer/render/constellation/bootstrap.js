let restartCsrfToken='';
const restartServiceButton=document.getElementById('restart-service');
function drawRestartStatus(text=''){window.VizzerReact?.renderRegion?.('restart-service-status',{text},{});}
window.VizzerReact?.renderRegion?.('restart-service',{text:'Restart Vizzer'},{});
drawRestartStatus();
function offerServerRestart(body){
  if(body?.csrfToken&&body?.renderId&&body.renderId!==RENDER_ID){
    restartCsrfToken=body.csrfToken;
    if(restartServiceButton)restartServiceButton.hidden=false;
    drawRestartStatus('This page and server use different Vizzer builds.');
  }
}
restartServiceButton?.addEventListener('click',async()=>{
  if(!restartCsrfToken)return;
  restartServiceButton.disabled=true;
  drawRestartStatus('Checking the project service…');
  try{
    const response=await fetch('/api/server/restart',{method:'POST',headers:{'X-Vizzer-CSRF':restartCsrfToken}});
    const body=await response.json();
    if(!response.ok)throw new Error(body.error||'Could not restart Vizzer.');
    drawRestartStatus(`Restarting ${body.service||'this project service'}…`);
    setTimeout(()=>location.reload(),1500);
  }catch(error){
    drawRestartStatus(error.message||String(error));
    restartServiceButton.disabled=false;
  }
});
if(SERVED){
  fetch('/api/plan').then(async response=>{
    const body=await response.json();offerServerRestart(body);
    if(!response.ok){
      if(response.status===404){planError='Planning controls are disabled for this project.';refreshDossier();return;}
      throw new Error(body.error||'planning unavailable');
    }
    planContext=body;
    if(planContext.renderId!==RENDER_ID)throw new Error(`Vizzer server is out of date (${planContext.renderId||'unknown'} vs ${RENDER_ID}). Restart vizzer serve.`);
    planDraft=JSON.parse(JSON.stringify(planContext.overlay.state));
    refreshDossier();
  }).catch(error=>{ planError=error.message||String(error); refreshDossier(); });
  fetch('/api/questions').then(async response=>{
    const body=await response.json();
    offerServerRestart(body);
    if(!response.ok)throw new Error(body.error||'question answers unavailable');
    if(body.renderId!==RENDER_ID)throw new Error(`Vizzer server is out of date (${body.renderId||'unknown'} vs ${RENDER_ID}). Restart vizzer serve before answering.`);
    adoptQuestionAuthority(body);
  }).catch(error=>{questionError=error.message||String(error);refreshDossier();});
  fetch('/api/discussions').then(async response=>{
    const body=await response.json();
    offerServerRestart(body);
    if(!response.ok)throw new Error(body.error||'discussion queue unavailable');
    if(body.renderId!==RENDER_ID)throw new Error(`Vizzer server is out of date (${body.renderId||'unknown'} vs ${RENDER_ID}). Restart vizzer serve before queuing discussion.`);
    discussionContext=body;discussionError='';refreshDossier();
  }).catch(error=>{discussionError=error.message||String(error);refreshDossier();});
  fetch('/api/workstreams').then(async response=>{
    if(response.status===404)return null;
    const body=await response.json();
    offerServerRestart(body);
    if(!response.ok)throw new Error(body.error||'workstreams unavailable');
    if(body.renderId!==RENDER_ID)throw new Error(`Vizzer server is out of date (${body.renderId||'unknown'} vs ${RENDER_ID}). Restart vizzer serve.`);
    DATA.workstreams=body.workstreams||{};
    if(currentView==='workstreams')renderCurrentView();
    return body;
  }).catch(error=>{console.warn('Vizzer workstreams:',error.message||String(error));});
  globalThis.loadReviewContext?.();
  // Runner fleet indicators (opt-in [runners]); the server caches ~60s.
  refreshRunnerStatus();
  setInterval(refreshRunnerStatus,90000);
}
startClusterLoad();
syncChromeMetrics();
addEventListener('resize',syncChromeMetrics);
if(typeof ResizeObserver==='function'){
  const chromeObserver=new ResizeObserver(syncChromeMetrics);
  chromeObserver.observe(document.getElementById('top'));
  chromeObserver.observe(document.getElementById('search'));
  const notice=document.getElementById('questionattention');
  if(notice)chromeObserver.observe(notice);
}
// Fit once before deep-link navigation; never override a later owner zoom.
zoom=restZoom();
renderQuestionAttention();
openRequestedStory();
frame();
window.__vizzerBoot.ready();
startCyberGlitches();

// A deliberately small black-box seam for the performance contract.  Keep
// benchmark setup out of the page's mutable globals so the renderer/controller
// split can replace the implementation without rewriting its measurements.
globalThis.VizzerTestDriver={
  data:()=>DATA,
  point:index=>P[index]?{x:P[index].x,y:P[index].y}:null,
  open:index=>openNode(index),
  switchView:view=>switchView(view),
  setWork:work=>{DATA.work=work;},
  renderWorkQueue:()=>renderWorkQueue(),
  setClusterLoad:payload=>{clusterLoadPayload=payload;},
  renderClusterLoad:()=>renderClusterLoad(),
  refreshClusterLoad:()=>refreshClusterLoad(),
};

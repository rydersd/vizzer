import { startChecks } from "./checks.js"; // runs first
import { startHubLink } from "./hub_link.js";
import { C, RENDER_ID, currentView, hover, sel } from "./state.js";
import { syncChromeMetrics } from "./chrome_layout.js";
import { openStoryReader } from "./story_reader.js";
import { openRequestedStory, renderCurrentView, switchView } from "./views.js";
import {
  adoptQuestionAuthority, renderQuestionAttention, setDiscussionContext, setDiscussionError,
  setQuestionError,
} from "./questions.js";
import { planContext, setPlanContext, setPlanDraft, setPlanError } from "./planning.js";
import {
  applyDossierWidth, openHierarchyDetails, openNode, openPlanningArea, refreshDossier,
} from "./dossier.js";
import { renderWorkQueue } from "./work_queue.js";
import { refreshRunnerStatus } from "./runners.js";
import {
  refreshClusterLoad, renderClusterLoad, setClusterLoadPayload, startClusterLoad,
} from "./cluster_load.js";
import { P, cv, frame, hullLabelFont, panX, panY, project, restZoom, rx, ry, setZoom, zoom } from "./canvas.js";
import { startCyberGlitches } from "./fui.js";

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
      if(response.status===404){setPlanError('Planning controls are disabled for this project.');refreshDossier();return;}
      throw new Error(body.error||'planning unavailable');
    }
    setPlanContext(body);
    if(planContext.renderId!==RENDER_ID)throw new Error(`Vizzer server is out of date (${planContext.renderId||'unknown'} vs ${RENDER_ID}). Restart vizzer serve.`);
    setPlanDraft(JSON.parse(JSON.stringify(planContext.overlay.state)));
    refreshDossier();
  }).catch(error=>{ setPlanError(error.message||String(error)); refreshDossier(); });
  fetch('/api/questions').then(async response=>{
    const body=await response.json();
    offerServerRestart(body);
    if(!response.ok)throw new Error(body.error||'question answers unavailable');
    if(body.renderId!==RENDER_ID)throw new Error(`Vizzer server is out of date (${body.renderId||'unknown'} vs ${RENDER_ID}). Restart vizzer serve before answering.`);
    adoptQuestionAuthority(body);
  }).catch(error=>{setQuestionError(error.message||String(error));refreshDossier();});
  fetch('/api/discussions').then(async response=>{
    const body=await response.json();
    offerServerRestart(body);
    if(!response.ok)throw new Error(body.error||'discussion queue unavailable');
    if(body.renderId!==RENDER_ID)throw new Error(`Vizzer server is out of date (${body.renderId||'unknown'} vs ${RENDER_ID}). Restart vizzer serve before queuing discussion.`);
    setDiscussionContext(body);setDiscussionError('');refreshDossier();
  }).catch(error=>{setDiscussionError(error.message||String(error));refreshDossier();});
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
  requestAnimationFrame(()=>setTimeout(()=>globalThis.loadReviewContext?.(),0));
  setInterval(()=>globalThis.refreshReviewContext?.(),60000);
  // Runner fleet indicators (opt-in [runners]); the server caches ~60s.
  refreshRunnerStatus();
  setInterval(refreshRunnerStatus,90000);
}
startClusterLoad();
startChecks();
startHubLink();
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
setZoom(restZoom());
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
  // The places are only kept up to date while the map is shown.
  point:index=>{if(cv.hidden)project();return P[index]?{x:P[index].x,y:P[index].y}:null;},
  open:index=>openNode(index),
  switchView:view=>switchView(view),
  setWork:work=>{DATA.work=work;},
  renderWorkQueue:()=>renderWorkQueue(),
  setClusterLoad:payload=>{setClusterLoadPayload(payload);},
  renderClusterLoad:()=>renderClusterLoad(),
  refreshClusterLoad:()=>refreshClusterLoad(),
  // What the browser tests read and call by name, as it is right now.
  scope:{
    openNode,switchView,renderCurrentView,renderWorkQueue,renderQuestionAttention,refreshDossier,
    openStoryReader,openPlanningArea,openHierarchyDetails,hullLabelFont,applyDossierWidth,RENDER_ID,P,
    get C(){return C;},get sel(){return sel;},get hover(){return hover;},get zoom(){return zoom;},
    get rx(){return rx;},get ry(){return ry;},get panX(){return panX;},get panY(){return panY;},
  },
};

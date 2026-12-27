import "./question_navigation.js"; // runs first
import { syncChromeMetrics } from "./chrome_layout.js";

// ---- served-only runner fleet indicators ----
let runnerContext=null,runnerModelShown='',runnerCardName='',runnerCardAnchor=null,runnerHideTimer=null,runnerLoadingTimer=null;
const RUNNER_LOADING_REPOLL_MS=3000,RUNNER_CARD_HIDE_DELAY_MS=150;
const RUNNER_STATE_TEXT={'idle':'online · idle','busy':'online · busy','offline':'offline','out-of-pool':'not in pool'};
function runnerElapsedText(seconds){
  const total=Math.max(0,Math.floor(Number(seconds)||0));
  const hours=Math.floor(total/3600),minutes=Math.floor(total%3600/60),rest=total%60;
  if(hours)return `${hours}h ${String(minutes).padStart(2,'0')}m`;
  if(minutes)return `${minutes}m ${String(rest).padStart(2,'0')}s`;
  return `${rest}s`;
}
function runnerSecondsSince(iso,nowMs){const at=Date.parse(iso||'');return Number.isFinite(at)?Math.max(0,(nowMs-at)/1000):null;}
function runnerIndicatorText(runner){
  if(runner.state==='out-of-pool')return '';
  const lane=runner.lane||runner.name||'runner';return runner.state==='offline'?`offline · ${lane}`:lane;
}
function runnerAccessibleLabel(runner){return `Runner ${runner.name}${runner.lane?`, lane ${runner.lane}`:''}, ${RUNNER_STATE_TEXT[runner.state]||runner.state}`;}
function runnerIndicatorsModel(payload){
  if(!payload)return null;
  if(payload.static)return {kind:'static'};
  if(payload.loading)return {kind:'loading'};
  if(!payload.available)return {kind:'unavailable',error:payload.error||'Runner status unavailable'};
  return {kind:'fleet',items:(payload.runners||[]).map(runner=>({name:runner.name,state:runner.state,
    accessibleLabel:runnerAccessibleLabel(runner),indicator:runnerIndicatorText(runner)}))};
}
function runnerCardModel(runner,payload,nowMs){
  let job=null,jobError='';
  if(runner.state==='busy'){
    if(runner.job){const elapsed=runnerSecondsSince(runner.job.startedAt,nowMs);job={workflow:runner.job.workflow,name:runner.job.name,
      reference:runner.job.pr?`PR #${runner.job.pr}`:runner.job.branch||'no PR',elapsed:elapsed===null?'':runnerElapsedText(elapsed)};}
    else jobError=runner.jobError||'current job unknown';
  }
  let offline='';
  if(!runner.online){const since=runnerSecondsSince(runner.lastSeenOnline,nowMs);offline=since===null
    ?`Not seen online since this serve started${payload?.observingSince?` (${payload.observingSince})`:''}`
    :`Last seen online ${runnerElapsedText(since)} ago`;}
  const age=Number(payload?.ageSeconds);
  return {name:runner.name,state:runner.state,stateText:RUNNER_STATE_TEXT[runner.state]||runner.state,
    poolNote:runner.inPool?'':'No custom routing labels — out of the labelled build pool.',labels:(runner.labels||[]).join(', ')||'none',
    job,jobError,offline,stale:payload?.stale&&Number.isFinite(age)?`Runner data ${Math.max(0,Math.floor(age))}s old`:''};
}
function runnerCardLeft(anchorLeft,cardWidth,viewportWidth){return Math.max(8,Math.min(Math.round(anchorLeft),Math.round(viewportWidth-cardWidth-8)));}
function runnerNamed(name){return runnerContext?.available?(runnerContext.runners||[]).find(runner=>runner.name===name)||null:null;}
function cancelRunnerCardHide(){if(runnerHideTimer!==null&&typeof clearTimeout==='function')clearTimeout(runnerHideTimer);runnerHideTimer=null;}
function hideRunnerCard(){
  cancelRunnerCardHide();runnerCardName='';runnerCardAnchor=null;
  window.VizzerReact?.renderRegion?.('runnercard',null,runnerActions);
  const card=document.getElementById('runnercard');if(card)card.hidden=true;
}
function scheduleRunnerCardHide(){cancelRunnerCardHide();if(typeof setTimeout!=='function'){hideRunnerCard();return;}runnerHideTimer=setTimeout(hideRunnerCard,RUNNER_CARD_HIDE_DELAY_MS);}
function showRunnerCard(button){
  const card=document.getElementById('runnercard'),runner=runnerNamed(button.dataset.runnerName);if(!card||!runner)return;
  cancelRunnerCardHide();runnerCardName=runner.name;runnerCardAnchor=button;
  window.VizzerReact?.renderRegion?.('runnercard',runnerCardModel(runner,runnerContext,Date.now()),runnerActions);card.hidden=false;
  const rect=button.getBoundingClientRect(),viewportWidth=typeof innerWidth==='number'?innerWidth:1280;
  card.style.left=`${runnerCardLeft(rect.left,card.offsetWidth||0,viewportWidth)}px`;card.style.top=`${Math.round(rect.bottom+6)}px`;
}
function dismissRunnerCardOnEscape(event){if(event.key==='Escape'&&runnerCardName)hideRunnerCard();}
const runnerActions={enter:showRunnerCard,leave:scheduleRunnerCardHide,blur:hideRunnerCard,
  enterCard:cancelRunnerCardHide,leaveCard:scheduleRunnerCardHide};
const runnerCardHost=document.getElementById('runnercard');
runnerCardHost?.addEventListener('pointerenter',runnerActions.enterCard);
runnerCardHost?.addEventListener('pointerleave',runnerActions.leaveCard);
if(typeof addEventListener==='function')addEventListener('keydown',dismissRunnerCardOnEscape);
function applyRunnerStatus(payload){
  runnerContext=payload||null;const container=document.getElementById('runners');if(!container)return;
  const model=runnerIndicatorsModel(runnerContext),signature=JSON.stringify(model);
  if(signature!==runnerModelShown){window.VizzerReact?.renderRegion?.('runners',model,runnerActions);container.hidden=!model;runnerModelShown=signature;
    if(typeof syncChromeMetrics==='function')syncChromeMetrics();}
  if(runnerCardName&&runnerCardAnchor?.isConnected)showRunnerCard(runnerCardAnchor);else if(runnerCardName)hideRunnerCard();
}
function runnerRepollDelay(body){return body&&body.loading?RUNNER_LOADING_REPOLL_MS:null;}
async function refreshRunnerStatus(){
  if(!SERVED||typeof fetch!=='function')return false;
  try{
    const response=await fetch('/api/runners',{headers:{accept:'application/json'}});
    if(response.status===404){applyRunnerStatus(null);return false;}
    const body=await response.json();applyRunnerStatus(response.ok?body:{available:false,error:body.error||'Runner status unavailable'});
    const delay=response.ok?runnerRepollDelay(body):null;
    if(delay!==null&&runnerLoadingTimer===null&&typeof setTimeout==='function')runnerLoadingTimer=setTimeout(()=>{runnerLoadingTimer=null;refreshRunnerStatus();},delay);
    return true;
  }catch(_error){applyRunnerStatus({available:false,error:'Runner status unavailable'});return false;}
}

export { refreshRunnerStatus };

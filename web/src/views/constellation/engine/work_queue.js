import { openNode } from "./dossier.js";

// ---- global active-work queue ----
const workQueue=document.getElementById('workqueue');
const workQueueVendorLabels={claude:'Claude',codex:'Codex'};
const workQueueTierLabels={fable:'Fable',opus:'Opus',sonnet:'Sonnet',haiku:'Haiku',sol:'Sol',terra:'Terra',luna:'Luna'};
function workQueueIdentity(member){
  const parts=[],local=member.local||member.vendor==='local';
  if(!local&&workQueueVendorLabels[member.vendor])parts.push(workQueueVendorLabels[member.vendor]);
  if(member.tier)parts.push(local?member.tier:(workQueueTierLabels[String(member.tier).toLowerCase()]||member.tier));
  if(local)parts.push('local');return parts.join(' · ');
}
function workQueueElapsed(startedAt){
  const started=Date.parse(startedAt||'');if(!Number.isFinite(started))return '';
  const minutes=Math.max(0,Math.floor((Date.now()-started)/60000));return minutes<60?`${minutes}m`:`${Math.floor(minutes/60)}h ${String(minutes%60).padStart(2,'0')}m`;
}
function workQueuePeopleModel(work){
  const team=Array.isArray(work.team)?work.team:[];
  if(team.length>1)return {team:team.map((member,index)=>({key:member.id||member.name||index,name:member.name,identity:workQueueIdentity(member)}))};
  const person=team[0]||{name:work.agent,vendor:work.vendor,tier:work.tier,local:work.local};
  return {team:null,person:{name:person.name||work.agent,identity:workQueueIdentity(person)}};
}
function workQueueRowModel(work,index){
  const node=DATA.nodes[work.n]||{},queued=work.state==='queued';
  const people=workQueuePeopleModel(work);
  return {key:work.id||[work.n,work.agent,work.startedAt||work.updatedAt,index].join(':'),index:work.n,title:node.t||work.task,
    state:work.state,queued,...people,elapsed:queued?'':workQueueElapsed(work.startedAt),startedAt:work.startedAt,
    progress:work.progressDone===undefined?'':`progress ${work.progressDone} of ${work.progressTotal}`,
    tests:work.testsRun===undefined?'':`tests ${work.testsPassed} passed / ${work.testsRun} run`};
}
const workQueueActions={open:story=>openNode(Number(story))};
function renderWorkQueue(){
  if(!workQueue)return;
  const records=(Array.isArray(DATA.work)?DATA.work:[]).filter(work=>['active','blocked','paused','queued'].includes(work.state)).sort((a,b)=>{
    const queuedA=a.state==='queued',queuedB=b.state==='queued';if(queuedA!==queuedB)return queuedA?1:-1;
    return String(a.startedAt||a.updatedAt).localeCompare(String(b.startedAt||b.updatedAt));
  });
  workQueue.hidden=!records.length;
  window.VizzerReact?.renderRegion?.('workqueue',records.length?{items:records.map(workQueueRowModel)}:null,workQueueActions);
}
renderWorkQueue();
async function refreshWorkQueueFeed(){
  if(!SERVED||document.hidden)return;
  try{
    const response=await fetch(location.pathname,{cache:'no-store'});if(!response.ok)return;
    const source=await response.text(),match=source.match(/const DATA=(\{[\s\S]*?\});\nconst esc =/);if(!match)return;
    const next=JSON.parse(match[1]),work=Array.isArray(next.work)?next.work:[];
    if(JSON.stringify(work)!==JSON.stringify(DATA.work)){DATA.work=work;renderWorkQueue();}
  }catch(_){}
}
if(typeof setInterval==='function')setInterval(()=>{renderWorkQueue();refreshWorkQueueFeed();},60000);

export { renderWorkQueue };

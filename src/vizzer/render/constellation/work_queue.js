// ---- global active-work queue ----
// Feed records are the only authority here.  This view never creates work or
// estimates a percentage; it simply makes the current feed legible everywhere.
const workQueue=document.getElementById('workqueue');
const workQueueVendorLabels={claude:'Claude',codex:'Codex'};
const workQueueTierLabels={
  fable:'Fable',opus:'Opus',sonnet:'Sonnet',haiku:'Haiku',
  sol:'Sol',terra:'Terra',luna:'Luna',
};
function workQueueIdentity(member){
  const parts=[];
  const local=member.local||member.vendor==='local';
  if(!local&&workQueueVendorLabels[member.vendor])parts.push(workQueueVendorLabels[member.vendor]);
  if(member.tier)parts.push(local?member.tier:(workQueueTierLabels[String(member.tier).toLowerCase()]||member.tier));
  if(local)parts.push('local');
  return parts.join(' · ');
}
function workQueueElapsed(startedAt){
  const started=Date.parse(startedAt||'');
  if(!Number.isFinite(started))return '';
  const minutes=Math.max(0,Math.floor((Date.now()-started)/60000));
  return minutes<60?`${minutes}m`:`${Math.floor(minutes/60)}h ${String(minutes%60).padStart(2,'0')}m`;
}
function workQueuePeople(work){
  const team=Array.isArray(work.team)?work.team:[];
  if(team.length>1){
    return `<details class="workqueue-team"><summary><b>Team</b> · ${team.length} members</summary>`
      +`<ul>${team.map(member=>`<li><b>${esc(member.name)}</b>${workQueueIdentity(member)?`<small>${esc(workQueueIdentity(member))}</small>`:''}</li>`).join('')}</ul></details>`;
  }
  const person=team[0]||{name:work.agent,vendor:work.vendor,tier:work.tier,local:work.local};
  const identity=workQueueIdentity(person);
  return `<span class="workqueue-agent"><b>${esc(person.name||work.agent)}</b>${identity?`<small>${esc(identity)}</small>`:''}</span>`;
}
function workQueueRow(work){
  const node=DATA.nodes[work.n]||{};
  const queued=work.state==='queued';
  const elapsed=queued?'':workQueueElapsed(work.startedAt);
  const progress=work.progressDone===undefined?'':`<span>progress ${esc(work.progressDone)} of ${esc(work.progressTotal)}</span>`;
  const tests=work.testsRun===undefined?'':`<span>tests ${esc(work.testsPassed)} passed / ${esc(work.testsRun)} run</span>`;
  return `<article class="workqueue-row${queued?' queued':''}" data-workqueue-state="${esc(work.state)}">`
    +`<button type="button" data-workqueue-story="${work.n}">${esc(node.t||work.task)}</button>`
    +workQueuePeople(work)
    +`<div class="workqueue-metrics">${elapsed?`<time datetime="${esc(work.startedAt)}">${esc(elapsed)}</time>`:''}${tests}${progress}</div>`
    +`</article>`;
}
function renderWorkQueue(){
  if(!workQueue)return;
  const records=(Array.isArray(DATA.work)?DATA.work:[]).filter(work=>
    ['active','blocked','paused','queued'].includes(work.state)
  ).sort((a,b)=>{
    const queuedA=a.state==='queued',queuedB=b.state==='queued';
    if(queuedA!==queuedB)return queuedA?1:-1;
    return String(a.startedAt||a.updatedAt).localeCompare(String(b.startedAt||b.updatedAt));
  });
  if(!records.length){workQueue.hidden=true;workQueue.replaceChildren();return;}
  workQueue.hidden=false;
  workQueue.innerHTML=`<header><b>Active work</b><small>${records.length}</small></header>${records.map(workQueueRow).join('')}`;
  workQueue.querySelectorAll('[data-workqueue-story]').forEach(button=>{
    button.addEventListener('click',()=>openNode(Number(button.dataset.workqueueStory)));
  });
}
renderWorkQueue();
// The normal renderer publishes a complete static page.  When served, compare
// its feed slice in the background so a refreshed feed reaches this dock
// without putting filesystem or network work on an interaction path.
async function refreshWorkQueueFeed(){
  if(!SERVED||document.hidden)return;
  try{
    const response=await fetch(location.pathname,{cache:'no-store'});
    if(!response.ok)return;
    const source=await response.text();
    const match=source.match(/const DATA=(\{[\s\S]*?\});\nconst esc =/);
    if(!match)return;
    const next=JSON.parse(match[1]),work=Array.isArray(next.work)?next.work:[];
    if(JSON.stringify(work)!==JSON.stringify(DATA.work)){DATA.work=work;renderWorkQueue();}
  }catch(_){}
}
if(typeof setInterval==='function')setInterval(()=>{
  renderWorkQueue();refreshWorkQueueFeed();
},60000);

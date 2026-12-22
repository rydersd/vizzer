// LocalCluster is display-only: poll its local cache, never start or schedule work.
let clusterLoadPayload=null,clusterLoadTimer=null;
const CLUSTER_LOAD_POLL_MS=5000;
const clusterEsc=value=>typeof esc==='function'?esc(value):String(value);
function clusterLoadBytes(value){return Number.isFinite(value)?`${(value/1073741824).toFixed(1)} GiB`:'unknown';}
const clusterPercent=value=>value==null?'unknown':`${Math.round(value)}%`;
function clusterLoadItemMarkup(machine){
  const memory=machine.memory?`${clusterLoadBytes(machine.memory.usedBytes)}/${clusterLoadBytes(machine.memory.totalBytes)}`:'unknown';
  const gpu=(machine.gpus||[]).length?` · GPU ${(machine.gpus||[]).map(g=>clusterPercent(g.utilizationPercent)).join(', ')}`:'';
  const state=machine.online===false?'offline':machine.stale?'stale':'';
  return `<span class="cluster-machine"><b>${clusterEsc(machine.name)}</b> · CPU ${clusterPercent(machine.cpuPercent)} · MEM ${memory}${gpu}${state?` · <span class="cluster-state">${state}</span>`:''}</span>`;
}
function partitionClusterMachines(machines,width,measure){let used=0,visible=[],hidden=[];for(let index=0;index<machines.length;index++){const item=machines[index],reserve=index<machines.length-1?measure({name:'+N'}):0;if(!hidden.length&&used+measure(item)+reserve<=width){visible.push(item);used+=measure(item)}else hidden.push(item)}return{visible,hidden};}
function clusterLoadMarkup(payload,width=Infinity,measure=()=>0){
  if(!payload||payload.source!=='ok')return '<span>LocalCluster isn\'t running — open the LocalCluster app from Applications to show machine load.</span>';
  const machines=payload.machines||[],parts=partitionClusterMachines(machines,width,measure);
  return parts.visible.map(clusterLoadItemMarkup).join('')+(parts.hidden.length?`<details><summary class="cluster-more">+${parts.hidden.length}</summary><div>${parts.hidden.map(clusterLoadItemMarkup).join('')}</div></details>`:'');
}
// Lay every chip out once at its natural width, then keep the ones that fit on one line and fold the rest into "+N".
function clusterLoadMeasure(host,machines){const style=getComputedStyle(host),gap=parseFloat(style.columnGap)||0;host.innerHTML=machines.map(clusterLoadItemMarkup).join('')+'<details><summary class="cluster-more">+'+machines.length+'</summary></details>';const chips=host.querySelectorAll(':scope > .cluster-machine'),moreChip=host.querySelector('.cluster-more');// Without layout (no chips to measure) show every machine rather than guess what fits.
if(chips.length!==machines.length||!moreChip)return{width:Infinity,measure:()=>0};const widths=new Map(machines.map((machine,index)=>[machine,chips[index].getBoundingClientRect().width+gap])),more=moreChip.getBoundingClientRect().width;const width=host.clientWidth-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0);return{width,measure:item=>widths.has(item)?widths.get(item):more};}
function renderClusterLoad(){const host=document.getElementById('clusterload');if(!host||!clusterLoadPayload)return;host.hidden=false;const machines=clusterLoadPayload.source==='ok'?clusterLoadPayload.machines||[]:[],fit=machines.length?clusterLoadMeasure(host,machines):{width:Infinity,measure:()=>0};host.innerHTML=clusterLoadMarkup(clusterLoadPayload,fit.width,fit.measure);document.documentElement.style.setProperty('--cluster-load-height',`${host.getBoundingClientRect().height}px`);if(typeof syncChromeMetrics==='function')syncChromeMetrics();}
async function refreshClusterLoad(){if(document.hidden||typeof SERVED!=='undefined'&&!SERVED)return;try{const response=await fetch('/api/cluster-load',{headers:{accept:'application/json'}});clusterLoadPayload=await response.json()}catch(_error){clusterLoadPayload={source:'unavailable',machines:[]}}renderClusterLoad();}
// visibilitychange bubbles from document to window, so the strip listens on window like its resize handler.
function startClusterLoad(){if(typeof SERVED!=='undefined'&&!SERVED)return;refreshClusterLoad();clusterLoadTimer=setInterval(refreshClusterLoad,CLUSTER_LOAD_POLL_MS);addEventListener('resize',renderClusterLoad);addEventListener('visibilitychange',()=>{if(!document.hidden)refreshClusterLoad()});}

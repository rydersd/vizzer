import "./runners.js"; // runs first
import { syncChromeMetrics } from "./chrome_layout.js";

// LocalCluster is display-only: poll its local cache, never start or schedule work.
let clusterLoadPayload=null,clusterLoadTimer=null;
const CLUSTER_LOAD_POLL_MS=5000;
function clusterLoadBytes(value){return Number.isFinite(value)?`${(value/1073741824).toFixed(1)} GiB`:'unknown';}
const clusterPercent=value=>value==null?'unknown':`${Math.round(value)}%`;
function clusterLoadItemModel(machine,index){
  const memory=machine.memory?`${clusterLoadBytes(machine.memory.usedBytes)}/${clusterLoadBytes(machine.memory.totalBytes)}`:'unknown';
  const gpu=(machine.gpus||[]).length?(machine.gpus||[]).map(g=>clusterPercent(g.utilizationPercent)).join(', '):'';
  const state=machine.online===false?'offline':machine.stale?'stale':'';
  return {measureKey:`${String(machine.name)}:${index}`,name:String(machine.name),cpu:clusterPercent(machine.cpuPercent),memory,gpu,state};
}
function partitionClusterMachines(machines,width,measure){let used=0,visible=[],hidden=[];for(let index=0;index<machines.length;index++){const item=machines[index],reserve=index<machines.length-1?measure({name:'+N'}):0;if(!hidden.length&&used+measure(item)+reserve<=width){visible.push(item);used+=measure(item)}else hidden.push(item)}return{visible,hidden};}
function clusterLoadModel(payload,width=Infinity,measure=()=>0){
  if(!payload||payload.source!=='ok')return {message:"LocalCluster isn't running — open the LocalCluster app from Applications to show machine load.",visible:[],hidden:[]};
  const machines=payload.machines||[],parts=partitionClusterMachines(machines,width,measure);
  const indexed=new Map(machines.map((machine,index)=>[machine,index]));
  return {visible:parts.visible.map(machine=>clusterLoadItemModel(machine,indexed.get(machine))),hidden:parts.hidden.map(machine=>clusterLoadItemModel(machine,indexed.get(machine)))};
}
// Lay every chip out once at its natural width, then keep the ones that fit on one line and fold the rest into "+N".
function clusterLoadMeasure(host,machines){const style=getComputedStyle(host),gap=parseFloat(style.columnGap)||0;window.VizzerReact?.renderRegion?.('clusterload',{...clusterLoadModel({source:'ok',machines}),measureCount:machines.length},{});const chips=host.querySelectorAll(':scope > .cluster-machine'),moreChip=host.querySelector('.cluster-more');// Without layout (no chips to measure) show every machine rather than guess what fits.
if(chips.length!==machines.length||!moreChip)return{width:Infinity,measure:()=>0};const widths=new Map(machines.map((machine,index)=>[machine,chips[index].getBoundingClientRect().width+gap])),more=moreChip.getBoundingClientRect().width;const width=host.clientWidth-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0);return{width,measure:item=>widths.has(item)?widths.get(item):more};}
function renderClusterLoad(){const host=document.getElementById('clusterload');if(!host||!clusterLoadPayload)return;host.hidden=false;const machines=clusterLoadPayload.source==='ok'?clusterLoadPayload.machines||[]:[],fit=machines.length&&typeof window.VizzerReact?.renderRegion==='function'?clusterLoadMeasure(host,machines):{width:Infinity,measure:()=>0};window.VizzerReact?.renderRegion?.('clusterload',clusterLoadModel(clusterLoadPayload,fit.width,fit.measure),{});document.documentElement.style.setProperty('--cluster-load-height',`${host.getBoundingClientRect().height}px`);if(typeof syncChromeMetrics==='function')syncChromeMetrics();}
async function refreshClusterLoad(){if(document.hidden||typeof SERVED!=='undefined'&&!SERVED)return;try{const response=await fetch('/api/cluster-load',{headers:{accept:'application/json'}});clusterLoadPayload=await response.json()}catch(_error){clusterLoadPayload={source:'unavailable',machines:[]}}renderClusterLoad();}
// visibilitychange bubbles from document to window, so the strip listens on window like its resize handler.
function startClusterLoad(){if(typeof SERVED!=='undefined'&&!SERVED)return;refreshClusterLoad();clusterLoadTimer=setInterval(refreshClusterLoad,CLUSTER_LOAD_POLL_MS);addEventListener('resize',renderClusterLoad);addEventListener('visibilitychange',()=>{if(!document.hidden)refreshClusterLoad()});}

// Other files change these through a setter: an imported variable is read-only.
function setClusterLoadPayload(value){return clusterLoadPayload=value;}

export { refreshClusterLoad, renderClusterLoad, setClusterLoadPayload, startClusterLoad };

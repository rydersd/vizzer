import {
  P, advertisedNodeAt, cancelCanvasPress, canvasInteractionBounds, clearPointerState, cv, panX, panY,
  updatePointerState, zoom,
} from "./canvas.js";
import {
  clearDependencyFocus, clearDependencyPeriphery, clusterFocus, ct, dependencyClosure, dependencyFocus,
  dependencyPeriphery, exitClusterFocus, frameNodeIndices, hierarchyGroups, hover, nodeBelongsToGroup, sel,
  setDependencyFocus,
} from "./state.js";
import { railCanPlan, railMenuTargets, railPrio } from "./rail_priority.js";
import { startBulkPush } from "./planning.js";
import { dbody, openNode, refreshDossier } from "./dossier.js";

// ---- right click / context-menu key on a map node ----
//
// Every action uses the page's own navigation, camera and bulk-planning
// functions. The menu holds no planning state and never changes source truth.
let nodeMenu=null;
const nodeMenuHost=document.getElementById('nodemenu');
const dependencyExit=document.getElementById('dependencyexit');
function syncDependencyExit(){
  const shown=dependencyFocus||dependencyPeriphery;
  dependencyExit.hidden=!shown;
  window.VizzerReact?.renderRegion?.('dependencyexit',{text:dependencyFocus?'Show all nodes ×':'Hide open prerequisites ×'},{});
}
syncDependencyExit();

function closeNodeMenu(restoreFocus=false){
  if(!nodeMenu)return false;
  nodeMenuHost.hidden=true;window.VizzerReact?.renderRegion?.('nodemenu',null,{});nodeMenu=null;
  if(restoreFocus)cv.focus({preventScroll:true});
  return true;
}
// openNode refuses to leave an answer that is still being written.
function navigateFromNodeMenu(i,after){
  if(openNode(i)===true)after();
}
function showDependencyChain(i){
  const indices=dependencyClosure(i),previous=dependencyFocus;
  // Set before the story opens, so its panel lists the same chain as the map.
  clearDependencyPeriphery({restoreCamera:true});setDependencyFocus({root:i,indices,camera:null});
  if(openNode(i)!==true){setDependencyFocus(previous);return;}
  if(clusterFocus!==null)exitClusterFocus();
  // A second chain still goes back to the framing before the first.
  dependencyFocus.camera=previous?.camera??{ct:{...ct},zoom,panX,panY};
  syncDependencyExit();
  frameNodeIndices([...indices],{minZoom:.45});
}
function nodeMenuActions(i){
  const n=DATA.nodes[i],parent=hierarchyGroups.get(n.group),actions=[];
  if(railCanPlan()&&railPrio.ready){
    const targets=railMenuTargets(i);
    actions.push({label:targets.length>1?`Push ${targets.length} selected to top`:'Push to top',
      run:()=>startBulkPush(targets)});
  }
  actions.push({label:'Zoom to story',run:()=>navigateFromNodeMenu(i,()=>
    frameNodeIndices([i],{maxZoom:Math.min(clusterFocus?8:3.4,Math.max(zoom,2.4))}))});
  actions.push({label:parent?`Zoom to parent · ${parent.title}`:'No parent group',disabled:!parent,
    run:()=>frameNodeIndices(DATA.nodes.flatMap((node,j)=>
      !node.foundation&&nodeBelongsToGroup(node,parent.id)?[j]:[]))});
  if(railCanPlan()){
    actions.push({label:n.pr!=null?`Priority #${n.pr} · change queue`:'Priority · change queue',
      run:()=>navigateFromNodeMenu(i,()=>requestAnimationFrame(()=>
        dbody.querySelector('.plancard')?.scrollIntoView({block:'start'})))});
  }
  const count=dependencyClosure(i).size-1;
  actions.push({label:count?`Show all dependencies (${count})`:'No dependencies',disabled:!count,
    run:()=>showDependencyChain(i)});
  return actions;
}
function openNodeMenu(i,x,y){
  closeNodeMenu();
  const n=DATA.nodes[i];
  if(!n||n.foundation)return false;
  clearPointerState();
  const actions=nodeMenuActions(i),model={title:n.t,items:actions.map((action,index)=>({key:`${index}:${action.label}`,label:action.label,disabled:Boolean(action.disabled)}))};
  nodeMenuHost.setAttribute('aria-label',`Story actions: ${n.t}`);nodeMenuHost.hidden=false;
  window.VizzerReact?.renderRegion?.('nodemenu',model,{choose(index){const action=actions[index];closeNodeMenu();action.run();}});
  const buttons=[...nodeMenuHost.querySelectorAll('[role="menuitem"]')];
  nodeMenu={host:nodeMenuHost,buttons};
  const host=nodeMenuHost;
  const inset=8;
  host.style.left=Math.max(inset,Math.min(x,innerWidth-host.offsetWidth-inset))+'px';
  host.style.top=Math.max(inset,Math.min(y,innerHeight-host.offsetHeight-inset))+'px';
  buttons.find(button=>!button.disabled)?.focus();
  return true;
}
cv.addEventListener('contextmenu',event=>{
  // Same rule as a press: the story whose tooltip is showing owns the click.
  const advertised=advertisedNodeAt(event.clientX,event.clientY);
  updatePointerState(event.clientX,event.clientY);
  const target=advertised>=0?advertised:hover;
  // The menu takes over the press that raised it (Ctrl-click on macOS), or its
  // release would open the story or leave the map stuck to the pointer.
  cancelCanvasPress(event);
  closeNodeMenu();
  if(target<0||DATA.nodes[target].foundation)return;
  event.preventDefault();openNodeMenu(target,event.clientX,event.clientY);
});
dependencyExit.addEventListener('click',()=>{
  clearDependencyFocus({restoreCamera:true});clearDependencyPeriphery({restoreCamera:true});refreshDossier();cv.focus({preventScroll:true});
});
addEventListener('pointerdown',event=>{
  if(nodeMenu&&!nodeMenu.host.contains(event.target))closeNodeMenu();
},true);
// Capture phase: Escape closes only the menu, not the story panel behind it.
function onNodeMenuKey(event){
  if(nodeMenu){
    if(event.key==='Escape'||event.key==='Tab'){
      event.preventDefault();event.stopImmediatePropagation();closeNodeMenu(true);
    }else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();
      const enabled=nodeMenu.buttons.filter(button=>!button.disabled);
      const current=enabled.indexOf(document.activeElement),step=event.key==='ArrowDown'?1:-1;
      enabled[(Math.max(current,step<0?0:-1)+step+enabled.length)%enabled.length]?.focus();
    }
    return;
  }
  if((event.key==='ContextMenu'||(event.key==='F10'&&event.shiftKey))
      &&document.activeElement===cv&&P[sel]){
    // The open story can sit beneath its own panel or off the map's edge.
    const bounds=canvasInteractionBounds(),within=(value,low,high)=>Math.max(low,Math.min(value,high));
    event.preventDefault();
    openNodeMenu(sel,within(P[sel].x,bounds.left,bounds.right),within(P[sel].y,bounds.top,bounds.bottom));
  }
}
addEventListener('keydown',onNodeMenuKey,true);

export { dependencyExit, syncDependencyExit };

import "./cluster_load.js"; // runs first
import { markInteraction } from "./canvas.js";

// Friction evidence is opt-in presentation state: it never changes the graph.
function frictionMarks(data,on){
  if(!on||!data||!data.friction||!Array.isArray(data.friction.patterns))return [];
  const marked=new Set();
  for(const pattern of data.friction.patterns){
    if(!pattern||!Array.isArray(pattern.stories))continue;
    for(const story of pattern.stories)if(typeof story==='string')marked.add(story);
    if(pattern.basis==='capability'&&typeof pattern.key==='string')marked.add(pattern.key);
  }
  return [...marked];
}
// The toggle stays hidden (and takes no header slot) until there is a pattern to show.
function syncFrictionToggle(button,data){if(button)button.hidden=frictionMarks(data,true).length===0;}
let frictionOverlayOn=false;
function frictionMarkedIds(){return new Set(frictionMarks(DATA,frictionOverlayOn));}
if(typeof document!=='undefined'){
  const frictionToggle=document.getElementById('frictiontoggle');
  if(typeof DATA!=='undefined')syncFrictionToggle(frictionToggle,DATA);
  if(frictionToggle)frictionToggle.addEventListener('click',()=>{
    frictionOverlayOn=!frictionOverlayOn;
    frictionToggle.setAttribute('aria-pressed',String(frictionOverlayOn));
    if(typeof markInteraction==='function')markInteraction();
  });
}

export { frictionMarkedIds };

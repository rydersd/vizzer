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
let frictionOverlayOn=false;
function frictionMarkedIds(){return new Set(frictionMarks(DATA,frictionOverlayOn));}
if(typeof document!=='undefined'){
  const frictionToggle=document.getElementById('frictiontoggle');
  if(frictionToggle)frictionToggle.addEventListener('click',()=>{
    frictionOverlayOn=!frictionOverlayOn;
    frictionToggle.setAttribute('aria-pressed',String(frictionOverlayOn));
    if(typeof markInteraction==='function')markInteraction();
  });
}

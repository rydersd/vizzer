import "./background.js"; // runs first
import { C, esc, freshWork, mediaQuery, nbr, ownerQuestions } from "./state.js";
import { P, W, nodeRadius } from "./canvas.js";

// Direct dependency flow for a node. All quantities come from hard edges;
// soft relations and current graph visibility cannot change the result.
function nodeFlowMarkup(index){
  const {up,dn}=nbr[index];
  const upstream=up.map(i=>DATA.nodes[i]);
  const downstream=dn.map(i=>DATA.nodes[i]);
  const pending=upstream.filter(n=>n.g!=='shipped');
  const affected=downstream.filter(n=>n.g!=='shipped');
  const complete=upstream.length-pending.length;
  const questions=ownerQuestions(index).length;
  const work=(DATA.nodes[index].aw||[]).map(i=>DATA.work[i]).filter(freshWork);
  const fraction=(count,total)=>total?Math.round(100*count/total):0;
  const side=(label,count,total)=>`<div class="fui-flow-side"><span class="fui-flow-label">${label}</span>
    <strong>${count}/${total}</strong><span class="fui-flow-track" aria-hidden="true"><i style="--fraction:${fraction(count,total)}%"></i></span></div>`;
  return `<section class="fui-node-flow" aria-label="Direct dependency flow">
    <div class="fui-flow-grid">${side('Prereqs shipped',complete,upstream.length)}
      <span class="fui-flow-node" aria-hidden="true"></span>${side('Dependents unshipped',affected.length,downstream.length)}</div>
    ${pending.length?`<div class="fui-flow-note"><b>Unshipped prerequisite</b> · ${esc(pending[0].t)}${pending.length>1?` +${pending.length-1} more`:''}</div>`:''}
    ${questions?`<div class="fui-flow-note fui-flow-questions">${questions} unanswered owner question${questions===1?'':'s'}</div>`:''}
    ${work.length?`<div class="fui-flow-note fui-flow-work">${work.length} active work record${work.length===1?'':'s'} · ${esc(work[0].checkpoint||work[0].task||work[0].agent||'')}</div>`:''}
  </section>`;
}

let flowTipBounds=null;
function positionNodeTip(tip,x,y,changed){
  if(C.fuiMode){
    const key=[C.fuiMode,innerWidth,innerHeight].join(',');
    if(changed||flowTipBounds?.key!==key){
      flowTipBounds={key,width:tip.offsetWidth,height:tip.offsetHeight};
    }
    x=Math.min(x+14,innerWidth-flowTipBounds.width-8);
    y=Math.min(y+10,innerHeight-flowTipBounds.height-8);
    tip.style.left=Math.max(8,x)+'px';tip.style.top=Math.max(8,y)+'px';
  }else{
    tip.style.left=(x+14)+'px';tip.style.top=(y+10)+'px';
  }
}

// One short glitch at a time. No frame loop or timers in other themes,
// background tabs, reduced motion, or forced-colour mode.
function startCyberGlitches(){
  const root=document.documentElement;
  const motion=mediaQuery('(prefers-reduced-motion: reduce)');
  const forced=mediaQuery('(forced-colors: active)');
  let timer=0,target=null,clone=null;
  const allowed=()=>root.getAttribute('data-theme')==='cyber'&&!document.hidden&&!motion.matches&&!forced.matches;
  const reading=()=>Boolean(document.getSelection?.()?.toString())||document.activeElement?.isContentEditable||
    ['INPUT','TEXTAREA'].includes(document.activeElement?.tagName);
  function reset(){
    clearTimeout(timer);
    if(target)target.classList.remove('cyber-glitching');
    clone?.remove();target=null;clone=null;
  }
  function schedule(){
    reset();
    if(allowed())timer=setTimeout(glitch,5000+Math.random()*8500);
  }
  function glitch(){
    if(!allowed()||reading()){schedule();return;}
    const candidates=[...document.querySelectorAll('#title b,.railhead,.viewhead h1')].filter(el=>{
      const r=el.getBoundingClientRect();
      return !el.childElementCount&&el.textContent.length>=4&&el.textContent.length<=80&&
        r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight;
    });
    if(!candidates.length){schedule();return;}
    target=candidates[Math.floor(Math.random()*candidates.length)];
    const chars=Array.from(target.textContent);
    const letters=chars.map((char,i)=>/[\p{L}\p{N}]/u.test(char)?i:-1).filter(i=>i>=0);
    if(letters.length<3){schedule();return;}
    const start=Math.floor(Math.random()*Math.max(1,letters.length-4));
    const corrupt=letters.slice(start,start+5);
    const glyphs='0X1#%/+=?';
    clone=document.createElement('span');
    clone.className='cyber-glyphs';clone.setAttribute('aria-hidden','true');
    target.classList.add('cyber-glitching');target.appendChild(clone);
    let step=0;
    function retype(){
      if(!allowed()||reading()||!target.isConnected||step>corrupt.length){schedule();return;}
      const text=chars.slice();
      for(const i of corrupt.slice(step))text[i]=glyphs[Math.floor(Math.random()*glyphs.length)];
      clone.dataset.glyphs=text.join('');
      clone.style.transform=`translateX(${step%2?1:0}px)`;
      step++;timer=setTimeout(retype,65);
    }
    retype();
  }
  // The VM renderer fixtures do not implement browser selection/visibility.
  if(typeof MutationObserver!=='function'||typeof document.addEventListener!=='function')return;
  new MutationObserver(schedule).observe(root,{attributes:true,attributeFilter:['data-theme']});
  document.addEventListener('visibilitychange',schedule);
  for(const query of [motion,forced]){
    if(typeof query.addEventListener==='function')query.addEventListener('change',schedule);
    else query.addListener?.(schedule);
  }
  schedule();
}

// Where node discs overlap on screen, strongest first. Strength runs from 0 at
// first touch to 1 when one disc covers the other, so a glare grows and fades
// with the motion of the map. Crowded nodes share their light instead of adding
// up to a white patch.
function overlapGlares(indices,points,radius,limit=160){
  const discs=[],cells=new Map();let reach=0;
  // Nearest first: the painter's order runs back to front.
  for(const i of [...indices].reverse()){
    const disc={x:points[i].x,y:points[i].y,r:radius(i),load:0};
    if(!Number.isFinite(disc.x+disc.y))continue;
    discs.push(disc);reach=Math.max(reach,disc.r*2);
  }
  const found=[];
  for(const b of discs){
    const cx=Math.floor(b.x/reach),cy=Math.floor(b.y/reach);
    for(let gx=cx-1;gx<=cx+1;gx++)for(let gy=cy-1;gy<=cy+1;gy++){
      for(const a of cells.get(gx+','+gy)||[]){
        const dx=b.x-a.x,dy=b.y-a.y,distance=Math.hypot(dx,dy);
        if(distance>=a.r+b.r)continue;
        const small=Math.min(a.r,b.r),strength=Math.min(1,(a.r+b.r-distance)/(2*small));
        // Midpoint of the shared span along the line between the centres.
        const along=(Math.max(-a.r,distance-b.r)+Math.min(a.r,distance+b.r))/2;
        const t=distance?along/distance:0;
        a.load+=strength;b.load+=strength;
        found.push({a,b,x:a.x+dx*t,y:a.y+dy*t,strength,size:small*2});
      }
    }
    const key=cx+','+cy;
    const cell=cells.get(key);
    // A packed cell is already saturated. Bounding it keeps a zoomed-out map
    // from comparing every pair of nodes on every frame.
    if(!cell)cells.set(key,[b]);else if(cell.length<12)cell.push(b);
  }
  for(const glare of found){
    const share=1/(1+.7*(glare.a.load+glare.b.load-2*glare.strength));
    glare.alpha=Math.sqrt(glare.strength)*share;glare.strength*=share;
  }
  return found.sort((p,q)=>q.strength-p.strength).slice(0,limit);
}

// Nodes behind a glass panel light the text in front of them. Each flare is
// clipped to its panel and eases in as the node slides under the edge.
function panelFlares(indices,points,radius,panels,limit=10){
  const flares=[];
  for(const i of indices){
    const {x,y}=points[i],r=radius(i);
    for(const box of panels){
      const inside=Math.min(x-box.left,box.right-x,y-box.top,box.bottom-y);
      if(!(inside>0))continue;
      const size=Math.min(150,48+r*4),half=size/2;
      flares.push({i,x,y,size,alpha:Math.min(1,inside/(r+8)),
        clip:[box.top-y+half,x+half-box.right,y+half-box.bottom,box.left-x+half].map(v=>Math.max(0,v))});
      break;
    }
  }
  // One flare per spot. Each brightens what is beneath it, so stacked flares
  // would compound to white and swallow the letters.
  const kept=[];
  for(const flare of flares.sort((a,b)=>b.size*b.alpha-a.size*a.alpha)){
    if(kept.length===limit)break;
    if(kept.every(k=>Math.hypot(k.x-flare.x,k.y-flare.y)>=.7*(k.size+flare.size)/2))kept.push(flare);
  }
  return kept;
}
const flareLights=[];
function syncPanelFlares(indices){
  const panels=C.fuiMode==='cyber'&&W>760?['rail','workqueue','dossier'].flatMap(id=>{
    const panel=document.getElementById(id);
    if(!panel||panel.hidden||id==='dossier'&&!panel.classList.contains('open'))return [];
    const box=panel.getBoundingClientRect();return box.width&&box.height?[box]:[];
  }):[];
  const flares=panels.length?panelFlares(indices,P,nodeRadius,panels):[];
  while(flareLights.length<flares.length){
    const light=document.createElement('i');
    light.className='fui-flare';light.setAttribute('aria-hidden','true');
    document.body.appendChild(light);flareLights.push(light);
  }
  flareLights.forEach((light,k)=>{
    const flare=flares[k];light.hidden=!flare;
    if(!flare)return;
    light.style.width=light.style.height=flare.size+'px';
    light.style.transform=`translate(${flare.x-flare.size/2}px,${flare.y-flare.size/2}px)`;
    light.style.clipPath=`inset(${flare.clip.map(v=>v+'px').join(' ')})`;
    light.style.opacity=flare.alpha;
  });
}

// Explore hard edges only when the dossier opens. Remember one shortest
// route per story, so a diamond counts once and even a bad cycle terminates.
function downstreamRoutes(root){
  const parent=new Map([[root,null]]),queue=[root];
  for(let k=0;k<queue.length;k++){
    const from=queue[k];
    for(const to of nbr[from].dn){
      if(parent.has(to))continue;
      parent.set(to,from);queue.push(to);
    }
  }
  return parent;
}
let nodePathPreview=null,linkLabels=[];
const hasActivityCount=value=>Number.isSafeInteger(value)&&value>0;
let nodeInspector=null;

// Other files change these through a setter: an imported variable is read-only.
function setNodePathPreview(value){return nodePathPreview=value;}
function setLinkLabels(value){return linkLabels=value;}
function setNodeInspector(value){return nodeInspector=value;}

export {
  downstreamRoutes, hasActivityCount, linkLabels, nodeFlowMarkup, nodeInspector, nodePathPreview,
  overlapGlares, positionNodeTip, setLinkLabels, setNodeInspector, setNodePathPreview, startCyberGlitches,
  syncPanelFlares,
};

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
function startCyperGlitches(){
  const root=document.documentElement;
  const motion=mediaQuery('(prefers-reduced-motion: reduce)');
  const forced=mediaQuery('(forced-colors: active)');
  let timer=0,target=null,clone=null;
  const allowed=()=>root.getAttribute('data-theme')==='cyper'&&!document.hidden&&!motion.matches&&!forced.matches;
  const reading=()=>Boolean(document.getSelection?.()?.toString())||document.activeElement?.isContentEditable||
    ['INPUT','TEXTAREA'].includes(document.activeElement?.tagName);
  function reset(){
    clearTimeout(timer);
    if(target)target.classList.remove('cyper-glitching');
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
    clone.className='cyper-glyphs';clone.setAttribute('aria-hidden','true');
    target.classList.add('cyper-glitching');target.appendChild(clone);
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

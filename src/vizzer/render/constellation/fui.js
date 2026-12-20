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
function nodeInsightMarkup(root){
  nodePathPreview=null;linkLabels=[];
  const nodes=DATA.nodes,n=nodes[root],open=i=>nodes[i].g!=='shipped';
  const inputs=[...new Set(nbr[root].up)],outputs=[...new Set(nbr[root].dn)];
  const pending=inputs.filter(open),children=outputs.filter(open);
  const parents=downstreamRoutes(root);
  const indirect=[...parents.keys()].filter(i=>i!==root&&parents.get(i)!==root&&open(i));
  const otherInputs=i=>nbr[i].up.filter(j=>j!==root&&open(j)).length;
  const questions=i=>ownerQuestions(i).length;
  const work=i=>(nodes[i].aw||[]).map(j=>DATA.work[j]).filter(freshWork);
  const rank=(a,b)=>otherInputs(a)-otherInputs(b)||questions(b)-questions(a);
  const plural=(count,label)=>count+' '+label+(count===1?'':'s');
  function row(i,kind){
    const item=nodes[i],facts=[],others=otherInputs(i);
    const route=[i];
    if(kind==='out'){
      if(!others&&open(root))facts.push('<em>Last open prerequisite is this story</em>');
      else if(others)facts.push(plural(others,'other open input'));
      else facts.push('All prerequisites shipped');
    }else if(kind==='in'){
      if(others)facts.push(plural(others,'open input'));
      else if(!nbr[i].up.includes(root))facts.push('<em>No open prerequisites</em>');
    }else if(kind==='far'){
      while(route[0]!==root)route.unshift(parents.get(route[0]));
      facts.push((route.length-1)+' links away via '+esc(nodes[route[1]].t));
    }
    if(kind==='in')route.push(root);
    if(kind==='out')route.unshift(root);
    if(questions(i))facts.push(plural(questions(i),'owner question'));
    if(work(i).length)facts.push('Active work');
    if(item.c!==n.c)facts.push(esc(capabilityTitle(item.c)));
    if(!visible(item))facts.push('Outside filters');
    facts.push(esc(item.st||item.g));
    return `<button type="button" class="path-item" data-route="${route.join(',')}" data-target="${i}" title="${esc(item.t)}">
      <span class="path-name">${esc(item.t)}</span><span class="path-fact">${facts.join(' · ')}</span></button>`;
  }
  const more=(label,items,kind)=>items.length?`<details><summary>${label}</summary><div class="path-overflow">${items.map(i=>row(i,kind)).join('')}</div></details>`:'';
  const branch=(items,kind)=>items.length?`<div class="path-branch ${kind==='in'?'incoming':'outgoing'}">
    ${row(items[0],kind)}${more('Show '+(items.length-1)+' more',items.slice(1),kind)}</div>`:'';
  const label=text=>`<div class="path-label">${text}</div>`;
  let content='';
  if(inputs.length||outputs.length){
    pending.sort(rank);children.sort(rank);
    for(const i of pending)linkLabels.push({i,input:true,label:'NEEDS'});
    for(const i of children)linkLabels.push({i,input:false,label:open(root)&&!otherInputs(i)?'LAST OPEN INPUT FOR':'PREREQUISITE FOR'});
    if(pending.length)content+=label('Open prerequisites')+branch(pending,'in');
    const summary=inputs.length?`Prerequisites shipped · ${inputs.length-pending.length} / ${inputs.length}`:'No recorded prerequisites';
    content+=`<div class="path-root">${summary}</div>`;
    if(outputs.length)content+=label('Unshipped dependents · '+children.length+' / '+outputs.length)+branch(children,'out');
    content+=more(plural(indirect.length,'indirect unshipped dependent'),indirect,'far');
  }else if(n.group&&!n.foundation&&n.role!=='reference'){
    // Group membership is context, never evidence of a dependency.
    const peers=nodes.flatMap((m,i)=>i!==root&&m.group===n.group&&!m.foundation&&
      (questions(i)||work(i).length||m.g==='buggap')?[i]:[]);
    if(peers.length)content+=more('In this group · work, bugs or questions ('+peers.length+')',peers,'peer');
  }
  if(questions(root))content+=`<div class="path-note path-questions">${plural(questions(root),'unanswered owner question')}</div>`;
  const current=work(root)[0];
  if(current)content+=`<div class="path-note">Active · ${esc(current.checkpoint||current.task||current.agent||'')}</div>`;
  return content?`<section class="node-path" aria-label="Story connections">${content}</section>`:'';
}
function bindNodeInsights(){
  dbody.querySelectorAll('.node-path [data-route]').forEach(button=>{
    const preview=()=>{nodePathPreview=button.dataset.route.split(',').map(Number);};
    const clear=()=>{nodePathPreview=null;};
    button.onmouseenter=button.onfocus=preview;
    button.onmouseleave=button.onblur=clear;
    button.onclick=()=>{clear();openNode(Number(button.dataset.target));};
  });
}

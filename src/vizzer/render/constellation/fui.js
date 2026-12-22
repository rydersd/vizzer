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
    if(!open(i))facts.push('<em>Shipped</em>');
    else if(kind==='out'){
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
    if(open(i))facts.push(esc(item.st||item.g));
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
    content+=inputs.length?`<button type="button" class="path-root" data-display="inputs">${summary} →</button>`:
      `<div class="path-root">${summary}</div>`;
    if(outputs.length)content+=`<button type="button" class="path-label" data-display="impact">Unshipped dependents · ${children.length} / ${outputs.length} →</button>`+branch(children,'out');
    content+=more(plural(indirect.length,'indirect unshipped dependent'),indirect,'far');
  }else if(n.group&&!n.foundation&&n.role!=='reference'){
    // Group membership is context, never evidence of a dependency.
    const peers=nodes.flatMap((m,i)=>i!==root&&m.group===n.group&&!m.foundation&&
      (questions(i)||work(i).length||m.g==='buggap')?[i]:[]);
    if(peers.length)content+=label('In this group · work, bugs or questions')+branch(peers,'peer');
  }
  if(questions(root))content+=`<button type="button" data-display="questions" class="path-note path-questions">${plural(questions(root),'unanswered owner question')} →</button>`;
  const current=work(root)[0];
  if(current)content+=`<button type="button" data-display="activity" class="path-note">Active · ${esc(current.checkpoint||current.task||current.agent||'')} →</button>`;
  // Only materialize the display in use. The main dossier, scrolling and
  // draft inputs stay mounted while the card changes.
  const tab=(key,title)=>`<button type="button" data-insight="${key}" aria-pressed="false">${title}</button>`;
  const list=(title,indices,kind)=>indices.length?label(title+' · '+indices.length)+
    `<div class="path-overflow">${indices.map(i=>row(i,kind)).join('')}</div>`:'';
  const shipped=items=>items.filter(i=>!open(i));
  const remaining=children.filter(i=>open(root)&&!otherInputs(i));
  const records=(n.aw||[]).map(j=>DATA.work[j]).filter(Boolean);
  const events=n.pg?.events||[];
  const hasActivity=records.length||events.length||n.ts||hasActivityCount(n.ac)||hasActivityCount(n.am);
  const inGroup=!inputs.length&&!outputs.length&&n.group?nodes.flatMap((m,i)=>
    i!==root&&m.group===n.group&&!m.foundation?[i]:[]):[];
  const tabs=[];
  const pages={};
  if(content){pages.flow=()=>content;tabs.push(tab('flow','Overview'));}
  if(inputs.length){
    tabs.push(tab('inputs','Inputs · '+inputs.length));
    pages.inputs=()=>list('Still open',pending,'in')+list('Shipped',shipped(inputs),'in');
  }
  if(outputs.length){
    tabs.push(tab('impact','Impact · '+(children.length+indirect.length)));
    pages.impact=()=>list('Only this input remains',remaining,'out')+
      list(open(root)?'Other open inputs':'Direct · unshipped',children.filter(i=>!open(root)||otherInputs(i)),'out')+
      list('Further downstream · unshipped',indirect,'far')+list('Already shipped',shipped(outputs),'out');
  }
  if(inGroup.length){
    tabs.push(tab('group','Group · '+inGroup.length));
    pages.group=()=>list('Unshipped peers',inGroup.filter(open),'peer')+list('Shipped peers',shipped(inGroup),'peer');
  }
  if(questions(root)){
    tabs.push(tab('questions','Questions · '+questions(root)));
    pages.questions=()=>ownerQuestions(root).map(q=>`<button class="path-item" type="button" data-question-link="${esc(q.id)}">${esc(q.prompt)}
      <span class="path-fact">Go to decision →</span></button>`).join('');
  }
  if(hasActivity){
    tabs.push(tab('activity','Activity'));
    pages.activity=()=>activityDisplay(n,records,events);
  }
  if(!content||tabs.length===1){
    tabs.push(tab('context','Details'));
    pages.context=()=>storyFacts(n);
  }
  const first=pages.flow?'flow':pages.context?'context':Object.keys(pages)[0];
  nodeInspector={root,pages,first};
  // Even a standalone reference with no history can reveal its source.
  return `<section class="node-path" aria-label="Story explorer">
    <div class="path-tabs" role="group" aria-label="Explore this story">${tabs.join('')}</div>
    <div class="path-body" aria-live="polite">${content}</div></section>`;
}
let nodeInspector=null;
function storyFacts(n){
  const fact=(name,value)=>value?`<dt>${name}</dt><dd>${esc(value)}</dd>`:'';
  return `<dl class="path-fields">${fact('Status',n.st||n.g)}${fact('Release',n.r)}${fact('Group',n.e||n.c)}
    ${fact('Next',n.nextAction)}${fact('Blockers',Array.isArray(n.blockers)?n.blockers.join(' · '):n.blockers)}
    ${fact('Source',n.p||n.id)}</dl>`;
}
function activityDisplay(n,records,events){
  const entries=records.map(w=>({at:w.updatedAt,title:[w.agent,w.state,freshWork(w)?'live':w.state==='active'?'stale':''].filter(Boolean).join(' · '),
    detail:[w.task,w.checkpoint,w.total?w.done+'/'+w.total+' checkpoints':''].filter(Boolean).join(' · ')}));
  for(const e of events)entries.push({at:e.at,title:e.kind,detail:[e.detail,e.source].filter(Boolean).join(' · ')});
  if(n.ts)entries.push({at:new Date(n.ts*1000).toISOString(),title:'Last touched',detail:n.p});
  const amount=(count,unit)=>hasActivityCount(count)?count+' '+unit+(count===1?'':'s'):'';
  const counts=[amount(n.ac,n.ga===false?'progress event':'source commit'),
    amount(n.am,n.ga===false?'work record':'document mention')].filter(Boolean).join(' · ');
  entries.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  return `${counts?`<div class="path-label">${counts}</div>`:''}
    <ol class="path-timeline">${entries.map(e=>`<li><time>${esc((e.at||'').slice(0,10))}</time> ${esc(e.title)}
      <span class="path-fact">${esc(e.detail||'')}</span></li>`).join('')}</ol>`;
}
function bindNodeInsights(){
  const card=dbody.querySelector?.('.node-path');
  if(!card||!nodeInspector)return;
  const body=card.querySelector?.('.path-body');
  if(!body)return;
  const {root,pages,first}=nodeInspector;
  let page=first,origin=null,pin=null;
  const buttons=card.querySelectorAll('[data-insight]');
  function display(key){
    origin=null;pin=nodePathPreview=null;page=key;
    for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.insight===key));
    body.innerHTML=pages[key]();
    bindRows();
  }
  function back(){
    const target=origin;
    display(page);
    const row=body.querySelector(`[data-target="${target}"]`);
    const details=row?.closest('details');if(details)details.open=true;
    row?.focus();
  }
  function inspect(i,route){
    origin=i;pin=nodePathPreview=route;
    const story=DATA.nodes[i],via=route.length>1?route:[];
    for(const b of buttons)b.setAttribute('aria-pressed','false');
    const path=via.map(j=>`<li${j===root?' class="current"':''}>${esc(DATA.nodes[j].t)}</li>`).join('');
    body.innerHTML=`<div class="path-actions"><button type="button" data-back>← Back</button>
      <button type="button" data-open>Open story →</button></div>
      ${path?`<ol class="path-timeline" aria-label="Dependency path">${path}</ol>`:`<strong>${esc(story.t)}</strong>`}
      ${story.summary?`<div class="path-note">${esc(story.summary)}</div>`:''}${storyFacts(story)}`;
    const close=body.querySelector('[data-back]');
    close.onclick=back;close.focus();
    body.querySelector('[data-open]').onclick=()=>openNode(i);
  }
  function bindRows(){
    body.querySelectorAll('[data-display]').forEach(b=>b.onclick=()=>{
      display(b.dataset.display);card.querySelector('[aria-pressed=true]')?.focus();
    });
    body.querySelectorAll('[data-route]').forEach(b=>{
      const route=b.dataset.route.split(',').map(Number);
      b.onmouseenter=b.onfocus=()=>{nodePathPreview=route;};
      b.onmouseleave=b.onblur=()=>{nodePathPreview=pin;};
      b.onclick=()=>inspect(Number(b.dataset.target),route);
    });
    body.querySelectorAll('[data-question-link]').forEach(b=>b.onclick=()=>{
      const id=b.dataset.questionLink;
      const form=[...dbody.querySelectorAll('form[data-question-id]')].find(f=>f.dataset.questionId===id);
      form?.scrollIntoView({block:'center'});focusOwnerQuestionCard(id);
    });
  }
  for(const b of buttons)b.onclick=()=>{
    if(b.getAttribute('aria-pressed')==='true'&&origin==null){
      b.setAttribute('aria-pressed','false');nodePathPreview=null;body.replaceChildren();
    }else display(b.dataset.insight);
  };
  card.onkeydown=e=>{
    if(e.key==='Escape'&&origin!=null){e.preventDefault();e.stopPropagation();back();}
  };
  nodeInspector.inspect=inspect;
  display(first);
}

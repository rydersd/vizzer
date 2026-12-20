// Keep route order independent of the current cluster filters. A hidden story
// is still a requirement, and a gap never makes the next action unreachable.
function journeyLink(plan,step,mode='user'){
  return '#journeys?plan='+plan.id+'&amp;step='+step.id+'&amp;mode='+mode;
}
function journeyUses(index,except){
  const links=[];
  for(const plan of DATA.journeys?.plans||[])for(const step of plan.steps){
    if(step===except||!step.checks.some(c=>c.node===index))continue;
    links.push(`<a href="${journeyLink(plan,step,'task')}">${esc(plan.title)} · ${esc(step.action)} ↗</a>`);
  }
  return links;
}
function storyJourneys(index){
  const links=journeyUses(index);
  return links.length?`<nav class="jm-uses" aria-label="Related journeys"><b>Used in</b>${links.join('')}</nav>`:'';
}
function journeyCheck(c,step,technical,visibleNodes){
  const node=c.node==null?null:DATA.nodes[c.node];
  const label={missing:'Story not found',unverified:'Needs proof',pending:'Not shipped',covered:'Covered'}[c.state];
  const links=technical&&node?journeyUses(c.node,step):[];
  const filterNote=node&&!visibleNodes.has(c.node)?' · Outside filters':'';
  const source=node?`<button type="button" class="jm-story" data-view-node="${c.node}"><span>${esc(node.t)} ↗</span>
    <small>${esc(node.st)}${filterNote}</small></button>`:
    `<span class="jm-unlinked">${c.story?esc(c.story):'No linked story'}</span>`;
  return `<li class="jm-check" data-state="${c.state}"><div>
    <span class="jm-status">${label}</span><b>${esc(c.name)}</b>
    ${technical&&c.evidence?`<p>${esc(c.evidence)}</p>`:''}
    ${c.verify?`<p class="jm-test"><strong>Verify</strong> ${esc(c.verify)}</p>`:''}
    ${links.length?`<div class="jm-also">Also used in ${links.join(' · ')}</div>`:''}
    </div>${source}</li>`;
}
function renderJourneys(entries){
  const {plans,error}=DATA.journeys||{plans:[]};
  if(!plans.length)return `<section class="jm"><h1>Journeys</h1><p>${error?esc(error):
    'Add a workflow to vizzer/journeys.json, then refresh to map user actions to technical tasks.'}</p></section>`;
  // Plan and step ids are validated URL slugs. Unknown links fall back to the
  // first available plan and step, never interpolating arbitrary hash text.
  const params=new Map(location.hash.split('?').slice(1).join('?').split('&').map(p=>p.split('=')));
  const plan=plans.find(p=>p.id===params.get('plan'))||plans[0];
  const steps=plan.steps,step=steps.find(s=>s.id===params.get('step'))||steps[0];
  const mode=['user','task','gaps'].find(key=>key===params.get('mode'))||'user';
  const technical=mode==='task',visibleNodes=new Set(entries.map(e=>e.index));
  const gaps=s=>s.checks.filter(c=>c.state!=='covered');
  const incomplete=steps.filter(s=>gaps(s).length),first=incomplete[0];
  const count=incomplete.reduce((sum,s)=>sum+gaps(s).length,0);
  const num=s=>String(steps.indexOf(s)+1).padStart(2,'0');
  const active=yes=>yes?' aria-current="true"':'';
  const switcher=plans.map(p=>`<a href="${journeyLink(p,p.steps[0],mode)}"${active(p===plan)}>${esc(p.title)}</a>`).join('');
  const modes=[['user','User journey'],['task','Technical tasks'],['gaps','Gaps · '+count]];
  const tabs=modes.map(([key,label])=>`<a href="${journeyLink(plan,step,key)}"${active(mode===key)}>${label}</a>`).join('');
  const path=steps.map(s=>{
    const n=gaps(s).length;
    return `<a class="jm-stop" href="${journeyLink(plan,s,mode==='gaps'?'task':mode)}"
      data-state="${n?'open':'covered'}"${active(s===step&&mode!=='gaps')}>
      <span class="jm-dot">${num(s)}</span><b>${esc(technical?s.task:s.action)}</b>
      <small>${n?n+(n===1?' gap':' gaps'):'Covered'}</small></a>`;
  }).join('');
  const detail=s=>{
    const checks=mode==='gaps'?gaps(s):s.checks;
    const related=checks.map(c=>journeyCheck(c,s,mode!=='user',visibleNodes)).join('');
    return `<section class="jm-detail">
      <div class="jm-outcome">
        <small>${num(s)} / ${steps.length} · ${technical?'Technical task':'User action'}</small>
        <h2>${esc(technical?s.task:s.action)}</h2>
        ${mode==='user'&&s.how?`<p class="jm-how">${esc(s.how)}</p><small>Expected result</small>`:''}
        <p>${esc(s.outcome)}</p>
        <a class="jm-other" href="${journeyLink(plan,s,technical?'user':'task')}">
          <small>${technical?'User action':'Technical task'}</small>${esc(technical?s.action:s.task)} →</a>
      </div>
      <div><h3>${mode==='gaps'?'Open requirements':technical?'Implementation and evidence':'What this takes'}</h3>
      <ul>${related}</ul></div></section>`;
  };
  const firstGap=first?`<a href="${journeyLink(plan,first,'task')}">First gap · ${num(first)} ${esc(first.action)} →</a>`:'All linked checks covered';
  return `<section class="jm" aria-label="Journey maps">
    <div class="jm-head"><h1>Journeys</h1><nav aria-label="Choose journey">${switcher}</nav></div>
    <p class="jm-goal">${esc(plan.goal)}</p>
    <div class="jm-tools"><nav aria-label="Perspective">${tabs}</nav><div>${firstGap}</div></div>
    <nav class="jm-line" aria-label="Journey steps">${path}</nav>
    ${mode==='gaps'?incomplete.map(detail).join('')||'<p>All listed requirements have shipped. No open checks.</p>':detail(step)}
    <p class="jm-key">Covered means the linked story has shipped. A separate verification stays open until its evidence is recorded. Filters never hide steps.</p>
    </section>`;
}

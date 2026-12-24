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

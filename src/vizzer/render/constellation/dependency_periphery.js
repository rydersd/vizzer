// Open prerequisite selection is deliberately data-only.  It runs before any
// canvas work, so a large graph pays for its traversal once and filters never
// alter the dependency truth it returns.
(function(global){
  function groupMap(groups){return new Map((groups||[]).map(group=>[group.id,group]));}
  function belongsTo(node,groupId,groups){
    let current=node.group||'',seen=new Set();
    while(current&&!seen.has(current)){
      if(current===groupId)return true;
      seen.add(current);current=groups.get(current)?.parent||'';
    }
    return false;
  }
  function openReason(index,nodes,edges,parentTitles){
    const node=nodes[index],questions=(node.oq||node.questions||[]).length;
    const prerequisites=parentTitles?.[index]||edges.filter(([from,to])=>to===index&&nodes[from]?.g!=='shipped')
      .map(([from])=>nodes[from]?.t||nodes[from]?.id).filter(Boolean);
    const parts=[node.st||node.g||'open'];
    if(questions)parts.push(`${questions} open owner question${questions===1?'':'s'}`);
    if(prerequisites.length)parts.push(prerequisites.length===1
      ?`open prerequisite: ${prerequisites[0]}`
      :`${prerequisites.length} open prerequisites`);
    return parts.join(' · ');
  }
  function collectOpenDependencyPeriphery(request){
    const nodes=request.nodes||[],edges=request.edges||[],roots=new Set(request.roots||[]);
    const groups=groupMap(request.groups),parents=request.parents||nodes.map(()=>[]);
    if(!request.parents)for(const [from,to] of edges)if(nodes[from]&&nodes[to])parents[to].push(from);
    const inside=index=>request.groupId
      ?belongsTo(nodes[index],request.groupId,groups)
      :Boolean(request.capability&&nodes[index].c===request.capability);
    const pulled=[],pulledSet=new Set(),visited=new Set(roots),stack=[...roots];
    while(stack.length){
      const dependent=stack.pop();
      for(const prerequisite of parents[dependent]){
        const node=nodes[prerequisite];
        if(!node)continue;
        if(!visited.has(prerequisite)){visited.add(prerequisite);stack.push(prerequisite);}
        if(node.g!=='shipped'&&!roots.has(prerequisite)&&!inside(prerequisite)&&!pulledSet.has(prerequisite)){
          pulledSet.add(prerequisite);pulled.push(prerequisite);
        }
      }
    }
    const shown=new Set([...roots,...pulledSet]);
    const shownEdges=edges.filter(([from,to])=>shown.has(from)&&shown.has(to)&&
      (pulledSet.has(from)||pulledSet.has(to)));
    return {pulled,edges:shownEdges,why:Object.fromEntries(pulled.map(index=>
      [index,openReason(index,nodes,edges,request.parentTitles)]))};
  }
  global.collectOpenDependencyPeriphery=collectOpenDependencyPeriphery;
})(globalThis);

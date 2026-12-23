// ELK graph construction is deliberately canonical (see graph_projection):
// children are sorted and every position-affecting option is emitted. Its JSON
// is therefore a stable description of a layout request.
export function layoutGraphKey(graph){
  return JSON.stringify(graph);
}

export function createLayoutCache(limit=6){
  const entries=new Map();
  const maximum=Math.max(1,Math.floor(Number(limit)||1));
  const get=graph=>{
    const key=layoutGraphKey(graph),layout=entries.get(key);
    if(!layout)return null;
    // Map insertion order gives us a small LRU without retaining a second
    // copy of potentially large ELK results.
    entries.delete(key);entries.set(key,layout);
    return layout;
  };
  const set=(graph,layout)=>{
    const key=layoutGraphKey(graph);
    entries.delete(key);entries.set(key,layout);
    while(entries.size>maximum)entries.delete(entries.keys().next().value);
    return layout;
  };
  return {get,set};
}

export function createLayoutEpoch(){
  let latest=0;
  return {
    next:()=>++latest,
    isCurrent:request=>request===latest,
    invalidate:request=>{if(request===latest)latest++;},
  };
}

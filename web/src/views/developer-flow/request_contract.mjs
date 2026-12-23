/** Preserve the legacy saved-view request bytes while the UI moves build systems. */
export function viewMutationRequest(action,expectedRevision,value,csrfToken){
  const payload=action==='upsert'
    ?{action,expectedRevision,view:value}
    :{action,expectedRevision,id:value};
  return {
    method:'POST',
    headers:{'Content-Type':'application/json','X-Vizzer-CSRF':csrfToken},
    body:JSON.stringify(payload),
  };
}

export function developerQueryUrl(endpoint,scope,filters,limit){
  const params=new URLSearchParams({scope:scope.kind,limit:String(limit)});
  if(scope.id)params.set('id',scope.id);
  if(filters.query)params.set('q',filters.query);
  if(filters.kind)params.append('kind',filters.kind);
  if(filters.status)params.append('status',filters.status);
  for(const kind of filters.relationKinds)params.append('relation',kind);
  return `${endpoint}?${params}`;
}

export function shareGuardStatus({notes,annotations,viewService,activeViewId,viewIsDirty}){
  if((notes||annotations.length)&&!viewService)
    return 'Serve Vizzer and save this view before sharing its notes or sketches';
  if((notes||annotations.length)&&!activeViewId)
    return 'Save the view before sharing its notes or sketches';
  if(activeViewId&&viewIsDirty)return 'Save the latest view changes before sharing';
  return '';
}

/** Run a request; once a newer one has begun, its result and its failure are both null. */
export async function latestOnly(sequence,request){
  const mine=++sequence.current,isLatest=()=>mine===sequence.current;
  try{const result=await request(isLatest);return isLatest()?result:null;}
  catch(error){if(isLatest())throw error;return null;}
}

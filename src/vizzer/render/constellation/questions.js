// The editor lives outside the replaceable dossier DOM so polling cannot steal its caret.
let questionEditor=null;
function sizeQuestionInput(text){
  text.style.height='auto';
  const line=parseFloat(getComputedStyle(text).lineHeight)||24;
  text.style.height=(text.scrollHeight+line*2)+'px';
}
function openQuestionEditor(id,returnTarget){
  if(questionEditor)return;
  const q=(DATA.questions||[]).find(value=>value.id===id);
  if(!q||!questionContext)return;
  const draft=testingPlanDraft(q);
  draft.kind='freeform';draft.optionId='';delete draft.planChanged;questionDrafts.set(id,draft);
  const panel=document.createElement('section');questionEditor=panel;
  panel.className='questioneditor';panel.setAttribute('aria-label','Edit owner direction');
  panel.innerHTML=`<header><button type="button" data-editor-back>← Back</button><h2>${esc(q.prompt)}</h2></header><div class="questioneditorbody"><label for="question-editor-text">Your suggestion · Markdown supported</label><textarea id="question-editor-text" maxlength="2000" spellcheck="true"></textarea><details><summary>Markdown preview</summary><div class="storymarkdown" data-editor-preview></div></details></div><footer><p class="editorhint" data-editor-status>Draft saved in this browser. Submit saves the complete question and answer to the project.</p><span data-editor-count></span><button type="button" data-editor-submit>Submit answer</button></footer>`;
  const covered=[...dossier.children].filter(child=>child.id!=='dossierresize').map(child=>[child,child.inert]);
  covered.forEach(([child])=>child.inert=true);
  const uncover=()=>covered.forEach(([child,inert])=>child.inert=inert);
  dossier.append(panel);
  const text=panel.querySelector('textarea'),preview=panel.querySelector('[data-editor-preview]'),submit=panel.querySelector('[data-editor-submit]'),back=panel.querySelector('[data-editor-back]'),status=panel.querySelector('[data-editor-status]');
  let submitting=false;
  text.value=draft.text;
  const sync=()=>{draft.text=text.value;persistQuestionDrafts();sizeQuestionInput(text);if(preview)preview.innerHTML=renderStoryMarkdown(text.value);panel.querySelector('[data-editor-count]').textContent=`${text.value.length}/2000`;submit.disabled=submitting||!text.value.trim();};
  const finish=()=>{if(submitting)return;sync();resize.disconnect();uncover();panel._markdownDispose?.();panel.remove();questionEditor=null;refreshDossier();document.getElementById(returnTarget)?.focus();};
  text.addEventListener('input',sync);back.onclick=finish;
  panel.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();finish();}});
  submit.onclick=async()=>{
    if(submitting||!text.value.trim())return;
    sync();submitting=true;submit.disabled=true;back.disabled=true;text.readOnly=true;status.textContent='Saving answer…';
    try{
      const accepted=await recordQuestionAnswers([{dataset:{questionId:id}}],
        [{questionId:id,expectedFingerprint:q.fingerprint,answer:draftAnswer(q,{...draft,text:text.value})}],
        {failure:'Answer could not be saved'});
      resize.disconnect();uncover();panel._markdownDispose?.();panel.remove();questionEditor=null;reconcileAcceptedDecisions(accepted.decisions,accepted.revision,{showFromTop:true,notes:accepted.notes});
    }catch(error){status.textContent=error.message||String(error);status.setAttribute('role','alert');submitting=false;back.disabled=false;text.readOnly=false;sync();text.focus();}
  };
  sync();text.focus();text.setSelectionRange(text.value.length,text.value.length);
  const resize=new ResizeObserver(()=>{if(text.isConnected)sizeQuestionInput(text);else resize.disconnect();});resize.observe(panel);
  void mountMarkdownSurface(panel,text);

}

let questionContext=null, questionError='', questionSubmissionError='';
// True while an answer write is in flight. It lives outside the dossier DOM
// because stepping between questions rebuilds the footer mid-write, and a
// rebuilt button must stay busy rather than offer a second submission.
let questionSubmissionPending=false;
const questionDrafts=new Map();
// Per-question notes from answer recovery: "answered elsewhere as X; your
// choice Y was not recorded", or "not recorded; provide again". Shown on the
// question's own card, because the answered card has no footer banner.
const questionNotes=new Map();
// Notes naming the owner's answer to an earlier wording, by question id, so a
// later authority read can clear the ones that no longer apply.
const supersededNoteIds=new Set();
// "Views are behind your answers since HH:MM" (quiet; footer status line).
let viewsBehindNote='', viewsBehindTimer=null;
const openCommentPanels=new Map(); // question and option -> the reader's open or closed
const draftComments=d=>{
  const out={}, comment=typeof d?.comment==='string'?d.comment:'';
  if(comment.trim())out.comment=comment;
  const comments=d&&d.comments&&typeof d.comments==='object'
    ?Object.fromEntries(Object.entries(d.comments).filter(([,value])=>typeof value==='string'&&value.trim())):{};
  if(Object.keys(comments).length)out.comments=comments;
  return out;
};
const draftHasComments=d=>Boolean(d&&((d.comment||'').trim()||
  Object.values(d.comments||{}).some(value=>String(value).trim())));
const emptyQuestionDraft=()=>({kind:'',optionId:'',text:''});
function commentPayload(q,draft){
  const out={}, comment=(draft.comment||'').trim();
  if(comment)out.comment=comment;
  const optionComments={};
  for(const option of q.options||[]){
    const text=(draft.comments?.[option.id]||'').trim();
    if(text)optionComments[option.id]=text;
  }
  if(Object.keys(optionComments).length)out.optionComments=optionComments;
  return out;
}
const COMMENTS_ONLY_TEXT='No option chosen. See my comments on the options.';
function answerFromDraft(q,draft){
  const extra=commentPayload(q,draft);
  let answer;
  if(draft.kind==='option'&&draft.optionId)answer={kind:'option',optionId:draft.optionId};
  else if(draft.kind==='freeform'&&draft.text.trim())answer={kind:'freeform',text:draft.text.trim()};
  else{answer={kind:'freeform',text:extra.comment||COMMENTS_ONLY_TEXT};delete extra.comment;}
  return Object.assign(answer,extra);
}
const questionStatusText=draft=>(draft.kind==='option'&&draft.optionId)||
  (draft.kind==='freeform'&&draft.text.trim())?'Selected · ready to answer':
  draftHasComments(draft)?'Comments only · ready to send':'Not answered';
// Owner directive 2026-08-22: a typed answer must never be lost to a reload or
// a server restart. Drafts mirror to localStorage on every edit and clear only
// when the answer is ACCEPTED by the server. Parked drafts persist the same
// way (they rehydrate as live drafts, which restores the half-written thought).
// Edited coverage, or words whose consent a changed plan withdrew, are owner
// work even while no answer is chosen.
const keepsDraft=d=>Boolean(d&&typeof d==='object'&&(d.kind||d.planEdited||d.planChanged||draftHasComments(d)));
function hydrateQuestionDraft(d){
  const draft={kind:String(d.kind||''),optionId:String(d.optionId||''),text:String(d.text||''),...draftComments(d)};
  if(d.planKey)Object.assign(draft,{planKey:String(d.planKey),
    includedCaseIds:d.includedCaseIds,planEdited:Boolean(d.planEdited)});
  if(d.planChanged)draft.planChanged=true;
  return draft;
}
const QUESTION_DRAFT_STORE='vizzer-question-drafts:'+(DATA.root||location.origin);
try{
  const stored=JSON.parse(localStorage.getItem(QUESTION_DRAFT_STORE)||'{}');
  for(const [id,d] of Object.entries(stored)){
    if(keepsDraft(d))questionDrafts.set(id,hydrateQuestionDraft(d));
  }
}catch(e){/* storage unavailable: drafts stay in-tab only */}
function persistQuestionDrafts(){
  try{
    const obj={};
    for(const [id,d] of questionDrafts)if(keepsDraft(d))obj[id]=d;
    if(typeof parkedDrafts!=='undefined')for(const [id,d] of parkedDrafts)if(keepsDraft(d)&&!obj[id])obj[id]=d;
    localStorage.setItem(QUESTION_DRAFT_STORE,JSON.stringify(obj));
  }catch(e){}
}

let discussionContext=null, discussionError='';
const discussionMessages=new Map();
const discussionProviderFrom=text=>{
  const value=String(text||'').toLowerCase();
  if(value.includes('claude'))return'claude';
  if(value.includes('codex'))return'codex';
  return'';
};
function defaultDiscussionProvider(n){
  const work=(n.aw||[]).map(index=>DATA.work[index]).filter(Boolean)
    .sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
  for(const entry of work){const provider=discussionProviderFrom(entry.agent);if(provider)return provider;}
  const streams=DATA.workstreams?.workstreams||[], sessions=DATA.workstreams?.sessions||[];
  const streamIds=new Set(streams.filter(stream=>(stream.storyIds||[]).includes(n.id)).map(stream=>stream.id));
  const relevant=sessions.filter(session=>streamIds.has(session.workstreamId))
    .sort((a,b)=>String(b.heartbeatAt||'').localeCompare(String(a.heartbeatAt||'')));
  for(const session of relevant){const provider=discussionProviderFrom(session.actor);if(provider)return provider;}
  return'codex';
}
function discussionQueuePosition(storyId){
  const queues=discussionContext?.queue?.queues||{};
  for(const provider of ['codex','claude']){
    const index=(queues[provider]||[]).indexOf(storyId);
    if(index>=0)return{provider,index};
  }
  return null;
}
const questionToken=q=>'question-'+Math.max(0,(DATA.questions||[]).indexOf(q));
// The plan itself, not the question's fingerprint: rewording a question leaves
// the owner's coverage alone.
const testingPlanKey=q=>JSON.stringify((q.testingPlan||[]).map(c=>[c.id,c.action,c.expected]));
// The draft for a question, matched to the plan on screen. A plan that was
// added, revised or removed since the draft was made withdraws the chosen
// answer (it approved other coverage) and keeps the owner's words.
function testingPlanDraft(q){
  const draft=questionDrafts.get(q.id)||emptyQuestionDraft();
  const cases=q.testingPlan||[], ids=draft.includedCaseIds;
  const current=cases.length
    ?draft.planKey===testingPlanKey(q)&&Array.isArray(ids)&&new Set(ids).size===ids.length&&ids.every(id=>cases.some(c=>c.id===id))
    :!draft.planKey;
  if(current)return draft;
  if(draft.kind||draft.planEdited||draft.text){draft.kind='';draft.optionId='';draft.planChanged=true;}
  draft.planEdited=false;delete draft.includedCaseIds;delete draft.planKey;
  if(cases.length){draft.includedCaseIds=cases.map(c=>c.id);draft.planKey=testingPlanKey(q);}
  return draft;
}
// The answer a draft records, with the included cases when there is a plan.
function draftAnswer(q,draft){
  return {...answerFromDraft(q,draft),
    ...(q.testingPlan?.length?{includedCaseIds:[...draft.includedCaseIds]}:{})};
}
function renderQuestionAttention(){
  const panel=document.getElementById('questionattention');
  if(!panel)return;
  const summary=DATA.questionAttention;
  const repaired=(DATA.questions||[]).filter(question=>question.problems?.length);
  const unlisted=DATA.unlistedQuestions||[];
  if(!summary){panel.hidden=true;panel.innerHTML='';return;}
  const shown=repaired.map(question=>`<li><code>${esc(question.id)}</code> · ${esc(question.problems.join(', '))} <button type="button" data-attention-open="${esc(question.id)}">Open</button></li>`).join('');
  const missing=unlisted.map(entry=>`<li><code>${esc(entry.id||'—')}</code>${entry.storyId?` · <code>${esc(entry.storyId)}</code>`:''}<br><strong>${esc(entry.reason||'reason not provided')}</strong>${entry.prompt?`<br>${esc(entry.prompt)}`:''}${entry.options?.length?`<br>options: ${entry.options.map(option=>esc(option.label||option.id||'—')).join('; ')}`:''}</li>`).join('');
  panel.innerHTML=`<summary>${esc(summary)}</summary><ul>${shown}${missing}</ul>`;
  panel.hidden=false;
  panel.querySelectorAll('[data-attention-open]').forEach(button=>button.addEventListener('click',()=>{
    const question=(DATA.questions||[]).find(value=>value.id===button.dataset.attentionOpen);
    if(question&&typeof showOwnerQuestion==='function')showOwnerQuestion({n:question.n,id:question.id});
  }));
}
// An unsent correction survives the dossier rebuild a background authority
// re-read causes; it is dropped once the correction is recorded.
const reviseDrafts=new Map();
// Replace a rendered decision with a later correction of the same question
// snapshot: this tab's own, or one the ledger holds that the map predates.
function adoptCorrectedDecisions(decisions){
  for(const decision of decisions||[]){
    if(!decision.supersedes)continue;
    const same=value=>(value.question?.id||value.id)===decision.question?.id&&value.fingerprint===decision.fingerprint;
    const shown=(DATA.decisions||[]).find(same);
    if(shown&&shown.revision<decision.revision)Object.assign(shown,{revision:decision.revision,
      answeredAt:decision.answeredAt,answeredBy:decision.answeredBy,kind:decision.kind,
      optionId:decision.optionId,text:decision.text,includedCaseIds:decision.includedCaseIds,supersedes:decision.supersedes,
      superseded:decision.superseded||[],comment:decision.comment||null,
      optionComments:decision.optionComments||null});
    const held=questionContext?.decisions;
    const index=(held||[]).findIndex(same);
    if(index>=0&&held[index].revision<decision.revision)held[index]=decision;
  }
}
// The recorded answer a card shows. The authority may already hold a later one;
// the owner is correcting what is on screen.
function revisionSource(id){
  const decision=(DATA.decisions||[]).slice().reverse().find(value=>(value.question?.id||value.id)===id);
  return{decision,question:decision?.question||decision};
}
// Submit a correction for an answered question. The revision and fingerprint
// are the ones the card was rendered with; the server refuses a stale pair.
async function submitRevision(id,shownRevision,shownFingerprint){
  const {decision,question}=revisionSource(id),draft=reviseDrafts.get(id)||decision;
  const say=text=>{revisionStatuses.set(id,text);refreshDossier();};
  if(!draft?.kind)return say('Choose an answer first.');
  const comment=String(draft.comment||'').trim();
  const optionComments=Object.fromEntries(Object.entries(draft.comments||draft.optionComments||{})
    .filter(([,value])=>String(value).trim()).map(([key,value])=>[key,String(value).trim()]));
  const hasComments=Boolean(comment||Object.keys(optionComments).length);
  if(draft.kind==='freeform'&&!String(draft.text||'').trim()&&!hasComments)
    return say('Write your suggestion or a comment first.');
  if(!questionContext)return say('Answer authority is still loading.');
  if(!decision||!question)return say('The answer on screen is no longer available.');
  revisionPending.add(id);say('Recording correction…');
  try{
    const answer=draft.kind==='freeform'
      ?{kind:'freeform',text:String(draft.text||'').trim()||(comment||COMMENTS_ONLY_TEXT)}
      :{kind:'option',optionId:draft.optionId};
    if(comment&&!(draft.kind==='freeform'&&!String(draft.text||'').trim()))answer.comment=comment;
    if(Object.keys(optionComments).length)answer.optionComments=optionComments;
    if(question.testingPlan?.length)answer.includedCaseIds=[...(draft.includedCaseIds||[])];
    const response=await fetch(`/api/questions/${encodeURIComponent(id)}/revise`,{method:'POST',
      headers:{'Content-Type':'application/json','X-Vizzer-CSRF':questionContext.csrfToken},
      body:JSON.stringify({expectedRevision:questionContext.revision,expectedFingerprint:shownFingerprint,
        supersedes:Number(shownRevision),answer})});
    const body=await response.json();
    if(!response.ok){revisionPending.delete(id);return say(body.error||'The correction was not recorded.');}
    questionContext.revision=body.revision;reviseDrafts.delete(id);revisionStatuses.delete(id);
    adoptCorrectedDecisions([body.decision]);revisionPending.delete(id);refreshDossier();
  }catch(error){revisionPending.delete(id);say(String(error.message||error));}
}
function keepRevisionDraft(id,patch){
  const {decision}=revisionSource(id);if(!decision)return;
  const current=reviseDrafts.get(id)||{kind:decision.kind||'',optionId:decision.optionId||'',
    text:decision.kind==='freeform'?decision.text||'':'',comment:decision.comment||'',
    comments:{...(decision.optionComments||{})},includedCaseIds:[...(decision.includedCaseIds||[])]};
  if(patch.choice!==undefined){
    current.kind=patch.choice==='__freeform'?'freeform':patch.choice?'option':'';
    current.optionId=patch.choice==='__freeform'?'':patch.choice;
  }
  if(patch.text!==undefined){current.text=patch.text;current.kind='freeform';current.optionId='';}
  if(patch.comment!==undefined)current.comment=patch.comment;
  if(patch.includedCaseIds!==undefined)current.includedCaseIds=[...patch.includedCaseIds];
  if(patch.optionId!==undefined){current.comments=current.comments||{};current.comments[patch.optionId]=patch.value||'';}
  reviseDrafts.set(id,current);revisionStatuses.delete(id);refreshDossier();
}
async function preflightQuestionAuthority(forms){
  const response=await fetch('/api/questions',{cache:'no-store'});
  const body=await response.json();
  if(!response.ok)throw new Error(body.error||'question authority unavailable');
  if(body.renderId!==RENDER_ID)throw new Error(
    `Vizzer version mismatch (page ${RENDER_ID||'unknown'}, server ${body.renderId||'unknown'}). Reload this page before answering.`);
  const liveQuestions=new Map((body.questions||[]).map(question=>[question.id,question]));
  for(const form of forms){
    const rendered=(DATA.questions||[]).find(question=>question.id===form.dataset.questionId);
    const live=liveQuestions.get(form.dataset.questionId);
    if(!rendered||!live)throw new Error(
      'Question authority changed while this page was open. Reload before answering.');
    if(live.fingerprint!==rendered.fingerprint)throw new Error(
      `Question ${rendered.id} changed while this page was open. Reload before answering.`);
  }
  // A same-version restart rotates the CSRF token. Refreshing the complete
  // authority also advances an unrelated ledger revision without discarding
  // any local draft; the exact questions/fingerprints above remain the CAS.
  questionContext=body;questionError='';
}
async function preflightDiscussionAuthority(){
  const [questionResponse,discussionResponse]=await Promise.all([
    fetch('/api/questions',{cache:'no-store'}),fetch('/api/discussions',{cache:'no-store'}),
  ]);
  const questionBody=await questionResponse.json(), discussionBody=await discussionResponse.json();
  if(!questionResponse.ok)throw new Error(questionBody.error||'question authority unavailable');
  if(!discussionResponse.ok)throw new Error(discussionBody.error||'discussion queue unavailable');
  if(questionBody.renderId!==RENDER_ID||discussionBody.renderId!==RENDER_ID)throw new Error(
    `Vizzer version mismatch (page ${RENDER_ID||'unknown'}, server ${questionBody.renderId||discussionBody.renderId||'unknown'}). Reload before queuing discussion.`);
  questionContext=questionBody;discussionContext=discussionBody;discussionError='';
  return questionBody;
}
// POST the answers and return {decisions, revision, notes}. A slow write can
// outlive the browser's connection (the serve records the answer, then its
// reply hits a closed socket, or the browser gives up while the server is
// still writing), and a retry is then refused as a stale revision. Neither
// means the answer failed, so on ANY failure the durable ledger decides:
// re-read /api/questions and adopt whatever was recorded after this attempt
// began. With no HTTP response at all the server may still be writing, so keep
// re-reading (every pollMs, up to pollLimitMs) until the answers appear or the
// ledger moves on without them. An HTTP error is final: one read. Only when
// nothing was recorded does the original error propagate.
async function recordQuestionAnswers(forms,answers,{onStatus=()=>{},failure='answers failed',pollMs=2000,pollLimitMs=60000}={}){
  let expectedRevision=questionContext?.revision??-1, noResponse=false;
  try{
    await preflightQuestionAuthority(forms);
    onStatus('Recording owner decisions…');
    expectedRevision=questionContext.revision;
    let response;
    try{
      response=await fetch('/api/questions/answers',{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':questionContext.csrfToken},body:JSON.stringify({expectedRevision,answers})});
    }catch(error){noResponse=true;throw error;}
    const body=await response.json();if(!response.ok)throw new Error(body.error||failure);
    return {decisions:body.decisions,revision:body.revision,notes:new Map()};
  }catch(error){
    onStatus('Checking whether the answers were recorded…');
    const recovered=await recoverRecordedAnswers(answers,expectedRevision,
      noResponse?{pollMs,pollLimitMs}:{pollMs,pollLimitMs:0});
    if(recovered)return recovered;
    throw error;
  }
}
// Re-read the answer authority until every submitted question has a decision
// recorded after `expectedRevision`, the ledger has moved past it without them
// (another writer went first, so this all-or-nothing batch was refused), or the
// time limit passes. Returns {decisions, revision, notes} for whatever WAS
// recorded (durable truth wins), or null when nothing was.
async function recoverRecordedAnswers(answers,expectedRevision,{pollMs=2000,pollLimitMs=0}={}){
  const deadline=Date.now()+pollLimitMs;
  let result=null;
  for(;;){
    const body=await readQuestionAuthority();
    if(body){
      result=recordedAnswerResult(answers,expectedRevision,body);
      if(result.decisions.length===answers.length||body.revision>expectedRevision)break;
    }
    if(Date.now()+pollMs>deadline)break;
    await new Promise(resolve=>setTimeout(resolve,pollMs));
  }
  if(!result?.decisions.length)return null;
  // The failed exchange may have predated a serve restart: adopt the live
  // CSRF token so the next write from this tab is not refused.
  if(questionContext&&result.csrfToken)questionContext.csrfToken=result.csrfToken;
  return result;
}
async function readQuestionAuthority(){
  try{
    const response=await fetch('/api/questions',{cache:'no-store'});
    return response.ok?await response.json():null;
  }catch(_error){return null;}
}
const answerChoiceText=(questionId,answer)=>{
  const q=(DATA.questions||[]).find(value=>value.id===questionId);
  const choice=answer.kind==='option'
    ?q?.options?.find(option=>option.id===answer.optionId)?.label||answer.optionId||''
    :(answer.text||'').trim();
  return q?.testingPlan?.length?`${choice} · cases: ${(answer.includedCaseIds||[]).join(', ')||'none'}`:choice;
};
// Pure: split the authority's decisions for the submitted answers. Only a
// decision recorded AFTER expectedRevision counts (an older decision for the
// same id belongs to a previous version of the question). A decision that is
// not what this tab submitted (another window, or a revised question) is still
// the truth, but gets a plain note naming both choices, and keeps the draft.
function recordedAnswerResult(answers,expectedRevision,body){
  const recordedById=new Map();
  for(const decision of body.decisions||[]){
    const id=decision?.question?.id;
    if((decision?.revision??0)>expectedRevision&&answers.some(answer=>answer.questionId===id))
      recordedById.set(id,decision); // latest wins
  }
  const decisions=[], notes=new Map();
  for(const answer of answers){
    const decision=recordedById.get(answer.questionId);
    if(!decision){
      notes.set(answer.questionId,'Not recorded: another window answered first. Choose again and provide it.');
      continue;
    }
    decisions.push(decision);
    const submitted=answer.answer;
    const same=decision.fingerprint===answer.expectedFingerprint&&decision.kind===submitted.kind&&
      (submitted.kind==='option'?decision.optionId===submitted.optionId
        :(decision.text||'').trim()===(submitted.text||'').trim())&&
      JSON.stringify(decision.includedCaseIds||[])===JSON.stringify(submitted.includedCaseIds||[])&&
      (decision.comment||'')===(submitted.comment||'')&&
      JSON.stringify(decision.optionComments||{})===JSON.stringify(submitted.optionComments||{});
    if(!same)notes.set(answer.questionId,
      `Answered in another window as “${answerChoiceText(answer.questionId,decision)}”. Your choice “${answerChoiceText(answer.questionId,submitted)}” was not recorded.`);
  }
  return {decisions,revision:body.revision,notes,csrfToken:body.csrfToken};
}
// Adopt a fresh /api/questions read: on page load, and every 30 s while the
// views are behind. The embedded map can predate answers the ledger already
// holds (a refresh still running, or one that failed), and answering such a
// question again only loops on "Reload before answering". So decisions the map
// has not caught up with are applied here exactly as a local answer would be,
// without moving the owner's place.
function adoptQuestionAuthority(body,{now=Date.now()}={}){
  questionContext=body;
  adoptCorrectedDecisions(body.decisions);
  const keyOf=decision=>`${decision.question?.id}@${decision.fingerprint}`;
  const known=new Set((DATA.decisions||[]).map(decision=>`${decision.id}@${decision.fingerprint}`));
  const missing=(body.decisions||[]).filter(decision=>{
    const q=(DATA.questions||[]).find(value=>value.id===decision.question?.id);
    if(!q||q.fingerprint!==decision.fingerprint||known.has(keyOf(decision)))return false;
    return (DATA.nodes[q.n]?.oq||[]).includes(DATA.questions.indexOf(q));
  });
  for(const id of supersededNoteIds)questionNotes.delete(id);
  supersededNoteIds.clear();
  for(const earlier of body.supersededAnswers||[]){
    if(questionNotes.has(earlier.questionId))continue; // a recovery note is newer
    questionNotes.set(earlier.questionId,
      `You answered an earlier wording on ${String(earlier.answeredAt||'').slice(0,10)}: “${earlier.choice}”. The question changed since; answer again.`);
    supersededNoteIds.add(earlier.questionId);
  }
  viewsBehindNote=viewsBehindText(body,now);
  clearTimeout(viewsBehindTimer);viewsBehindTimer=null;
  if(body.viewsBehind)scheduleAuthorityRecheck(30000);
  if(missing.length)reconcileAcceptedDecisions(missing,body.revision);
  else refreshDossier();
}
// Re-read the authority while the views are behind. A failed read (a serve
// restart, a network blip) re-arms with doubling delay, up to 5 minutes, so
// the footer note never goes stale; a good read goes back through adopt.
function scheduleAuthorityRecheck(delay){
  viewsBehindTimer=setTimeout(async()=>{
    const next=await readQuestionAuthority();
    if(next&&next.renderId===RENDER_ID)adoptQuestionAuthority(next);
    else scheduleAuthorityRecheck(Math.min(delay*2,300000));
  },delay);
  viewsBehindTimer?.unref?.();
}
// Pure: the quiet footer note while the views lag the ledger. Silent during
// the normal refresh window (under a minute); a failed refresh is named at once.
function viewsBehindText(body,now=Date.now()){
  if(!body?.viewsBehind)return '';
  const since=Date.parse(body.viewsBehindSince||'')||now, failure=body.refreshFailure;
  if(!failure&&now-since<60000)return '';
  const at=new Date(since), pad=value=>String(value).padStart(2,'0');
  const when=`${pad(at.getHours())}:${pad(at.getMinutes())}`;
  if(!failure)return `Views are behind your answers since ${when}.`;
  // First line only, without a trailing quoted file path (the serve log has it).
  const reason=String(failure.error||'unknown error').split('\n')[0]
    .replace(/:\s*'[^']*'\s*$/,'').replace(/[.\s]+$/,'');
  return `Views are behind your answers since ${when} — refresh failed: ${reason}. Retrying.`;
}
function reconcileAcceptedDecisions(decisions,revision,{showFromTop=false,notes=new Map()}={}){
  questionSubmissionError='';
  // Answering from the question navigator moves on to the next open question.
  const navigatorBefore=showFromTop&&typeof questionNavigatorState==='function'?questionNavigatorState():null;
  for(const [id,note] of notes)questionNotes.set(id,note);
  for(const decision of decisions||[]){
    const snapshot=decision.question||{};
    // A decision recorded differently from this tab's choice keeps the draft,
    // so the choice that was not recorded is not lost with it.
    if(!notes.has(snapshot.id)){
      questionNotes.delete(snapshot.id);
      questionDrafts.delete(snapshot.id);persistQuestionDrafts();
    }
    const q=(DATA.questions||[]).find(value=>value.id===snapshot.id);
    if(!q)continue;
    const node=DATA.nodes[q.n], questionIndex=DATA.questions.indexOf(q);
    node.oq=(node.oq||[]).filter(value=>value!==questionIndex);
    const accepted={...q,fingerprint:decision.fingerprint,revision:decision.revision,
      answeredAt:decision.answeredAt,answeredBy:decision.answeredBy,kind:decision.kind,
      optionId:decision.optionId,text:decision.text,includedCaseIds:decision.includedCaseIds,
      ...(decision.comment?{comment:decision.comment}:{}),
      ...(decision.optionComments?{optionComments:decision.optionComments}:{}),
      ...(decision.supersedes?{supersedes:decision.supersedes,superseded:decision.superseded||[]}:{})};
    const decisionIndex=DATA.decisions.push(accepted)-1;
    node.od=[...(node.od||[]),decisionIndex];
    const questionLane=DATA.assessment?.portfolio?.questions;
    if(Array.isArray(questionLane))DATA.assessment.portfolio.questions=questionLane.filter(id=>id!==node.id);
  }
  questionContext.revision=revision;
  questionContext.questions=(questionContext.questions||[]).filter(question=>
    !decisions.some(decision=>decision.question?.id===question.id));
  const recorded=new Set((questionContext.decisions||[]).map(value=>`${value.question?.id}@${value.fingerprint}`));
  questionContext.decisions=[...(questionContext.decisions||[]),
    ...(decisions||[]).filter(value=>!recorded.has(`${value.question?.id}@${value.fingerprint}`))];
  updateViewStatus();
  // Draft edits and failures preserve the exact scroll position. Once the
  // Story update succeeds, rebuild the complete dossier from its top instead
  // of preserving a now-invalid question-form scroll extent and spacer.
  // Move on once the shown question is answered: by the footer (the whole
  // Story) or by the editor (that one question).
  const moveOn=navigatorBefore&&(decisions||[]).some(decision=>decision.question?.id===navigatorBefore.current.id)
    ?nextOpenQuestionAfter(navigatorBefore):null;
  if(moveOn){showOwnerQuestion(moveOn);focusOwnerQuestionCard(moveOn.id);}
  else if(showFromTop&&sel>=0){
    // Still answering this Story: its first open card; nothing left: the
    // panel's close button, so focus never falls to the page.
    openNode(sel);
    if(!focusOwnerQuestionCard(ownerQuestions(sel)[0]?.id))document.getElementById('close')?.focus?.();
  }else refreshDossier();
}

// Owner revisions are review candidates, with exact source identity and durable diffs.
async function openStoryEditor(n){
  if(questionEditor)return;
  const panel=document.createElement('section');questionEditor=panel;
  panel.className='questioneditor';panel.setAttribute('aria-label','Edit story for review');
  const covered=[...dossier.children].filter(child=>child.id!=='dossierresize').map(child=>[child,child.inert]);
  covered.forEach(([child])=>child.inert=true);dossier.append(panel);
  panel.innerHTML=`<header><button type="button" data-edit-back>← Back</button><h2>${esc(n.t)}</h2></header><div class="questioneditorbody"><label for="story-editor-text">Story · Markdown</label><textarea id="story-editor-text" disabled></textarea><details><summary>Markdown preview</summary><div class="storymd" data-edit-preview></div></details></div><footer><p class="editorhint" role="status" data-edit-status>Loading story…</p><button type="button" data-edit-save disabled>Save for review</button></footer>`;
  const text=panel.querySelector('textarea'),status=panel.querySelector('[data-edit-status]'),save=panel.querySelector('[data-edit-save]'),back=panel.querySelector('[data-edit-back]');
  const key=`vizzer-story-draft:${DATA.root||location.origin}:${n.id}`;
  let state=null,busy=false,finished=false;
  const persist=()=>{if(state)try{localStorage.setItem(key,JSON.stringify({text:text.value,sourceHash:state.sourceHash,revision:state.revision}));}catch(_){}};
  const sync=()=>{persist();sizeQuestionInput(text);if(panel.querySelector('[data-edit-preview]'))panel.querySelector('[data-edit-preview]').innerHTML=renderStoryMarkdown(text.value);save.disabled=busy||!state||!text.value.trim();};
  const resize=new ResizeObserver(()=>{if(text.isConnected)sizeQuestionInput(text);});resize.observe(panel);
  const finish=()=>{if(busy)return;finished=true;persist();resize.disconnect();covered.forEach(([child,inert])=>child.inert=inert);panel._markdownDispose?.();panel.remove();questionEditor=null;refreshDossier();dbody.querySelector('[data-edit-story]')?.focus();};
  back.onclick=finish;panel.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();finish();}});text.addEventListener('input',sync);
  try{
    const response=await fetch('/api/story-edits/'+encodeURIComponent(n.id),{cache:'no-store'});
    const body=await response.json();if(!response.ok)throw new Error(body.error||'Could not load story');if(finished)return;
    state=body;text.value=state.latest?.edited??state.source;
    let draft=null;try{draft=JSON.parse(localStorage.getItem(key)||'null');}catch(_){}
    if(draft&&typeof draft.text==='string'){text.value=draft.text;state.sourceHash=draft.sourceHash;state.revision=draft.revision;}
    text.disabled=false;status.textContent=state.latest?`Revision ${body.revision} pending review. Editing opens the latest submitted text.`:'Your changes will be saved with the original story and an exact diff for review.';
    sync();text.focus();void mountMarkdownSurface(panel,text);
  }catch(error){if(!finished){status.textContent=error.message||String(error);status.setAttribute('role','alert');}}
  save.onclick=async()=>{
    if(!state||busy)return;persist();busy=true;save.disabled=true;back.disabled=true;text.readOnly=true;status.textContent='Saving revision…';
    try{
      const authority=await fetch('/api/story-edits/'+encodeURIComponent(n.id),{cache:'no-store'});
      const current=await authority.json();if(!authority.ok)throw new Error(current.error||'Story authority unavailable');
      const response=await fetch('/api/story-edits',{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':current.csrfToken},body:JSON.stringify({storyId:n.id,expectedSourceHash:state.sourceHash,expectedRevision:state.revision,text:text.value})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not save revision');
      state.revision=result.revision;try{localStorage.removeItem(key);}catch(_){}
      status.textContent=`Revision ${result.revision} saved · pending review. You can continue editing or go Back.`;
      // Future edits continue from this submitted revision; keep the source hash for CAS.
      busy=false;back.disabled=false;text.readOnly=false;save.disabled=true;
    }catch(error){busy=false;back.disabled=false;text.readOnly=false;save.disabled=false;status.textContent=error.message||String(error);status.setAttribute('role','alert');text.focus();}
  };
}

// One editing surface: formatted Markdown by default, explicit source mode.
async function mountMarkdownSurface(panel,text){
  const body=panel.querySelector('.questioneditorbody');
  body.querySelector('details')?.remove();
  const controls=document.createElement('div');controls.className='markdownmode';
  controls.innerHTML='<button type="button" data-markdown-mode>Markdown source</button><span role="status" data-markdown-note></span>';
  const host=document.createElement('div');host.className='markdownsurface';
  text.before(controls,host);
  const mode=controls.querySelector('button'),note=controls.querySelector('span');
  let editor=null,source=false,disposed=false,initializing=false;
  const onChange=value=>{text.value=value;text.dispatchEvent(new Event('input',{bubbles:true}));};
  const destroy=()=>{const old=editor;editor=null;if(old)void old.destroy();host.replaceChildren();};
  const showSource=()=>{source=true;mode.textContent='Formatted editor';host.hidden=true;text.hidden=false;sizeQuestionInput(text);text.focus();};
  const showRich=async()=>{
    if(initializing||disposed)return;initializing=true;mode.disabled=true;note.textContent='Loading editor…';
    try{
      if(!window.VizzerMarkdownEditor)throw new Error('Formatted editor unavailable; your Markdown remains editable in source mode.');
      if(/^\s*<(?:details|summary|table|div)\b/im.test(text.value))throw new Error('Raw HTML blocks use source mode to preserve them exactly.');
      destroy();host.hidden=false;text.hidden=true;
      const before=text.value;editor=await window.VizzerMarkdownEditor.mount(host,before,onChange);
      if(disposed){destroy();return;}
      const metadata=value=>(value.match(/^> (?:Status|Release|Deps|Tags):.*$/gm)||[]).join('\n');
      if(metadata(before)!==metadata(editor.normalized))throw new Error('Story metadata requires source mode to preserve its exact headers.');
      source=false;mode.textContent='Markdown source';note.textContent='';editor.setReadonly(text.readOnly||text.disabled);editor.focus();
    }catch(error){destroy();showSource();note.textContent=error.message||String(error);}
    finally{initializing=false;mode.disabled=false;}
  };
  mode.onclick=()=>{if(source){void showRich();}else{if(editor)onChange(editor.getMarkdown());destroy();showSource();}};
  const readonly=new MutationObserver(()=>editor?.setReadonly(text.readOnly||text.disabled));readonly.observe(text,{attributes:true,attributeFilter:['readonly','disabled']});
  panel._markdownDispose=()=>{disposed=true;readonly.disconnect();destroy();};
  await showRich();
}

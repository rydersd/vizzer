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
const questionNoteMarkup=id=>questionNotes.has(id)
  ?`<p class="questionnote" role="status" data-question-note>${esc(questionNotes.get(id))}</p>`:'';
const openCommentPanels=new Set();
const FEEDBACK_ICON='<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false"><path d="M2.5 3h11v7.5H8l-3.5 2.5v-2.5h-2z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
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
const feedbackButton=(panelId,label,text,open,attr)=>
  `<button type="button" class="questionfeedback${String(text||'').trim()?' has-comment':''}" ${attr} aria-controls="${panelId}" aria-expanded="${open?'true':'false'}" aria-label="${esc(label)}" title="${esc(label)}">${FEEDBACK_ICON}</button>`;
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
function storyDiscussionActions(n,questions){
  const provider=defaultDiscussionProvider(n), queued=discussionQueuePosition(n.id);
  const message=discussionMessages.get(n.id)||discussionError||(
    queued?`Queued #${queued.index+1} · ${queued.provider}`:
    !SERVED?'Read-only file · run vizzer serve to queue discussion':
    !discussionContext?'Loading discussion queue…':`Default · ${provider} (last relevant touch)`
  );
  const answerButton=questions.length
    ?`<button type="button" data-question-submit disabled>Provide ${questions.length===1?'answer':questions.length+' answers'}</button>`:'';
  return `<div class="questionqueuefooter" data-story-actions${questions.length?' data-question-queue':''}>
    <div class="actionstatus">${questions.length?`<span data-question-queue-status>0 of ${questions.length} ready</span>`:''}<span data-discussion-status>${esc(message)}</span>${viewsBehindNote?`<span class="viewsbehind" role="status" data-views-behind>${esc(viewsBehindNote)}</span>`:''}</div>
    <div class="dossieractions">${answerButton}<div class="chatsplit" data-chat-split>
      <button type="button" data-chat-primary data-provider="${provider}" ${discussionContext?'':'disabled'}>Chat · ${provider==='claude'?'Claude':'Codex'}</button>
      <button type="button" data-chat-overflow aria-label="Choose discussion provider" aria-expanded="false" ${discussionContext?'':'disabled'}>…</button>
      <div class="chatmenu" data-chat-menu hidden><button type="button" data-chat-provider="codex">Codex</button><button type="button" data-chat-provider="claude">Claude</button></div>
    </div></div></div>`;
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
// The cases ticked inside a card; nothing at all when it shows no plan.
const checkedPlanCases=root=>root.querySelector('[data-plan-case]')
  ?{includedCaseIds:[...root.querySelectorAll('[data-plan-case]')].filter(input=>input.checked).map(input=>input.value)}:{};
function testingPlanMarkup(q,selected,disabled=true){
  if(!q.testingPlan?.length)return '';
  return `<section class="testingplan" aria-label="Testing plan"><strong>Testing plan</strong>
    <p>Checked cases are included in the plan. This does not record that a test ran or passed.</p>
    ${q.testingPlan.map(c=>`<label><input type="checkbox" data-plan-case value="${esc(c.id)}"${(selected||[]).includes(c.id)?' checked':''}${disabled?' disabled':''}><span>${esc(c.action)}<small>Expected: ${esc(c.expected)}</small></span></label>`).join('')}</section>`;
}
function questionProblemMarkup(q){
  return q.problems?.length?`<p class="questionproblem" role="note"><strong>needs attention</strong> · ${q.problems.map(esc).join(', ')}</p>`:'';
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
function questionCard(q){
  const token=questionToken(q), draft=testingPlanDraft(q);
  const writable=Boolean(SERVED&&questionContext&&!questionError);
  const controlsDisabled=writable?'':' disabled';
  const options=q.options.map((option,index)=>{
    const id=`${token}-option-${index}`, recommended=option.id===q.recommendation.optionId;
    const panelId=`${token}-oc-${index}`, comment=draft.comments?.[option.id]||'';
    const open=Boolean(comment.trim())||openCommentPanels.has(`${q.id}\u0000${option.id}`);
    return `<div class="questionoptionrow"><input class="questionradio" type="radio" id="${id}" name="${token}-answer" value="${esc(option.id)}" data-question-option ${draft.kind==='option'&&draft.optionId===option.id?'checked':''}${controlsDisabled}>
      <label class="questionoption" for="${id}"><b>${esc(option.label)}${recommended?' <em>recommended</em>':''}</b><span>${esc(option.tradeoff)}</span></label>
      ${feedbackButton(panelId,`Comment on “${option.label}”`,comment,open,`data-option-feedback="${esc(option.id)}"`)}
      <div class="questionfeedbackpanel" id="${panelId}" ${open?'':'hidden'}><label for="${panelId}-text">Your comment on “${esc(option.label)}”</label><textarea id="${panelId}-text" maxlength="2000" data-option-comment="${esc(option.id)}"${controlsDisabled}>${esc(comment)}</textarea></div></div>`;
  }).join('');
  const questionPanelId=`${token}-qc`;
  const questionCommentOpen=Boolean((draft.comment||'').trim())||openCommentPanels.has(`${q.id}\u0000`);
  const customId=`${token}-custom`, custom=draft.kind==='freeform';
  const evidence=q.evidence.map(value=>`<code>${esc(value)}</code>`).join('<br>');
  const ready=(draft.kind==='option'&&draft.optionId)||(custom&&draft.text.trim())||draftHasComments(draft);
  const status=!SERVED?'Read-only file · run vizzer serve to answer':questionError?esc(questionError):!questionContext?'Loading answer authority…':questionStatusText(draft);
  return `<form class="questioncard" data-question-id="${esc(q.id)}">${typeof questionStoryLinkMarkup==='function'?questionStoryLinkMarkup(q):''}<fieldset${controlsDisabled}><legend><strong>decision required · ${esc(q.owner)}</strong><span class="questiontitle"><h3>${esc(q.prompt)}</h3>${feedbackButton(questionPanelId,'Comment on the question',draft.comment,questionCommentOpen,'data-question-feedback')}</span></legend>
    <div class="questionfeedbackpanel" id="${questionPanelId}" ${questionCommentOpen?'':'hidden'}><label for="${questionPanelId}-text">Your comment on the question</label><textarea id="${questionPanelId}-text" maxlength="2000" data-question-comment${controlsDisabled}>${esc(draft.comment||'')}</textarea></div>${questionNoteMarkup(q.id)}
    ${questionProblemMarkup(q)}
    ${draft.planChanged?'<p class="questionnote" role="alert">The testing plan changed. Review the current cases and choose your answer again.</p>':''}${testingPlanMarkup(q,draft.includedCaseIds,!writable)}
    <div class="questionoptions">${options}<div><input class="questionradio" type="radio" id="${customId}" name="${token}-answer" value="__freeform" data-question-custom ${custom?'checked':''}${controlsDisabled}>
      <label class="questionoption" for="${customId}"><b>Suggest something else</b><span>Record a different owner direction in your own words.</span></label></div></div>
    <div class="questioncustom" ${custom?'':'hidden'}><button type="button" data-question-edit>Edit in Markdown panel</button><label for="${token}-text">Your suggestion · Markdown supported</label><textarea id="${token}-text" maxlength="2000" data-question-text ${custom&&writable?'':'disabled'}>${esc(draft.text)}</textarea></div>
    <div class="recommendation">recommended · ${esc(q.options.find(option=>option.id===q.recommendation.optionId)?.label||q.recommendation.optionId)} — ${esc(q.recommendation.rationale)}</div>
    <small>falsifier · ${esc(q.falsifier)}<br>evidence<br>${evidence}</small>
    <div class="questionstatus${ready?' ready':''}" aria-live="polite">${status}</div></fieldset></form>`;
}
// A corrected answer shows only the operative answer; the superseded ones sit
// behind a disclosure whose summary carries their count.
function supersededAnswersMarkup(decision){
  const earlier=decision.superseded||[];
  if(!earlier.length)return '';
  return `<details class="supersededanswers"><summary>superseded answers · ${earlier.length}</summary>${earlier.map(value=>
    `<div class="supersededanswer">r${esc(value.revision)} · ${esc(value.choice||'')} <small>recorded ${esc(value.answeredAt||'')} · ${esc(value.answeredBy||'owner')}</small></div>`).join('')}</details>`;
}
function decisionCommentsMarkup(q,decision){
  const rows=[];
  if(decision.comment)rows.push(`<li><b>On the question</b> · ${esc(decision.comment)}</li>`);
  for(const [optionId,text] of Object.entries(decision.optionComments||{}))
    rows.push(`<li><b>On ${esc(q.options?.find(option=>option.id===optionId)?.label||optionId)}</b> · ${esc(text)}</li>`);
  return rows.length?`<ul class="ownercomments" aria-label="Owner comments">${rows.join('')}</ul>`:'';
}
// An unsent correction survives the dossier rebuild a background authority
// re-read causes; it is dropped once the correction is recorded.
const reviseDrafts=new Map();
// The revise control: the same option / "suggest something else" choice as an
// original answer, posted to the served revise route (same CSRF + revision CAS).
function reviseControlMarkup(decision,q){
  if(!SERVED)return '';
  const draft=reviseDrafts.get(q.id),shown=draft||decision;
  const token=`revise-${String(q.id).replace(/[^a-z0-9]+/gi,'-')}`;
  const options=(q.options||[]).map(option=>`<label><input type="radio" name="${token}" value="${esc(option.id)}"${shown.kind==='option'&&shown.optionId===option.id?' checked':''}> ${esc(option.label)}</label>`).join('<br>');
  const comments=shown.comments||shown.optionComments||{};
  return `<details class="reviseanswer" data-revise-question="${esc(q.id)}" data-revise-revision="${esc(decision.revision||1)}" data-revise-fingerprint="${esc(decision.fingerprint||'')}"${draft?' open':''}>
    <summary>revise answer${(decision.superseded||[]).length?` · ${decision.superseded.length} superseded`:''}</summary>
    <div>${options}<br><label><input type="radio" name="${token}" value="__freeform"${shown.kind==='freeform'?' checked':''}> Suggest something else</label>
    ${testingPlanMarkup(q,shown.includedCaseIds,false)}
    <textarea maxlength="2000" data-revise-text aria-label="Your corrected suggestion">${esc(draft?draft.text:decision.kind==='freeform'?decision.text||'':'')}</textarea>
    <label>Comment on the question<textarea maxlength="2000" data-revise-comment>${esc(shown.comment||'')}</textarea></label>
    ${(q.options||[]).map(option=>`<label>Comment on ${esc(option.label)}<textarea maxlength="2000" data-revise-option-comment="${esc(option.id)}">${esc(comments[option.id]||'')}</textarea></label>`).join('')}
    <button type="button" data-revise-submit>Record correction</button> <span class="revisestatus" aria-live="polite"></span></div></details>`;
}
function decisionCard(decision){
  const q=decision.question||decision;
  const chosen=decision.kind==='option'
    ?q.options?.find(option=>option.id===decision.optionId)?.label||decision.optionId
    :decision.text;
  return `<div class="questioncard answered"><strong>answered · ${esc(decision.answeredBy||q.owner||'owner')}${decision.supersedes?' · corrected':''}</strong><h3>${esc(q.prompt)}</h3>
    <div class="acceptedanswer">${decision.kind==='option'?'accepted option · '+esc(chosen||''):'<div class="storymarkdown">'+renderStoryMarkdown(chosen||'')+'</div>'}</div>
    ${decisionCommentsMarkup(q,decision)}
    ${supersededAnswersMarkup(decision)}
    ${questionNoteMarkup(q.id)}
    ${testingPlanMarkup(q,decision.includedCaseIds)}
    <small>recorded ${esc(decision.answeredAt||'')} · decision r${esc(decision.revision||1)} · fingerprint <code>${esc((decision.fingerprint||'').slice(0,12))}</code></small>
    ${reviseControlMarkup(decision,q)}</div>`;
}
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
// Submit a correction for an answered question. The revision and fingerprint
// are the ones the card was rendered with; the server refuses a stale pair.
function collectOptionComments(root,selector,attribute,datasetKey,{trim=true}={}){
  const comments={};
  for(const area of root.querySelectorAll?.(selector)||[]){
    const optionId=area.dataset?.[datasetKey]??area.getAttribute?.(attribute);
    const value=typeof area.value==='string'?area.value:'';
    if(typeof optionId==='string'&&optionId&&value.trim())comments[optionId]=trim?value.trim():value;
  }
  return comments;
}
async function submitRevision(details){
  const status=details.querySelector('.revisestatus');
  const say=text=>{if(status)status.textContent=text;};
  const picked=details.querySelector('input[type=radio]:checked');
  if(!picked)return say('Choose an answer first.');
  const freeform=picked.value==='__freeform';
  const text=details.querySelector('[data-revise-text]')?.value||'';
  const comment=details.querySelector('[data-revise-comment]')?.value.trim()||'';
  const optionComments=collectOptionComments(details,'[data-revise-option-comment]',
    'data-revise-option-comment','reviseOptionComment');
  const hasComments=Boolean(comment||Object.keys(optionComments).length);
  if(freeform&&!text.trim()&&!hasComments)return say('Write your suggestion or a comment first.');
  if(!questionContext)return say('Answer authority is still loading.');
  const id=details.dataset.reviseQuestion;
  say('Recording correction…');
  try{
    const response=await fetch(`/api/questions/${encodeURIComponent(id)}/revise`,{method:'POST',
      headers:{'Content-Type':'application/json','X-Vizzer-CSRF':questionContext.csrfToken},
      body:JSON.stringify({expectedRevision:questionContext.revision,
        expectedFingerprint:details.dataset.reviseFingerprint,
        supersedes:Number(details.dataset.reviseRevision),
        answer:{...(freeform?{kind:'freeform',text:text.trim()||(comment||COMMENTS_ONLY_TEXT)}:{kind:'option',optionId:picked.value}),
          ...(comment&&!(freeform&&!text.trim())?{comment}:{}),
          ...(Object.keys(optionComments).length?{optionComments}:{}),
          ...checkedPlanCases(details)}})});
    const body=await response.json();
    if(!response.ok)return say(body.error||'The correction was not recorded.');
    questionContext.revision=body.revision;
    reviseDrafts.delete(id);
    adoptCorrectedDecisions([body.decision]);
    const card=details.closest('.questioncard');
    if(card)card.outerHTML=decisionCard(body.decision);
  }catch(error){say(String(error.message||error));}
}
function keepRevisionDraft(details){
  const picked=details.querySelector('input[type=radio]:checked')?.value||'';
  const comment=details.querySelector('[data-revise-comment]')?.value||'';
  const comments=collectOptionComments(details,'[data-revise-option-comment]',
    'data-revise-option-comment','reviseOptionComment',{trim:false});
  reviseDrafts.set(details.dataset.reviseQuestion,{kind:picked==='__freeform'?'freeform':picked?'option':'',
    optionId:picked==='__freeform'?'':picked,text:details.querySelector('[data-revise-text]')?.value||'',
    ...(comment.trim()?{comment}:{}),...(Object.keys(comments).length?{comments}:{}),
    ...checkedPlanCases(details)});
}
if(typeof document!=='undefined'&&typeof document.addEventListener==='function'){
  document.addEventListener('click',event=>{
    const button=event.target?.closest?.('[data-revise-submit]');
    if(button)submitRevision(button.closest('[data-revise-question]'));
  });
  document.addEventListener('input',event=>{
    const details=event.target?.closest?.('[data-revise-question]');
    if(!details)return;
    // Typing a suggestion chooses it, as it does on an open question.
    if(event.target.matches('[data-revise-text]')){
      const freeform=details.querySelector('input[value="__freeform"]');
      if(freeform)freeform.checked=true;
    }
    keepRevisionDraft(details);
  });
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
function bindDiscussionControls(n,actions){
  if(!actions)return;
  const primary=actions.querySelector('[data-chat-primary]'), overflow=actions.querySelector('[data-chat-overflow]');
  const menu=actions.querySelector('[data-chat-menu]');
  overflow?.addEventListener('click',()=>{
    const opening=menu.hidden;menu.hidden=!opening;overflow.setAttribute('aria-expanded',String(opening));
  });
  const enqueue=async provider=>{
    if(!discussionContext)return;
    discussionMessages.set(n.id,`Queuing at top · ${provider}…`);refreshDossier();
    const currentActions=dossierFooter.querySelector('[data-story-actions]');
    currentActions?.querySelectorAll('[data-chat-primary],[data-chat-overflow],[data-chat-provider]').forEach(button=>button.disabled=true);
    try{
      const authority=await preflightDiscussionAuthority();
      const liveQuestions=(authority.questions||[]).filter(question=>questionTargetsStory(question,n.id))
        .map(question=>({id:question.id,fingerprint:question.fingerprint}));
      const response=await fetch('/api/discussions/queue',{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':discussionContext.csrfToken},body:JSON.stringify({
        expectedRevision:discussionContext.queue.revision,provider,storyId:n.id,questions:liveQuestions,
      })});
      const body=await response.json();if(!response.ok)throw new Error(body.error||'discussion queue failed');
      discussionContext.queue=body.queue;
      discussionMessages.set(n.id,body.changed?`Queued first · ${provider}`:`Already first · ${provider}`);
      refreshDossier();
    }catch(error){
      discussionMessages.set(n.id,error.message||String(error));refreshDossier();
      dossierFooter.querySelector('[data-chat-primary]')?.focus();
    }
  };
  primary?.addEventListener('click',()=>enqueue(primary.dataset.provider));
  menu?.querySelectorAll('[data-chat-provider]').forEach(button=>button.addEventListener('click',()=>enqueue(button.dataset.chatProvider)));
}
function bindQuestionControls(n){
  const forms=[...dbody.querySelectorAll('form[data-question-id]')];
  const queue=dossierFooter.querySelector('[data-question-queue]');
  bindDiscussionControls(n,dossierFooter.querySelector('[data-story-actions]'));
  if(!forms.length||!queue)return;
  const draftFor=id=>{
    const draft=testingPlanDraft((DATA.questions||[]).find(value=>value.id===id)||{id});
    questionDrafts.set(id,draft);
    return draft;
  };
  const ready=draft=>(draft.kind==='option'&&Boolean(draft.optionId))||
    (draft.kind==='freeform'&&Boolean(draft.text.trim()))||draftHasComments(draft);
  let syncQueue=()=>{};
  forms.forEach(form=>{
    const id=form.dataset.questionId;
    const sync=()=>{
      persistQuestionDrafts();
      const draft=draftFor(id), custom=draft.kind==='freeform';
      const panel=form.querySelector('.questioncustom'), text=form.querySelector('[data-question-text]');
      const status=form.querySelector('.questionstatus');
      panel.hidden=!custom;text.disabled=!custom||!questionContext;if(custom)sizeQuestionInput(text);
      const isReady=ready(draft);
      status.classList.toggle('ready',isReady);
      status.textContent=!SERVED?'Read-only file · run vizzer serve to answer'
        :questionError?questionError:!questionContext?'Loading answer authority…':questionStatusText(draft);
      syncQueue();
    };
    form.querySelectorAll('[data-option-feedback],[data-question-feedback]').forEach(button=>button.addEventListener('click',()=>{
      const panel=document.getElementById(button.getAttribute('aria-controls'));if(!panel)return;
      const key=`${id}\u0000${button.dataset.optionFeedback??''}`, open=panel.hidden;
      panel.hidden=!open;button.setAttribute('aria-expanded',String(open));
      if(open){openCommentPanels.add(key);panel.querySelector('textarea')?.focus();}
      else openCommentPanels.delete(key);
    }));
    const markFeedback=area=>{
      const panel=area.closest('.questionfeedbackpanel');
      form.querySelector(`[aria-controls="${panel.id}"]`)?.classList.toggle('has-comment',Boolean(area.value.trim()));
    };
    form.querySelectorAll('[data-option-comment]').forEach(area=>area.addEventListener('input',()=>{
      questionSubmissionError='';const draft=draftFor(id), optionId=area.dataset.optionComment;
      if(area.value.trim()){draft.comments=draft.comments||{};draft.comments[optionId]=area.value;}
      else if(draft.comments){delete draft.comments[optionId];if(!Object.keys(draft.comments).length)delete draft.comments;}
      markFeedback(area);sync();
    }));
    form.querySelector('[data-question-comment]')?.addEventListener('input',event=>{
      questionSubmissionError='';const area=event.currentTarget,draft=draftFor(id);
      if(area.value.trim())draft.comment=area.value;else delete draft.comment;
      markFeedback(area);sync();
    });
    form.querySelectorAll('[data-question-option]').forEach(input=>input.addEventListener('change',()=>{
      if(!input.checked)return;questionSubmissionError='';const draft=draftFor(id);draft.kind='option';draft.optionId=input.value;delete draft.planChanged;sync();
    }));
    // Coverage only: ticking a case never chooses the answer.
    form.querySelectorAll('[data-plan-case]').forEach(input=>input.addEventListener('change',()=>{
      questionSubmissionError='';const draft=draftFor(id);Object.assign(draft,checkedPlanCases(form));draft.planEdited=true;sync();
    }));
    form.querySelector('[data-question-custom]')?.addEventListener('change',event=>{
      if(!event.currentTarget.checked)return;questionSubmissionError='';const draft=draftFor(id);draft.kind='freeform';draft.optionId='';delete draft.planChanged;sync();openQuestionEditor(id,form.querySelector('[data-question-text]').id);
    });
    const text=form.querySelector('[data-question-text]');
    form.querySelector('[data-question-edit]')?.addEventListener('click',()=>openQuestionEditor(id,text.id));
    text?.addEventListener('click',()=>openQuestionEditor(id,text.id));
    text?.addEventListener('focus',()=>{
      const custom=form.querySelector('[data-question-custom]');if(custom&&!custom.checked){questionSubmissionError='';custom.checked=true;const draft=draftFor(id);draft.kind='freeform';draft.optionId='';delete draft.planChanged;sync();}
    });
    text?.addEventListener('input',event=>{questionSubmissionError='';const draft=draftFor(id);draft.kind='freeform';draft.optionId='';delete draft.planChanged;draft.text=event.currentTarget.value;sync();});
    form.addEventListener('submit',event=>event.preventDefault());
    sync();
  });
  const queueButton=queue.querySelector('[data-question-submit]'), queueStatus=queue.querySelector('[data-question-queue-status]');
  syncQueue=()=>{
    const count=forms.filter(form=>ready(draftFor(form.dataset.questionId))).length;
    const countText=forms.length===1
      ?(count?'Selected · ready to answer':'0 of 1 ready')
      :`${count} selected · ${forms.length-count} remaining`;
    queueStatus.textContent=questionSubmissionError||countText;
    queueButton.disabled=!questionContext||count!==forms.length||questionSubmissionPending;
    queueButton.setAttribute('aria-disabled',String(queueButton.disabled));
    if(questionSubmissionPending){
      queue.setAttribute('aria-busy','true');queueButton.textContent='Providing…';queueStatus.textContent='Providing answers…';
      forms.forEach(form=>{const fieldset=form.querySelector('fieldset');if(fieldset)fieldset.disabled=true;});
    }
  };
  syncQueue();
  queueButton.addEventListener('click',async()=>{
    if(!questionContext||questionSubmissionPending)return;
    questionSubmissionError='';
    const answers=forms.map(form=>{
      const id=form.dataset.questionId;
      const q=(DATA.questions||[]).find(value=>value.id===id);
      const draft=draftFor(id);
      return {questionId:id,expectedFingerprint:q.fingerprint,answer:draftAnswer(q,draft)};
    });
    if(answers.length!==forms.length||forms.some(form=>!ready(draftFor(form.dataset.questionId))))return;
    questionSubmissionPending=true;
    queue.setAttribute('aria-busy','true');queueButton.disabled=true;queueButton.textContent='Providing…';queueStatus.textContent='Checking current Vizzer and question authority…';
    forms.forEach(form=>form.querySelector('fieldset').disabled=true);
    try{
      const accepted=await recordQuestionAnswers(forms,answers,
        {onStatus:text=>{queueStatus.textContent=text;}});
      questionSubmissionPending=false;
      reconcileAcceptedDecisions(accepted.decisions,accepted.revision,{showFromTop:true,notes:accepted.notes});
    }catch(error){
      questionSubmissionPending=false;
      queue.removeAttribute('aria-busy');queueButton.textContent=forms.length===1?'Provide answer':`Provide ${forms.length} answers`;
      forms.forEach(form=>form.querySelector('fieldset').disabled=false);
      questionSubmissionError=error.message||String(error);
      // Planning/question bootstrap may rebuild the dossier while this async
      // request is pending. Never write the useful failure into a detached
      // footer; reconcile the current dossier from durable state instead.
      if(dossierFooter.contains(queue))syncQueue();else refreshDossier();
      dossierFooter.querySelector('[data-question-queue] button')?.focus();
    }
  });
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

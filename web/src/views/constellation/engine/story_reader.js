import { mdInline, mdLinkResolver, renderStoryMarkdown, setMdLinkResolver } from "./markdown.js";
import { applyChanges } from "../story-changes.ts";

// ---- the one place a story is read and edited ----
// Owner directive 2026-11-21: "when a question is about a new story, allow it to
// open that md file and display it inline with a back to the question view" /
// "don't make me hunt down the story." The server reads the story from disk
// (/api/question-story/<id>), so new untracked stories open like committed ones.
// The reader is an overlay: the question view underneath is never re-rendered,
// so drafts, selections and scroll survive Back to question.

// Card hydration shares one request per story; opening the reader always
// refetches (`fresh`), and a failure is retried after a short wait, so an
// edited or newly created story shows its current text without a page reload.
const storyReaderCache = new Map(), storyReaderFailedAt = new Map();
let storyFailureRetryMs = 15000;
function fetchQuestionStory(storyId,fresh=false){
  const failedAt=storyReaderFailedAt.get(storyId);
  const retry=failedAt!==undefined&&Date.now()-failedAt>=storyFailureRetryMs;
  if(fresh||retry||!storyReaderCache.has(storyId)){
    storyReaderFailedAt.delete(storyId);
    const request=fetch('/api/question-story/'+encodeURIComponent(storyId),{cache:'no-store'})
      .then(async response=>{
        let body=null;try{body=await response.json();}catch(_){}
        if(!response.ok)return{ok:false,error:(body&&body.error)||'The story could not be loaded.'};
        return{ok:true,path:body.path,markdown:body.markdown};
      }).catch(()=>({ok:false,error:'The Vizzer server could not be reached.'}));
    storyReaderCache.set(storyId,request);
    request.then(result=>{if(!result.ok&&storyReaderCache.get(storyId)===request)storyReaderFailedAt.set(storyId,Date.now());});
  }
  return storyReaderCache.get(storyId);
}
// is stated on the question itself rather than discovered on click.
function hydrateQuestionStoryLinks(container){
  if(!SERVED||!container)return;
  container.querySelectorAll('[data-question-story-row]').forEach(async row=>{
    const id=row.dataset.questionStoryRow,status=row.querySelector('.questionstorystatus');
    const result=await fetchQuestionStory(id);
    if(!status)return;
    if(result.ok){status.textContent=result.path;status.title=result.path;}
    // The button stays live: opening refetches, so a story created after this check still opens.
    else{row.classList.add('missing');status.textContent='Story file not found. '+result.error+' Open to try again.';}
  });
}

function splitStoryFrontMatter(text){
  const normalized=String(text).replace(/\r\n?/g,'\n');
  const match=normalized.match(/^---\n([\s\S]*?)\n---\n?/);
  if(!match)return{fields:[],body:normalized};
  const fields=[];
  for(const line of match[1].split('\n')){
    const field=line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if(field)fields.push([field[1],field[2]]);
    else if(fields.length&&/^\s+\S/.test(line))fields[fields.length-1][1]+=' '+line.trim();
  }
  return{fields,body:normalized.slice(match[0].length)};
}
function storyTitle(body,fallback){
  const heading=body.match(/^#\s+(.+?)\s*$/m);
  return heading?heading[1]:fallback;
}
function storyReaderContent(markdown,fallbackTitle){
  const{fields,body}=splitStoryFrontMatter(markdown);
  const previous=mdLinkResolver;
  // Relative links to sibling stories open in this reader; others stay inert.
  setMdLinkResolver(url=>{
    const target=url.split('#')[0];
    const m=target.match(/(?:^|\/)([A-Za-z0-9][A-Za-z0-9._-]*)\.md$/);
    return m&&!/^[a-z]+:/i.test(target)?'story:'+m[1]:null;
  });
  try{
    return{title:storyTitle(body,fallbackTitle),fields:fields.map(([key,value])=>({key,valueHtml:mdInline(value)})),
      bodyHtml:renderStoryMarkdown(body)};
  }finally{setMdLinkResolver(previous);}
}


// ---- owner comments on story text ----
// Owner directive 2026-11-21: select text in the story, comment on it, and the
// comments reach the orchestrator for a grill session (vizzer/story-comments.json,
// surfaced as views/story-comments.md). Everything is text: the quote and the
// comment only ever reach the DOM through esc() or textContent.
const STORY_QUOTE_MAX=2000,STORY_COMMENT_MAX=4000;

// Pure. The text-node strings as one whitespace-collapsed string, with a map
// back to {node,offset} per character (null for an inserted node boundary).
function flattenStoryText(texts,separated){
  let flat='';const map=[];
  texts.forEach((text,node)=>{
    if(separated&&flat&&!flat.endsWith(' ')){flat+=' ';map.push(null);}
    for(let i=0;i<text.length;i++){
      const space=/\s/.test(text[i]);
      if(space&&(flat.endsWith(' ')||!flat))continue;
      flat+=space?' ':text[i];map.push({node,offset:i});
    }
  });
  return{flat,map};
}
// Every start index of `want` in `flat`.
function quoteStarts(flat,want){
  const starts=[];
  for(let at=flat.indexOf(want);at>=0;at=flat.indexOf(want,at+1))starts.push(at);
  return starts;
}
// Pure. Which copy of a repeated `quote` begins at or after the selection start
// (node, offset): the number of copies that begin before it.
function quoteOccurrenceAt(texts,quote,node,offset){
  const want=String(quote).replace(/\s+/g,' ').trim();
  if(!want)return 0;
  for(const separated of [false,true]){
    const{flat,map}=flattenStoryText(texts,separated);
    const starts=quoteStarts(flat,want);
    if(!starts.length)continue;
    return starts.filter(at=>{const hit=map[at];
      return hit&&(hit.node<node||(hit.node===node&&hit.offset<offset));}).length;
  }
  return 0;
}
// Pure. Find copy number `occurrence` (0 = first) of `quote` across an array of
// text-node strings, tolerating whitespace differences. Returns
// [{node,start,end}] per node touched, or null. A selection that crosses blocks
// reads with a newline the DOM text lacks, so a second pass treats node
// boundaries as whitespace.
function findQuoteSegments(texts,quote,occurrence=0){
  const want=String(quote).replace(/\s+/g,' ').trim();
  if(!want)return null;
  for(const separated of [false,true]){
    const{flat,map}=flattenStoryText(texts,separated);
    const starts=quoteStarts(flat,want);
    if(!starts.length)continue;
    const at=starts[occurrence];
    if(at===undefined)return null;
    const segments=[];
    for(let i=at;i<at+want.length;i++){
      const hit=map[i];if(!hit)continue;
      const last=segments[segments.length-1];
      if(last&&last.node===hit.node)last.end=hit.offset+1;
      else segments.push({node:hit.node,start:hit.offset,end:hit.offset+1});
    }
    return segments.length?segments:null;
  }
  return null;
}
// Pure. The words of one version that are still there in another: for each word its place there, or -1.
// The shortest edit between both (Myers), so changes before and after a stretch leave it in place.
// Past STORY_EDITS_MAX changed words only the common start and end count.
const STORY_EDITS_MAX=1500;
const storyWords=text=>text.match(/\p{Lu}+\p{Ll}*|\p{Ll}+|\p{N}+|\s+|./gsu)||[];
const sameWord=(a,b)=>a===b||(b!==undefined&&/^\s/.test(a)&&/^\s/.test(b));
function keptWords(from,to){
  const same=(i,j)=>sameWord(from[i],to[j]);
  const kept=new Array(from.length).fill(-1);
  let head=0,a=from.length,b=to.length;
  while(head<a&&head<b&&same(head,head)){kept[head]=head;head++;}
  while(a>head&&b>head&&same(a-1,b-1))kept[--a]=--b;
  const n=a-head,m=b-head;if(!n||!m)return kept;
  const limit=Math.min(n+m,STORY_EDITS_MAX),far=new Int32Array(2*limit+3),trace=[];
  const mid=limit+1,down=(v,o,k,d)=>k===-d||(k!==d&&v[o+k-1]<v[o+k+1]);
  for(let d=0;d<=limit;d++){
    trace.push(far.slice(mid-d-1,mid+d+2)); // what the steps of d start from
    for(let k=-d;k<=d;k+=2){
      let x=down(far,mid,k,d)?far[mid+k+1]:far[mid+k-1]+1;
      while(x<n&&x-k<m&&same(head+x,head+x-k))x++;
      far[mid+k]=x;
      if(x<n||x-k<m)continue;
      let px=n,py=m;
      for(let step=d;step>=0;step--){
        const v=trace[step],o=step+1,line=px-py,goesDown=down(v,o,line,step);
        const before=step?goesDown?line+1:line-1:0,sx=step?v[o+before]:0,sy=step?sx-before:0;
        const from0=step?goesDown?sx:sx+1:0;
        while(px>from0){px--;py--;kept[head+px]=head+py;}
        px=sx;py=sy;
      }
      return kept;
    }
  }
  return kept;
}
let keptBetween={from:null,to:null};
// Pure. The copy number a stretch has in another version of the text, or null where that stretch was rewritten.
function carryOccurrence(from,to,quote,occurrence){
  const segments=findQuoteSegments(from,quote,occurrence);if(!segments)return null;
  const a=from.join(''),b=to.join('');
  if(keptBetween.from!==a||keptBetween.to!==b){
    const old=storyWords(a),now=storyWords(b);
    keptBetween={from:a,to:b,old,now,kept:keptWords(old,now)};
  }
  const{old,now,kept}=keptBetween,last=segments[segments.length-1];
  const before=(texts,count)=>{let sum=0;for(let i=0;i<count;i++)sum+=texts[i].length;return sum;};
  const start=before(from,segments[0].node)+segments[0].start,end=before(from,last.node)+last.end;
  let word=0,at=0;while(at+old[word].length<=start)at+=old[word++].length;
  let until=word;for(let pos=at;pos<end;)pos+=old[until++].length;
  // A new sentence that starts like this one can take its first words; most words decide where it went.
  const votes=new Map();
  for(let i=word;i<until;i++)if(kept[i]>=0)votes.set(kept[i]-i,(votes.get(kept[i]-i)||0)+1);
  const whole=by=>{for(let i=word;i<until;i++)if(!sameWord(old[i],now[i+by]))return false;return true;};
  const shift=[...votes.keys()].filter(whole).sort((x,y)=>votes.get(y)-votes.get(x))[0];
  if(shift===undefined)return null;
  let offset=before(now,word+shift)+start-at;
  let node=0;while(node<to.length&&offset>=to[node].length)offset-=to[node++].length;
  const copy=quoteOccurrenceAt(to,quote,node,offset),found=findQuoteSegments(to,quote,copy)?.[0];
  return found&&found.node===node&&found.start===offset?copy:null; // blocks divided differently can hide it
}
// The quote exactly as it is saved (trimmed, capped), so its copy is counted on that text.
function selectionQuote(text){return String(text).trim().slice(0,STORY_QUOTE_MAX);}
function storyCommentPayload({storyId,path,questionId,quote,heading,comment,occurrence}){
  const payload={storyId,path,quote:String(quote).slice(0,STORY_QUOTE_MAX),
    heading:String(heading||''),comment:String(comment).trim(),clientTime:new Date().toISOString()};
  if(questionId)payload.questionId=questionId;
  if(Number.isInteger(occurrence)&&occurrence>0)payload.occurrence=occurrence;
  return payload;
}
// The file is hand-editable, so a damaged entry must still read as text.
function readableStoryComment(comment){
  const out={...comment};
  for(const key of ['id','status','quote','heading','comment'])out[key]=String(comment[key]??'');
  return out;
}
async function refreshStoryComments(state){
  const storyId=state.storyId;
  try{
    const response=await fetch('/api/story-comments?storyId='+encodeURIComponent(storyId),{cache:'no-store'});
    const body=await response.json();
    if(!response.ok)throw new Error(body.error||'comments could not be loaded');
    if(storyReaderState!==state||state.storyId!==storyId)return;
    state.comments=Array.isArray(body.comments)?body.comments.filter(comment=>comment&&typeof comment==='object').map(readableStoryComment):[];state.csrf=body.csrfToken;
    state.commentsError='';drawStoryReader(state);
  }catch(error){
    if(storyReaderState===state&&state.storyId===storyId){state.commentsError=error.message||String(error);drawStoryReader(state);}
  }
}
async function storyCommentRequest(state,method,url,body){
  const response=await fetch(url,{method,headers:{'Content-Type':'application/json','X-Vizzer-CSRF':state.csrf},
    body:body?JSON.stringify(body):undefined});
  let result={};try{result=await response.json();}catch(_){}
  if(!response.ok)throw new Error(result.error||'The server refused the comment.');
  return result;
}
async function deleteStoryComment(state,id){
  const storyId=state.storyId;
  await storyCommentRequest(state,'DELETE','/api/story-comments/'+encodeURIComponent(id));
  if(storyReaderState!==state||state.storyId!==storyId)return;
  state.comments=state.comments.filter(comment=>comment.id!==id);drawStoryReader(state);
}

let storyReaderState=null,storyReaderSession=0;
function scrollSnapshot(from){
  const saved=[];
  for(let el=from;el&&el!==document.body;el=el.parentElement){
    saved.push([el,el.scrollTop]);
  }
  const body=document.getElementById("dbody");
  if(body&&!saved.some(([el])=>el===body))saved.push([body,body.scrollTop]);
  return{saved,windowY:window.scrollY||0};
}
function closeStoryReader({restoreFocus=true}={}){
  const state=storyReaderState;if(!state||state.editor?.busy||state.draftBusy)return;
  state.editor?.settle?.();
  clearTimeout(state.editor?.previewTimer);
  storyReaderState=null;
  window.VizzerReact?.clearStoryReader();
  if(restoreFocus){
    state.snapshot.saved.forEach(([el,top])=>{el.scrollTop=top;});
    window.scrollTo(0,state.snapshot.windowY);
  }
  if(restoreFocus&&state.opener&&state.opener.isConnected)state.opener.focus({preventScroll:true});
}
function storyReaderModel(state){
  return{session:state.session,status:state.status,slug:state.slug,storyId:state.storyId,path:state.path,
    title:state.content.title,fields:state.content.fields,bodyHtml:state.content.bodyHtml,error:state.error,
    comments:state.comments,commentsError:state.commentsError,canComment:Boolean(state.story&&state.csrf),
    hasPrevious:Boolean(state.trail.length),backLabel:state.questionId?'Back to question':state.hasPane?'Back to details':'Back',
    place:state.place,hasPane:state.hasPane,preview:state.editor?.preview||state.chatPreview||null,
    storyText:state.editor?.text??state.draft?.text??state.story?.markdown??'',
    chatKey:typeof DATA==='undefined'?'':storyDraftKey(state.storyId).replace('vizzer-story-draft:','vizzer-story-chat:'), chatReady:Boolean(state.chatBase||state.editor?.base),
    accepted:state.draft?.accepted||0, draftBusy:Boolean(state.draftBusy), previewSection:state.editor?.previewSection??null,
    canEdit:SERVED&&state.status==='ready'&&state.storyId.startsWith('story:'),notice:state.notice,
    editor:state.editor?{...state.editor.model}:null};
}
function drawStoryReader(state){
  if(storyReaderState===state)window.VizzerReact?.renderStoryReader(storyReaderModel(state),storyReaderActions);
}
// Any item with a Markdown source can be read, not only the ones questions name.
async function fetchReaderItem(id){
  const story=id.startsWith('story:')?await fetchQuestionStory(id,true):null;
  if(story?.ok)return story;
  try{
    const response=await fetch('/api/story/'+encodeURIComponent(id)+'/body',{cache:'no-store'});
    if(response.ok)return{ok:true,path:DATA.nodes.find(node=>node.id===id)?.p||'',markdown:await response.text()};
    if(!story)return{ok:false,error:(await response.json()).error||'It could not be loaded.'};
  }catch(_){if(!story)return{ok:false,error:'The Vizzer server could not be reached.'};}
  return story;
}
async function showStoryInReader(storyId,notice=''){
  const state=storyReaderState;if(!state)return;
  clearTimeout(state.editor?.previewTimer);
  state.editor=null;state.notice=notice;state.chatBase=null;state.chatPreview=null;state.draft=null;
  const slug=storyId.replace(/^story:/,'');
  state.status='loading';state.slug=slug;state.storyId=storyId;state.path='';state.error='';
  state.story=null;state.content={title:'',fields:[],bodyHtml:''};state.comments=[];state.commentsError='';state.csrf='';
  drawStoryReader(state);
  // Only the latest request may render: a slower earlier one is dropped.
  const load=state.load=(state.load||0)+1;
  const result=await fetchReaderItem(storyId);
  if(storyReaderState!==state||state.load!==load)return;
  state.path=result.ok?result.path:'';state.status=result.ok?'ready':'error';state.error=result.ok?'':result.error;
  state.story=result.ok?result:null;state.content=result.ok?storyReaderContent(result.markdown,slug):{title:'',fields:[],bodyHtml:''};
  if(result.ok&&storyId.startsWith('story:')){
    state.draft=readStoryDraft(storyId);
    if(state.draft?.text===result.markdown)state.draft=null;
    if(state.draft?.text!==undefined)state.chatPreview=storyReaderContent(state.draft.text,slug);
  }
  drawStoryReader(state);
  if(result.ok&&storyId.startsWith('story:'))refreshStoryComments(state);
}

// ---- editing the story's own file ----
// Saving replaces the file in the project; the server keeps the text it replaced in
// vizzer/story-edits. A draft stays in this browser until it is saved or dropped.
const storyDraftKey=id=>`vizzer-story-draft:${DATA.root||location.origin}:${id}`;
function readStoryDraft(id){
  try{const draft=JSON.parse(localStorage.getItem(storyDraftKey(id))||'null');return typeof draft?.text==='string'?draft:null;}catch(_){return null;}
}
function writeStoryDraft(state,text,base,accepted=state.draft?.accepted||0){
  const draft=text===base.source?null:{text,sourceHash:base.sourceHash,revision:base.revision,accepted};
  if(draft)localStorage.setItem(storyDraftKey(state.storyId),JSON.stringify(draft));
  else localStorage.removeItem(storyDraftKey(state.storyId));
  state.draft=draft;
}
async function prepareStoryChat(){
  const state=storyReaderState,id=state?.storyId,load=state?.load;
  if(!state||state.chatBase||state.editor?.base)return;
  const base=await storyEditState(id);
  if(storyReaderState!==state||state.storyId!==id||state.load!==load)return;
  // Keep the text and conflict token paired even if the file changed since Read.
  if(!state.editor&&!state.draft&&state.story?.markdown!==base.source){
    state.story={...state.story,markdown:base.source};state.content=storyReaderContent(base.source,state.slug);
  }
  state.chatBase=base;
  drawStoryReader(state);
}
function currentStoryText(){
  const state=storyReaderState;
  state?.editor?.settle?.();
  return state?.editor?.text??state?.draft?.text??state?.story?.markdown??'';
}
function acceptStoryChanges(changes){
  const state=storyReaderState,editor=state?.editor;
  if(!state||state.draftBusy||editor?.busy||(editor&&(!editor.model.ready||!editor.replace)))return [];
  const text=currentStoryText();
  const base=editor?.base||state.chatBase;
  if(!base)return [];
  const {text:next,accepted}=applyChanges(text,changes);
  if(!accepted.length)return [];
  // An existing draft owns its original conflict token, regardless of the latest GET.
  const basis=state.draft?{...base,sourceHash:state.draft.sourceHash,revision:state.draft.revision}:base;
  const count=(state.draft?.accepted||0)+accepted.length;
  writeStoryDraft(state,next,basis,count);
  if(editor){
    editor.text=next;editor.changed=next!==editor.base.source;
    editor.model.hasDraft=editor.changed;editor.model.saved=!editor.changed;
    editor.replace?.(next);
    clearTimeout(editor.previewTimer);editor.previewTimer=null;
    editor.previewText=next;editor.preview=storyReaderContent(next,state.slug);
  }else state.chatPreview=storyReaderContent(next,state.slug);
  drawStoryReader(state);
  return accepted;
}
function discardChatDraft(){
  const state=storyReaderState;if(!state||state.draftBusy||state.editor)return;
  localStorage.removeItem(storyDraftKey(state.storyId));state.draft=null;state.chatPreview=null;state.notice='';drawStoryReader(state);
}
async function storyEditState(id){
  const response=await fetch('/api/story-edits/'+encodeURIComponent(id),{cache:'no-store'});
  const body=await response.json();if(!response.ok)throw new Error(body.error||'The story could not be loaded.');
  return body;
}
async function editStoryInReader(state){
  if(storyReaderState!==state||state.editor||state.draftBusy)return;
  const id=state.storyId,slug=id.replace(/^story:/,'');
  const editor=state.editor={base:null,busy:false,text:'',changed:false,version:0,model:{key:`story:${id}:0`,kind:'story',
    ariaLabel:'Edit story',title:state.content.title||slug,label:'Story · Markdown',textareaId:'story-editor-text',initialValue:'',
    ready:false,busy:false,saved:false,status:'Loading story…',alert:false,focusToken:0,hasDraft:false}};
  state.notice='';drawStoryReader(state);
  try{
    const base=editor.base=await storyEditState(id);if(storyReaderState!==state||state.editor!==editor)return;
    state.chatBase={...base};
    let draft=readStoryDraft(id);
    if(draft?.text===base.source)draft=null;
    state.draft=draft;
    // An edit from before saving reached the file is still offered, unless the file moved on.
    const waiting=!draft&&base.latest?.status==='pending-review'&&base.latest.baseHash===base.sourceHash&&base.latest.edited!==base.source?base.latest:null;
    editor.text=typeof draft?.text==='string'?draft.text:waiting?waiting.edited:base.source;
    editor.changed=editor.text!==base.source;
    editor.preview=storyReaderContent(editor.text,slug);
    editor.previewText=editor.text;
    editor.previewAt=performance.now();
    const moved=draft&&draft.sourceHash!==base.sourceHash;
    if(moved){base.sourceHash=draft.sourceHash;base.revision=draft.revision;}
    Object.assign(editor.model,{key:`story:${id}:${++editor.version}`,initialValue:editor.text,ready:true,saved:!editor.changed,
      hasDraft:editor.changed,alert:Boolean(moved),status:moved?`${base.sourcePath} changed after this draft was started, so it cannot be saved over it. Copy what you need, then discard the draft.`
        :draft?`Your unsaved draft. Save writes it to ${base.sourcePath}.`
        :waiting?`An earlier edit that never reached the file. Save writes it to ${base.sourcePath}.`
        :`Save writes to ${base.sourcePath}.`});
  }catch(error){if(state.editor!==editor)return;Object.assign(editor.model,{status:error.message||String(error),alert:true});}
  drawStoryReader(state);
}
function keepStoryDraft(state,value,section){
  const editor=state.editor;if(!editor?.base)return;
  editor.text=value;editor.changed=value!==editor.base.source;editor.model.saved=false;
  try{writeStoryDraft(state,value,editor.base);}catch(_){}
  if(section!==undefined)editor.section=section;
  if(editor.previewTimer||editor.previewText===value)return;
  // Milkdown already waits 200 ms after its last change. Render on the next
  // task when the throttle is idle, so that delay does not stack with ours.
  editor.previewTimer=setTimeout(()=>{
    editor.previewTimer=null;
    if(storyReaderState!==state||state.editor!==editor||editor.previewText===editor.text)return;
    editor.previewText=editor.text;
    editor.previewAt=performance.now();
    editor.preview=storyReaderContent(editor.text,state.slug);
    editor.previewSection=editor.section;
    drawStoryReader(state);
  },Math.max(0,150-(performance.now()-editor.previewAt)));
}
function leaveStoryEditor(){
  const state=storyReaderState,editor=state?.editor;if(!editor||editor.busy)return;
  const kept=editor.changed;
  clearTimeout(editor.previewTimer);
  state.chatPreview=kept?storyReaderContent(editor.text,state.slug):null;
  state.editor=null;state.notice=kept?'Your unsaved changes are kept in this browser. Edit to continue.':'';
  drawStoryReader(state);
}
async function saveStoryInReader(value){
  const state=storyReaderState,editor=state?.editor;
  if(!state||state.draftBusy||editor?.busy||!value.trim())return;
  const base=editor?.base||(state.draft&&state.chatBase?{...state.chatBase,sourceHash:state.draft.sourceHash,revision:state.draft.revision}:null);
  if(!base)return;
  if(editor){keepStoryDraft(state,value);editor.busy=true;Object.assign(editor.model,{busy:true,status:'Saving…',alert:false});}
  else{state.draftBusy=true;state.notice='Saving…';}
  drawStoryReader(state);
  const id=state.storyId;
  try{
    const{csrfToken}=await storyEditState(id);
    const response=await fetch('/api/story-edits',{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':csrfToken},
      body:JSON.stringify({storyId:id,expectedSourceHash:base.sourceHash,expectedRevision:base.revision,text:value})});
    const result=await response.json();if(!response.ok)throw new Error(result.error||'The story could not be saved.');
    try{localStorage.removeItem(storyDraftKey(id));}catch(_){}
    state.draftBusy=false;
    if(storyReaderState!==state||state.storyId!==id)return;
    await showStoryInReader(id,`Saved to ${result.sourcePath}. Reload the page to see it on the map.`);
  }catch(error){
    if(storyReaderState!==state||state.storyId!==id)return;
    state.draftBusy=false;
    if(editor){editor.busy=false;Object.assign(editor.model,{busy:false,saved:false,hasDraft:true,status:error.message||String(error),alert:true,focusToken:editor.model.focusToken+1});}
    else state.notice=error.message||String(error);
    drawStoryReader(state);
  }
}
const storyReaderActions={
  prepareChat:prepareStoryChat,currentStoryText,acceptStoryChanges,discardChatDraft,
  saveChatDraft:()=>{const state=storyReaderState;if(state?.draft)void saveStoryInReader(state.draft.text);},
  renderMarkdown:renderStoryMarkdown,keptWords,
  edit:()=>{if(storyReaderState)editStoryInReader(storyReaderState);},
  editor:{
    settles:(settle,replace)=>{if(storyReaderState?.editor){storyReaderState.editor.settle=settle;storyReaderState.editor.replace=replace;}},
    input:(value,section)=>{if(storyReaderState)keepStoryDraft(storyReaderState,value,section);},
    resize:()=>{},
    back:()=>leaveStoryEditor(),
    submit:value=>saveStoryInReader(value),
    discard:()=>{
      const state=storyReaderState;if(!state?.editor||state.editor.busy)return;
      try{localStorage.removeItem(storyDraftKey(state.storyId));}catch(_){}
      clearTimeout(state.editor.previewTimer);
      state.draft=null;state.chatPreview=null;state.editor=null;editStoryInReader(state);
    },
  },
  close:()=>closeStoryReader(),
  togglePlace:()=>{
    const state=storyReaderState;if(!state?.hasPane)return;
    state.place=state.place==='pane'?'page':'pane';
    try{localStorage.setItem('vizzer:story-place',state.place);}catch(_){}
    drawStoryReader(state);
  },
  previous:()=>{const state=storyReaderState;if(!state||state.draftBusy)return;const back=state.trail.pop();if(back)showStoryInReader(back);},
  openStory:storyId=>{const state=storyReaderState;if(!state||state.draftBusy)return;state.trail.push(state.storyId);showStoryInReader(storyId);},
  findQuoteSegments,quoteOccurrenceAt,selectionQuote,carryOccurrence,
  saveComment:async input=>{
    const state=storyReaderState;if(!state||!state.story)throw new Error('The story is no longer open.');
    const storyId=state.storyId,story=state.story;
    const result=await storyCommentRequest(state,'POST','/api/story-comments',storyCommentPayload({storyId,
      path:story.path,questionId:state.questionId,quote:input.quote,heading:input.heading,
      occurrence:input.occurrence,comment:input.comment}));
    if(storyReaderState!==state||state.storyId!==storyId)return;
    if(result.comment&&typeof result.comment==='object')state.comments=[...state.comments,readableStoryComment(result.comment)];
    drawStoryReader(state);
  },
  deleteComment:async id=>{const state=storyReaderState;if(state)await deleteStoryComment(state,id);},
};
function openStoryReader(storyId,opener,{edit=false}={}){
  if(storyReaderState)closeStoryReader();
  if(storyReaderState)return; // a save is still on its way
  const hasPane=Boolean(document.getElementById('dossier')?.classList.contains('open'));
  let place='pane';try{if(localStorage.getItem('vizzer:story-place')==='page')place='page';}catch(_){}
  const state={hasPane,place:hasPane?place:'page',session:++storyReaderSession,opener,snapshot:scrollSnapshot(opener),trail:[],status:'loading',slug:'',
    questionId:opener?.closest?.('[data-question-id]')?.dataset.questionId||'',
    storyId:'',story:null,comments:[],commentsError:'',csrf:'',path:'',error:'',notice:'',editor:null,
    content:{title:'',fields:[],bodyHtml:''}};
  storyReaderState=state;
  showStoryInReader(storyId).then(()=>{if(edit&&state.status==='ready')editStoryInReader(state);});
}
// Closing or reloading the page right after the last key keeps that key too.
if(typeof window.addEventListener==='function')window.addEventListener('pagehide',()=>{
  const editor=storyReaderState?.editor;if(editor&&!editor.busy)editor.settle?.();
});
// Delegated: question cards re-render freely without rebinding.
if(typeof document?.addEventListener==='function'){
  document.addEventListener('click',event=>{
    const button=event.target?.closest?.('[data-open-question-story]');
    if(button&&!button.disabled){event.preventDefault();openStoryReader(button.dataset.openQuestionStory,button);}
  });
}
// Resolve story rows as cards appear, whichever view rendered them.
if(typeof MutationObserver==='function'&&typeof document!=='undefined'&&document.body){
  const observer=new MutationObserver(()=>{
    document.querySelectorAll('[data-question-story-row]:not([data-story-checked])').forEach(row=>{
      row.dataset.storyChecked='1';hydrateQuestionStoryLinks(row.parentElement||row);
    });
  });
  observer.observe(document.body,{childList:true,subtree:true});
}

function closeReaderForSelection(){
  closeStoryReader({restoreFocus:false});
  return !storyReaderState;
}
function readerShows(storyId){return Boolean(storyReaderState?.hasPane)&&storyReaderState.storyId===storyId;}
export { openStoryReader, closeReaderForSelection, readerShows };

// ---- question -> story reader ----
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
  mdLinkResolver=url=>{
    const target=url.split('#')[0];
    const m=target.match(/(?:^|\/)([A-Za-z0-9][A-Za-z0-9._-]*)\.md$/);
    return m&&!/^[a-z]+:/i.test(target)?'story:'+m[1]:null;
  };
  try{
    return{title:storyTitle(body,fallbackTitle),fields:fields.map(([key,value])=>({key,valueHtml:mdInline(value)})),
      bodyHtml:renderStoryMarkdown(body)};
  }finally{mdLinkResolver=previous;}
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
    if(el.scrollTop>0)saved.push([el,el.scrollTop]);
  }
  return{saved,windowY:window.scrollY||0};
}
function closeStoryReader(){
  const state=storyReaderState;if(!state)return;
  storyReaderState=null;
  window.VizzerReact?.clearStoryReader();
  state.snapshot.saved.forEach(([el,top])=>{el.scrollTop=top;});
  window.scrollTo(0,state.snapshot.windowY);
  if(state.opener&&state.opener.isConnected)state.opener.focus({preventScroll:true});
}
function storyReaderModel(state){
  return{session:state.session,status:state.status,slug:state.slug,storyId:state.storyId,path:state.path,
    title:state.content.title,fields:state.content.fields,bodyHtml:state.content.bodyHtml,error:state.error,
    comments:state.comments,commentsError:state.commentsError,canComment:Boolean(state.story&&state.csrf),
    hasPrevious:Boolean(state.trail.length)};
}
function drawStoryReader(state){
  if(storyReaderState===state)window.VizzerReact?.renderStoryReader(storyReaderModel(state),storyReaderActions);
}
async function showStoryInReader(storyId){
  const state=storyReaderState;if(!state)return;
  const slug=storyId.replace(/^story:/,'');
  state.status='loading';state.slug=slug;state.storyId=storyId;state.path='';state.error='';
  state.story=null;state.content={title:'',fields:[],bodyHtml:''};state.comments=[];state.commentsError='';
  drawStoryReader(state);
  // Only the latest request may render: a slower earlier one is dropped.
  const load=state.load=(state.load||0)+1;
  const result=await fetchQuestionStory(storyId,true);
  if(storyReaderState!==state||state.load!==load)return;
  state.path=result.ok?result.path:'';state.status=result.ok?'ready':'error';state.error=result.ok?'':result.error;
  state.story=result.ok?result:null;state.content=result.ok?storyReaderContent(result.markdown,slug):{title:'',fields:[],bodyHtml:''};
  drawStoryReader(state);
  if(result.ok)refreshStoryComments(state);
}
const storyReaderActions={
  close:()=>closeStoryReader(),
  previous:()=>{const state=storyReaderState;if(!state)return;const back=state.trail.pop();if(back)showStoryInReader(back);},
  openStory:storyId=>{const state=storyReaderState;if(!state)return;state.trail.push(state.storyId);showStoryInReader(storyId);},
  findQuoteSegments,quoteOccurrenceAt,selectionQuote,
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
function openStoryReader(storyId,opener){
  if(storyReaderState)closeStoryReader();
  const state={session:++storyReaderSession,opener,snapshot:scrollSnapshot(opener),trail:[],status:'loading',slug:'',
    questionId:opener?.closest?.('[data-question-id]')?.dataset.questionId||'',
    storyId:'',story:null,comments:[],commentsError:'',csrf:'',path:'',error:'',
    content:{title:'',fields:[],bodyHtml:''}};
  storyReaderState=state;
  showStoryInReader(storyId);
}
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

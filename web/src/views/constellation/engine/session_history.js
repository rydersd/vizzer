import "./node_menu.js"; // runs first
import { lens, nodeById, questionPanelActive, sel } from "./state.js";
import { renderStoryMarkdown } from "./markdown.js";
import { dismissDossier, dossier } from "./dossier.js";
import { P, ctx, nodeRadius } from "./canvas.js";
import { showPanel } from "./panel.js";

// Rolling session history is fetched separately; it never enlarges DATA or participates in Story writes.
const sessionHistory={payload:null,provider:'',session:'',hours:HISTORY_WINDOW_HOURS,segments:[],points:[],busy:false,drawer:null,offset:null,events:[],hour:null,kind:'progress',generation:0,clickTimer:null,lastClick:null};
const historyDock=document.getElementById('historydock'),historyLogFilter={kind:'',tool:'',q:''};
let historyLogSession='',historyLogOffset=0,historyLogNextOffset=null,historyFilterKey=0,historyStatus='Loading recorded activity…';
const historyDate=t=>new Date(t*1000).toLocaleString();
const historyDays=h=>String(Math.round(h/24*10)/10),historySpanLabel=h=>h>=48?historyDays(h)+' days':h+' h',historyAgoLabel=h=>h>=48?historyDays(h)+' days ago':h+' hours ago';
const historySetTimeout=typeof globalThis.setTimeout==='function'?globalThis.setTimeout.bind(globalThis):null;
const historyClearTimeout=typeof globalThis.clearTimeout==='function'?globalThis.clearTimeout.bind(globalThis):()=>{};
const historyShortId=id=>id.includes(':agent:')?id.split(':agent:')[1].slice(-12):(id.split(':')[1]||id).slice(0,8)+'…'+id.slice(-4);
let historyIndexPayload=null,historyIndexSize=-1,historyIndex=new Map();
function historySession(id){
 const p=sessionHistory.payload;if(!p)return undefined;
 if(historyIndexPayload!==p||historyIndexSize!==p.sessions.length){historyIndexPayload=p;historyIndexSize=p.sessions.length;historyIndex=new Map();for(const s of p.sessions)if(!historyIndex.has(s.id))historyIndex.set(s.id,s);}
 return historyIndex.get(id);
}
function historyVisibleSessions(){return (sessionHistory.payload?.sessions||[]).filter(s=>!sessionHistory.provider||s.provider===sessionHistory.provider);}
function historyModel(s){return !s?.model||s.model.startsWith('<')?'Model unrecorded':s.model;}
function historyColor(id){
 const model=historyModel(historySession(id)),known={'gpt-6-astra':'#5ad4ff','gpt-5.6-sol':'#ffc857','gpt-5.6-terra':'#65dd9c','gpt-5.6-luna':'#bb9aff','claude-opus-5':'#ff8c78','claude-fable-5-1':'#f381cf','Model unrecorded':'#a0a8b6'};
 if(known[model])return known[model];let hash=0;for(const char of model)hash=(hash*31+char.charCodeAt(0))|0;return `hsl(${Math.abs(hash)%360} 72% 68%)`;
}
function historyOpacity(timestamp,now=Date.now()/1000){return Math.max(0,1-Math.max(0,now-timestamp)/(sessionHistory.hours*3600));}
function historyIsolate(id){if(!historySession(id))return;sessionHistory.session=id;historyRenderDock();}
function historyExitIsolation(){if(!sessionHistory.session)return false;sessionHistory.session='';historyRenderDock();return true;}
function historyQueueClick(target,x,y){historyClearTimeout(sessionHistory.clickTimer);sessionHistory.lastClick={target,x,y,time:Date.now()};if(historySetTimeout)sessionHistory.clickTimer=historySetTimeout(()=>historyOpenEvent(target.event,target.session),350);}
function historyDoubleClick(x,y,node=-1){
 const last=sessionHistory.lastClick,target=last&&Date.now()-last.time<650&&Math.hypot(x-last.x,y-last.y)<12?last.target:historyTrailAtPointer(x,y,node);
 if(!target)return false;historyClearTimeout(sessionHistory.clickTimer);sessionHistory.generation++;historyIsolate(target.session);sessionHistory.lastClick=null;return true;
}
function historyRenderDock(problem=''){
 const p=sessionHistory.payload,sessions=historyVisibleSessions(),shown=sessionHistory.session?sessions.filter(s=>s.id===sessionHistory.session):sessions;
 const bySession=new Map(),allowed=new Set(shown.map(s=>s.id));
 if(p)for(const ref of p.references||[]){if(!allowed.has(ref.session)||!historyOpacity(ref.timestamp))continue;const n=nodeById.get(ref.storyId);if(n===undefined)continue;if(!bySession.has(ref.session))bySession.set(ref.session,[]);bySession.get(ref.session).push({...ref,n});}
 sessionHistory.segments=[];sessionHistory.points=[];
 for(const [sid,points] of bySession)points.forEach((point,index)=>{point.step=index;point.head=index===points.length-1;sessionHistory.points.push(point);if(index&&point.eventStoryCount===1&&points[index-1].eventStoryCount===1&&point.timestamp>points[index-1].timestamp)sessionHistory.segments.push({session:sid,a:points[index-1],b:point,event:point.event,timestamp:point.timestamp});});
 if(problem)historyStatus=problem;
 else if(p)historyStatus=`${shown.length} sessions · ${bySession.size} with Story touches in last ${historySpanLabel(sessionHistory.hours)} · ${p.refreshing?'updating':p.lastScan?'checked '+new Date(p.lastScan).toLocaleTimeString():'indexing'}${p.error?' · '+p.error:''} · old trails fade out · ${sessionHistory.session?'Path isolated · use top banner to exit':'double-click path to isolate'}`;
 const models=new Map(shown.map(s=>[historyModel(s),s.id]));
 window.VizzerReact?.renderRegion?.('historydock',{title:`Snail trails · ${historySpanLabel(HISTORY_WINDOW_HOURS)}`,provider:sessionHistory.provider,session:sessionHistory.session,
   sessions:sessions.map(s=>({id:s.id,label:`${s.title} · ${historyShortId(s.id)}`})),maxHours:HISTORY_WINDOW_HOURS,hours:sessionHistory.hours,lengthLabel:historySpanLabel(sessionHistory.hours),status:historyStatus,
   legend:[...models].sort((a,b)=>a[0].localeCompare(b[0])).map(([model,id])=>({model,color:historyColor(id)}))},historyActions);
 const isolated=historySession(sessionHistory.session),banner=document.getElementById('historyisolation');if(banner){banner.hidden=!isolated;banner.title=isolated?isolated.title+' — click Show all paths to exit isolation':'';}
 window.VizzerReact?.renderRegion?.('historyisolation',isolated?{disabled:false,label:`Path isolated · ${isolated.provider} · ${historyShortId(isolated.id)}`}:null,historyActions);
}
async function historyRefresh(){
 if(!SERVED||sessionHistory.busy)return;sessionHistory.busy=true;
 try{const r=await fetch('/api/work-history?summary=1',{cache:'no-store'});if(!r.ok)throw Error('history unavailable '+r.status);sessionHistory.payload=await r.json();historyRenderDock();}
 catch(e){historyRenderDock(e.message+' · original records remain preserved');}finally{sessionHistory.busy=false;}
}
function historyPoint(p){const n=P[p.n];if(!n)return null;const angle=-1.5+p.step*.85,r=18+(p.step%5)*2;return{x:n.x+Math.cos(angle)*r,y:n.y+Math.sin(angle)*r};}
function historyCurve(s){const a=historyPoint(s.a),b=historyPoint(s.b);if(!a||!b)return null;const dx=b.x-a.x,dy=b.y-a.y,bend=s.a.n===s.b.n?.6:.12;return{a,b,c:{x:(a.x+b.x)/2-dy*bend,y:(a.y+b.y)/2+dx*bend}};}
function historyCurveAt(curve,t){const u=1-t;return{x:u*u*curve.a.x+2*u*t*curve.c.x+t*t*curve.b.x,y:u*u*curve.a.y+2*u*t*curve.c.y+t*t*curve.b.y};}
function drawSessionHistory(){
 if(!lens.activity||!sessionHistory.payload||questionPanelActive())return;const now=Date.now()/1000;ctx.save();ctx.setLineDash([]);
 for(const s of sessionHistory.segments){const q=historyCurve(s);if(!q||!historyOpacity(s.a.timestamp,now))continue;ctx.strokeStyle=historyColor(s.session);ctx.globalAlpha=(sessionHistory.session?.95:.65)*historyOpacity(s.timestamp,now);ctx.lineWidth=sessionHistory.session?2.5:1.5;ctx.beginPath();ctx.moveTo(q.a.x,q.a.y);ctx.quadraticCurveTo(q.c.x,q.c.y,q.b.x,q.b.y);ctx.stroke();}
 for(const p of sessionHistory.points){const q=historyPoint(p);if(!q||!historyOpacity(p.timestamp,now))continue;ctx.globalAlpha=(sessionHistory.session?1:.8)*historyOpacity(p.timestamp,now);ctx.fillStyle=historyColor(p.session);ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=p.head?2:1;ctx.beginPath();ctx.arc(q.x,q.y,p.head?5:2.6,0,Math.PI*2);p.head?ctx.stroke():ctx.fill();if(p.head&&sessionHistory.session){ctx.font='11px sans-serif';ctx.fillText(historySession(p.session)?.provider+' · latest mapped',q.x+9,q.y-7);}}
 ctx.restore();
}
function hitSessionHistory(x,y){
 if(!lens.activity||questionPanelActive())return null;let found=null,best=6;
 for(const s of sessionHistory.segments){const q=historyCurve(s);if(!q||!historyOpacity(s.a.timestamp))continue;for(let t=0;t<=1;t+=.05){const p=historyCurveAt(q,t),d=Math.hypot(x-p.x,y-p.y);if(d<=best){best=d;found=s;}}}
 let nearest=Infinity,point=null;for(const p of sessionHistory.points){const q=historyPoint(p);if(!q||!historyOpacity(p.timestamp))continue;const d=Math.hypot(x-q.x,y-q.y);if(d<best+2&&d<=nearest){nearest=d;point=p;}}return point||found;
}
function historyTrailAtPointer(x,y,node=-1){if(node>=0&&Math.hypot(x-P[node].x,y-P[node].y)<=nodeRadius(node)+3)return null;return hitSessionHistory(x,y);}
function historySidebar(title,body){
 if(sel>=0&&typeof storyDraftDirty==='function'&&storyDraftDirty(sel)){if(!guardNavigationAway(()=>{dismissDossier({focusCanvas:false,skipGuard:true});historySidebar(title,body)}))return false;}
 if(sel>=0&&!dismissDossier({focusCanvas:false}))return false;
 showPanel({kind:'history',key:`history:${body.kind}:${body.session?.id||''}`,title,window:historySpanLabel(HISTORY_WINDOW_HOURS),body},historyActions);
 dossier.classList.add('open');dossier.setAttribute('aria-hidden','false');document.documentElement.classList.add('dossier-open');return true;
}
function historySessionModel(s){const span=s.observedSpanSeconds<3600?Math.round(s.observedSpanSeconds/60)+' min':(s.observedSpanSeconds/3600).toFixed(1)+' h';return{provider:s.provider,model:s.model||'model unrecorded',id:s.id,cwd:s.cwd||'Unrecorded',branch:s.branch||'Unrecorded',updates:s.updates,actions:s.actions,span,last:historyDate(s.last)};}
async function historyOpenSession(id,hour=null,append=false){
 const s=historySession(id);if(!s)return;const gen=++sessionHistory.generation;
 if(!append){if(!historySidebar(s.title,{kind:'session',session:historySessionModel(s),loading:true}))return;sessionHistory.events=[];sessionHistory.hour=hour;sessionHistory.session=id;sessionHistory.drawer='session';historyRenderDock();}
 const query=new URLSearchParams({session:id,kind:sessionHistory.kind,hour:hour===null?'':String(hour),offset:append?String(sessionHistory.offset):'0'});
 try{const r=await fetch('/api/work-history?'+query);if(!r.ok)throw Error('Could not load session');const p=await r.json();if(gen!==sessionHistory.generation||sel>=0)return;sessionHistory.events=append?sessionHistory.events.concat(p.events):p.events;sessionHistory.offset=p.nextOffset;
   historySidebar(s.title,{kind:'session',filter:true,heading:hour===null?'Recent progress':historyAgoLabel(HISTORY_WINDOW_HOURS-hour),activity:sessionHistory.kind,session:historySessionModel(s),totalText:`${p.total} matching records · agent reports, not independently verified results.`,events:sessionHistory.events.map(e=>({id:e.id,date:historyDate(e.timestamp),kind:e.kind,excerpt:e.text.slice(0,380)})),older:p.nextOffset!==null});
 }catch(e){if(gen===sessionHistory.generation)historySidebar(s.title,{kind:'session',session:historySessionModel(s),error:e.message});}
}
function historyInsights(text){
 const sentences=String(text).split(/(?<=[.!?])\s+|\n+/).map(s=>s.replace(/^\s*[-*#]+\s*/,'').trim()).filter(Boolean),out={risks:[],checks:[],challenges:[],rationale:[],opportunities:[],suggestions:[],evidence:[]},clip=s=>s.length>650?s.slice(0,647)+'…':s;
 for(const sentence of sentences){if(/^(?:Evidence(?: directory)?|Receipts?|Result bundles?)\b/i.test(sentence)){out.evidence.push(clip(sentence));continue;}if(/^(?:Main )?risks?:/i.test(sentence)){out.risks.push(clip(sentence.replace(/^(?:Main )?risks?:\s*/i,'')));continue;}if(/^(?:Attack|Review targets?|Check for)\b/i.test(sentence)){out.checks.push(...sentence.replace(/^(?:Attack|Review targets?:?|Check for)\s*/i,'').replace(/[.]$/,'').split(/,\s+(?![^()]*\))/).map(s=>clip(s.replace(/^and\s+/i,''))));continue;}if(/^(?:(?:Please|Independently)\s+)?(?:perform|conduct|return|inspect|verify|distinguish|run|review|do not|check|test|ensure|confirm)\b/i.test(sentence))continue;if(/\b(?:opportunit(?:y|ies)|could improve|next step|follow-up|recommend(?:ed)?|suggest(?:ed)?|we should)\b/i.test(sentence))out.opportunities.push(clip(sentence));if(/\b(?:because|reason|chose|decided|so that|therefore|instead)\b|, so\b/i.test(sentence))out.rationale.push(clip(sentence));if(/\b(?:failed|failure|blocked|blocking|missing|stale|conflict|slow|quota|overloaded|timed out|remaining|cannot|can't|disappeared|vanished)\b/i.test(sentence)&&!/\b(?:no|zero|without)\s+(?:\w+\s+)?(?:failures?|blockers?|conflicts?|missing|stale)\b/i.test(sentence))out.challenges.push(clip(sentence));}
 const requested=out.checks.join(' '),reported=out.challenges.join(' ');if(/\b(?:IDs?|selection|channel|filtering|locked|lifetime)\b/i.test(requested))out.suggestions.push('**Coverage:** turn the requested membership, filtering, and lifetime edge cases into a small regression matrix, with the expected outcome for each case.');if(/tautolog|negative control|mutation/i.test(requested))out.suggestions.push('**Test strength:** add a negative control or targeted mutation that must fail; a green test alone does not prove it detects the defect.');if(/evidence|attribution|source ordering/i.test(requested))out.suggestions.push('**Evidence clarity:** bind each claim to its exact source snapshot and result record; keep failed methods, assertion occurrences, and deduplicated issues distinct.');if(/\b(?:slow|latency|stall|timed out)\b/i.test(reported))out.suggestions.push('**Performance follow-up:** investigate the remaining slow stage separately, retaining its measured baseline and a clear boundary between this repair and later optimization.');if(/\b(?:worktree|checkout)\b/i.test(reported)&&/\b(?:disappeared|vanished|missing)\b/i.test(reported))out.suggestions.push('**Continuity:** verify the branch, commit, and recovery path before recreating or cleaning the missing checkout; record the result in the handoff.');if(/\b(?:quota|overloaded)\b/i.test(reported))out.suggestions.push('**Review availability:** record provider failures as no verdict, then seek an authorized independent fallback rather than repeatedly retrying an unavailable reviewer.');
 const section=(heading,items,empty)=>`### ${heading}\n\n`+(items.length?[...new Set(items)].slice(0,12).map(s=>'- '+s).join('\n'):empty)+'\n\n';let markdown='### Challenges and context\n\nExtracted from this public record; these are attributed statements, not independently verified findings.\n\n';markdown+=section('Reported challenges / remaining gaps',out.challenges,'No explicit obstacle was identified in this record. A review request is not itself a finding.');if(out.risks.length)markdown+=section('Stated risks — not confirmed defects',out.risks,'');if(out.checks.length)markdown+=section('Requested review checks — not findings',out.checks,'');markdown+=section('Recorded rationale',out.rationale,'No explicit rationale was identified. See the original record and surrounding work log.');markdown+=section('Opportunities to improve — recorded',out.opportunities,'No explicit improvement proposal was identified in this record.');markdown+=section('Opportunities to improve — suggested follow-ups',out.suggestions,'No additional suggestion derived from this record.');if(out.suggestions.length)markdown+='These are UI-generated suggestions based on the topics above, not agent commitments, approved work, or completed actions.\n\n';if(out.evidence.length)markdown+=section('Evidence referenced — not a current finding',out.evidence,'');return{...out,markdown};
}
async function historyOpenEvent(id,sid){
 const s=historySession(sid);if(!s)return;const gen=++sessionHistory.generation;
 try{const r=await fetch('/api/work-history/event?id='+encodeURIComponent(id));if(!r.ok)throw Error('Event unavailable');const e=await r.json();if(gen!==sessionHistory.generation)return;sessionHistory.drawer='event';historySidebar(s.title,{kind:'event',date:historyDate(e.timestamp),eventKind:e.kind,insights:renderStoryMarkdown(historyInsights(e.text).markdown),original:renderStoryMarkdown(e.text),id:e.id,sourceName:s.sourceName,line:e.line,session:historySessionModel(s)});}
 catch(e){historyRenderDock(e.message);}
}
async function historyOpenLog(sid,offset=0){
 const s=historySession(sid);if(!s)return;const gen=++sessionHistory.generation;
 try{const query=new URLSearchParams({session:sid,...historyLogFilter,offset:String(offset)}),r=await fetch('/api/work-history/log?'+query);if(!r.ok)throw Error('Log unavailable');const p=await r.json();if(gen!==sessionHistory.generation)return;
   sessionHistory.drawer='log';historyLogSession=sid;historyLogOffset=offset;historyLogNextOffset=p.nextOffset;
   historySidebar(s.title,{kind:'log',session:historySessionModel(s),filters:{...historyLogFilter},filterKey:historyFilterKey,tools:p.tools,
     summary:`${p.matchingEvents} matching of ${p.totalEvents} records in the last ${historySpanLabel(HISTORY_WINDOW_HOURS)} · showing ${p.eventCount?offset+1:0}–${offset+p.eventCount}, newest page first (chronological within page). Filters do not alter the archive.`,path:p.path,markdown:renderStoryMarkdown(p.markdown),newer:Boolean(offset),older:p.nextOffset!==null,nextOffset:p.nextOffset});
 }catch(e){historyRenderDock(e.message);}
}
const historyActions={
 provider:value=>{sessionHistory.provider=value;sessionHistory.session='';historyRenderDock();},
 selectSession:value=>{sessionHistory.session=value;historyRenderDock();},session:historyOpenSession,
 hours:value=>{sessionHistory.hours=Math.max(1,Math.min(HISTORY_WINDOW_HOURS,Number(value)||HISTORY_WINDOW_HOURS));historyRenderDock();},
 exit:historyExitIsolation,refresh:historyRefresh,
 details:()=>{if(sessionHistory.session)historyOpenLog(sessionHistory.session);else historySidebar('Session work logs',{kind:'list',sessions:historyVisibleSessions().map(s=>({id:s.id,provider:s.provider,title:s.title}))});},
 log:historyOpenLog,event:id=>historyOpenEvent(id,sessionHistory.session),activity:value=>{sessionHistory.kind=value;historyOpenSession(sessionHistory.session,sessionHistory.hour);},
 older:()=>historyOpenSession(sessionHistory.session,sessionHistory.hour,true),
 filters:values=>{Object.assign(historyLogFilter,{kind:String(values.kind||''),tool:String(values.tool||''),q:String(values.q||'')});historyOpenLog(historyLogSession);},
 clearFilters:()=>{Object.assign(historyLogFilter,{kind:'',tool:'',q:''});historyFilterKey+=1;historyOpenLog(historyLogSession);},
 newer:()=>historyOpenLog(historyLogSession,Math.max(0,historyLogOffset-300)),logOlder:()=>historyOpenLog(historyLogSession,historyLogNextOffset??0),
};
historyRenderDock();
if(historyDock){
 if(SERVED){if(historySetTimeout)historySetTimeout(historyRefresh,0);else historyRefresh();if(typeof globalThis.setInterval==='function')globalThis.setInterval(()=>{if(!document.hidden)historyRefresh();},30000);}
 else{historyRenderDock('Open the locally served Vizzer to see session history.');}
}

export {
  drawSessionHistory, historyDate, historyDoubleClick, historyQueueClick, historySession,
  historyTrailAtPointer, hitSessionHistory,
};

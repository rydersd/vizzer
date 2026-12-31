import {
  downstreamRoutes, hasActivityCount, linkLabels, nodeInspector, setLinkLabels, setNodeInspector,
  setNodePathPreview,
} from "./fui.js";
import {
  ACCEPTED_PLAN, REPO, ROLE_LABELS, dependencyFocus, enterClusterFocus, freshWork, historicalQuestions, lens,
  nbr, nodeBelongsToGroup, nodeById, ownerCourseText, ownerDecisions, ownerImpactText, ownerQuestions,
  progressOpacity, progressText, questionNavFocusId, questionTargetsStory, relKey, relNbr, sel,
  setQuestionNavFocusId, versionChannelName, versionOpacity, visible,
} from "./state.js";
import { renderStoryMarkdown } from "./markdown.js";
import { openStoryReader } from "./story_reader.js";
import {
  clearRailContext, deliveryNodes, foundationRemaining, groupProgressDetails, nodeHierarchyPath,
  structuralKindLabel, structuralTitle,
} from "./filters.js";
import {
  defaultDiscussionProvider, discussionContext, discussionError, discussionMessages, discussionQueuePosition,
  draftAnswer, draftHasComments, keepRevisionDraft, openCommentPanels, openQuestionEditor,
  persistQuestionDrafts, preflightDiscussionAuthority, questionContext, questionDrafts, questionEditor,
  questionError, questionNotes, questionStatusText, questionSubmissionError, questionSubmissionPending,
  questionToken, reconcileAcceptedDecisions, recordQuestionAnswers, reviseDrafts, revisionSource,
  setQuestionSubmissionError, setQuestionSubmissionPending, sizeQuestionInput, submitRevision,
  testingPlanDraft, viewsBehindNote,
} from "./questions.js";
import {
  planAnalysis, planContext, planDraft, planError, planRationale, setPlanAnalysis, setPlanError,
  setPlanRationale,
} from "./planning.js";
import {
  activePlanningArea, activeTestDesignRequest, areaDrafts, areaPending, areaRequest, dbody, dismissDossier,
  dossier, dossierFooter, nodeTestReviews, openHierarchyDetails, openNode, queueTestDesignRequest,
  storyDeepLink, storyNeedsTestReview,
} from "./dossier.js";
import { workNavigationIndexes } from "./work_navigation.js";
import {
  announceOwnerQuestion, focusOwnerQuestionCard, navigateOwnerQuestion, questionNavigatorState,
} from "./question_navigation.js";
import { capabilityTitle, cv, selectedLinkItems } from "./canvas.js";

// ---- plain panel models and the React action bridge ----
// Rules and durable state stay in the page scripts. This file only presents
// those values as plain data and gives React stable functions that call them.
const revisionStatuses=new Map(),revisionPending=new Set();
const areaViews=new Map();
let questionSubmissionStatus='',planPanelPending='';

function markdownModel(content,className='storymd',as='div'){
  return{html:renderStoryMarkdown(content),className,as};
}
function storyFactsModel(n){
  const values=[['Status',n.st||n.g],['Release',n.r],['Group',n.e||n.c],['Next',n.nextAction],
    ['Blockers',Array.isArray(n.blockers)?n.blockers.join(' · '):n.blockers],['Source',n.p||n.id]];
  return values.filter(([,value])=>value).map(([name,value])=>({name,value}));
}
function activityModel(n,records,events){
  const entries=records.map(w=>({at:w.updatedAt,title:[w.agent,w.state,freshWork(w)?'live':w.state==='active'?'stale':''].filter(Boolean).join(' · '),
    detail:[w.task,w.checkpoint,w.total?w.done+'/'+w.total+' checkpoints':''].filter(Boolean).join(' · ')}));
  for(const event of events)entries.push({at:event.at,title:event.kind,detail:[event.detail,event.source].filter(Boolean).join(' · ')});
  if(n.ts)entries.push({at:new Date(n.ts*1000).toISOString(),title:'Last touched',detail:n.p});
  const amount=(count,unit)=>hasActivityCount(count)?count+' '+unit+(count===1?'':'s'):'';
  const counts=[amount(n.ac,n.ga===false?'progress event':'source commit'),amount(n.am,n.ga===false?'work record':'document mention')].filter(Boolean).join(' · ');
  entries.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  return{type:'activity',counts,entries:entries.map(entry=>({...entry,date:(entry.at||'').slice(0,10)}))};
}
function nodeInsightModel(root){
  if(nodeInspector?.root!==root)setNodePathPreview(null);
  setLinkLabels([]);
  const nodes=DATA.nodes,n=nodes[root],open=i=>nodes[i].g!=='shipped';
  const inputs=[...new Set(nbr[root].up)],outputs=[...new Set(nbr[root].dn)];
  const pending=inputs.filter(open),children=outputs.filter(open),parents=downstreamRoutes(root);
  const indirect=[...parents.keys()].filter(i=>i!==root&&parents.get(i)!==root&&open(i));
  const otherInputs=i=>nbr[i].up.filter(j=>j!==root&&open(j)).length;
  const questions=i=>ownerQuestions(i).length;
  const work=i=>(nodes[i].aw||[]).map(j=>DATA.work[j]).filter(freshWork);
  const rank=(a,b)=>otherInputs(a)-otherInputs(b)||questions(b)-questions(a);
  const plural=(count,label)=>count+' '+label+(count===1?'':'s');
  const stories={};
  const row=(i,kind)=>{
    const item=nodes[i],facts=[],others=otherInputs(i),route=[i];
    if(!open(i))facts.push({text:'Shipped',emphasis:true});
    else if(kind==='out'){
      if(!others&&open(root))facts.push({text:'Last open prerequisite is this story',emphasis:true});
      else if(others)facts.push({text:plural(others,'other open input')});
      else facts.push({text:'All prerequisites shipped'});
    }else if(kind==='in'){
      if(others)facts.push({text:plural(others,'open input')});
      else if(!nbr[i].up.includes(root))facts.push({text:'No open prerequisites',emphasis:true});
    }else if(kind==='far'){
      while(route[0]!==root)route.unshift(parents.get(route[0]));
      facts.push({text:(route.length-1)+' links away via '+nodes[route[1]].t});
    }
    if(kind==='in')route.push(root);
    if(kind==='out')route.unshift(root);
    if(questions(i))facts.push({text:plural(questions(i),'owner question')});
    if(work(i).length)facts.push({text:'Active work'});
    if(item.c!==n.c)facts.push({text:capabilityTitle(item.c)});
    if(!visible(item))facts.push({text:'Outside filters'});
    if(open(i))facts.push({text:item.st||item.g});
    stories[String(i)]={index:i,title:item.t,summary:item.summary||'',path:route.map(j=>nodes[j].t),storyFacts:storyFactsModel(item)};
    return{index:i,title:item.t,facts,route};
  };
  const label=text=>({type:'label',text});
  const more=(items,kind)=>items.length?{type:'more',summary:plural(items.length,'indirect unshipped dependent'),rows:items.map(i=>row(i,kind))}:null;
  const branch=(items,kind)=>items.length?{type:'branch',direction:kind==='in'?'incoming':'outgoing',rows:items.map(i=>row(i,kind))}:null;
  const list=(title,indices,kind)=>indices.length?{type:'list',title,rows:indices.map(i=>row(i,kind))}:null;
  const flow=[];
  if(inputs.length||outputs.length){
    pending.sort(rank);children.sort(rank);
    for(const i of pending)linkLabels.push({i,input:true,label:'NEEDS'});
    for(const i of children)linkLabels.push({i,input:false,label:open(root)&&!otherInputs(i)?'LAST OPEN INPUT FOR':'PREREQUISITE FOR'});
    if(pending.length)flow.push(label('Open prerequisites'),branch(pending,'in'));
    const summary=inputs.length?`Prerequisites shipped · ${inputs.length-pending.length} / ${inputs.length}`:'No recorded prerequisites';
    flow.push({type:'root',text:summary+(inputs.length?' →':''),display:inputs.length?'inputs':''});
    if(outputs.length)flow.push({type:'display-label',display:'impact',text:`Unshipped dependents · ${children.length} / ${outputs.length} →`},branch(children,'out'));
    const indirectBlock=more(indirect,'far');if(indirectBlock)flow.push(indirectBlock);
  }else if(n.group&&!n.foundation&&n.role!=='reference'){
    const peers=nodes.flatMap((item,i)=>i!==root&&item.group===n.group&&!item.foundation&&(questions(i)||work(i).length||item.g==='buggap')?[i]:[]);
    if(peers.length)flow.push(label('In this group · work, bugs or questions'),branch(peers,'peer'));
  }
  if(questions(root))flow.push({type:'note',display:'questions',className:'path-note path-questions',text:`${plural(questions(root),'unanswered owner question')} →`});
  const current=work(root)[0];
  if(current)flow.push({type:'note',display:'activity',className:'path-note',text:`Active · ${current.checkpoint||current.task||current.agent||''} →`});
  const pages={},tabs=[];
  if(flow.length){pages.flow=flow.filter(Boolean);tabs.push({key:'flow',title:'Overview'});}
  const shipped=items=>items.filter(i=>!open(i));
  if(inputs.length){pages.inputs=[list('Still open',pending,'in'),list('Shipped',shipped(inputs),'in')].filter(Boolean);tabs.push({key:'inputs',title:`Inputs · ${inputs.length}`});}
  if(outputs.length){
    const remaining=children.filter(i=>open(root)&&!otherInputs(i));
    pages.impact=[list('Only this input remains',remaining,'out'),list(open(root)?'Other open inputs':'Direct · unshipped',children.filter(i=>!open(root)||otherInputs(i)),'out'),list('Further downstream · unshipped',indirect,'far'),list('Already shipped',shipped(outputs),'out')].filter(Boolean);
    tabs.push({key:'impact',title:`Impact · ${children.length+indirect.length}`});
  }
  const inGroup=!inputs.length&&!outputs.length&&n.group?nodes.flatMap((item,i)=>i!==root&&item.group===n.group&&!item.foundation?[i]:[]):[];
  if(inGroup.length){pages.group=[list('Unshipped peers',inGroup.filter(open),'peer'),list('Shipped peers',shipped(inGroup),'peer')].filter(Boolean);tabs.push({key:'group',title:`Group · ${inGroup.length}`});}
  if(questions(root)){pages.questions=[{type:'questions',questions:ownerQuestions(root).map(q=>({id:q.id,prompt:q.prompt}))}];tabs.push({key:'questions',title:`Questions · ${questions(root)}`});}
  const records=(n.aw||[]).map(j=>DATA.work[j]).filter(Boolean),events=n.pg?.events||[];
  if(records.length||events.length||n.ts||hasActivityCount(n.ac)||hasActivityCount(n.am)){pages.activity=[activityModel(n,records,events)];tabs.push({key:'activity',title:'Activity'});}
  if(!flow.length||tabs.length===1){pages.context=[{type:'facts',facts:storyFactsModel(n)}];tabs.push({key:'context',title:'Details'});}
  const first=pages.flow?'flow':pages.context?'context':Object.keys(pages)[0];
  setNodeInspector({root,inspect:(i,route)=>{
    const inspected=row(i,route[0]===root?'out':'in');inspected.route=route;
    window.dispatchEvent(new CustomEvent('vizzer-panel-inspect',{detail:inspected}));
  }});
  return{root,pages,tabs,first,stories};
}

// A comment that has words starts open; after that the reader's own choice holds.
function commentPanelOpen(questionId,optionId,draft){
  const key=`${questionId}\u0000${optionId}`;
  if(openCommentPanels.has(key))return openCommentPanels.get(key);
  return Boolean(((optionId?draft.comments?.[optionId]:draft.comment)||'').trim());
}
function questionStoryModel(q){
  if(!q.storyId)return{mode:'missing'};
  return{mode:SERVED?'served':'static',id:q.storyId,slug:String(q.storyId).replace(/^story:/,'')};
}
function questionPanelModel(q){
  const draft=testingPlanDraft(q);questionDrafts.set(q.id,draft);
  persistQuestionDrafts();
  const writable=Boolean(SERVED&&questionContext&&!questionError);
  const ready=(draft.kind==='option'&&draft.optionId)||(draft.kind==='freeform'&&draft.text.trim())||draftHasComments(draft);
  const status=!SERVED?'Read-only file · run vizzer serve to answer':questionError||(!questionContext?'Loading answer authority…':questionStatusText(draft));
  const openComments=(q.options||[]).flatMap(option=>commentPanelOpen(q.id,option.id,draft)?[option.id]:[]);
  if(commentPanelOpen(q.id,'',draft))openComments.push('');
  return{id:q.id,token:questionToken(q),owner:q.owner,prompt:q.prompt,options:q.options||[],recommendation:q.recommendation,
    recommendationLabel:q.options.find(option=>option.id===q.recommendation.optionId)?.label||q.recommendation.optionId,
    falsifier:q.falsifier,evidence:q.evidence||[],problems:q.problems||[],testingPlan:q.testingPlan||[],draft,writable,
    ready:Boolean(ready),status,note:questionNotes.get(q.id)||'',openComments,story:questionStoryModel(q),pending:questionSubmissionPending};
}

function decisionPanelModel(decision){
  const q=decision.question||decision;
  const chosen=decision.kind==='option'?q.options?.find(option=>option.id===decision.optionId)?.label||decision.optionId:decision.text;
  const comments=[];
  if(decision.comment)comments.push({label:'On the question',text:decision.comment});
  for(const [optionId,text] of Object.entries(decision.optionComments||{}))comments.push({label:'On '+(q.options?.find(option=>option.id===optionId)?.label||optionId),text});
  let revise=null;
  if(SERVED){
    const draft=reviseDrafts.get(q.id),shown=draft||decision,optionComments=shown.comments||shown.optionComments||{};
    revise={open:Boolean(draft),token:`revise-${String(q.id).replace(/[^a-z0-9]+/gi,'-')}`,kind:shown.kind||'',optionId:shown.optionId||'',
      text:draft?draft.text:decision.kind==='freeform'?decision.text||'':'',comment:shown.comment||'',comments:optionComments,
      includedCaseIds:shown.includedCaseIds||[],status:revisionStatuses.get(q.id)||'',pending:revisionPending.has(q.id)};
  }
  return{...decision,question:{...q,testingPlan:q.testingPlan||[],options:q.options||[]},chosen,chosenHtml:decision.kind==='option'?'':renderStoryMarkdown(chosen||''),
    comments,superseded:decision.superseded||[],note:questionNotes.get(q.id)||'',revise};
}

function planningPanelModel(n){
  if(!n.id||n.foundation)return null;
  const i=nodeById.get(n.id),acceptedCourse=ownerCourseText(i),impact=ownerImpactText(i);
  const ownerLabel=ACCEPTED_PLAN.author==='owner'?'owner':(ACCEPTED_PLAN.author||'owner');
  const common={storyId:n.id,acceptedCourse,impact,ownerLabel};
  if(!SERVED){
    const labels=[];
    if((ACCEPTED_PLAN.promote||[]).includes(n.id))labels.push('promoted');
    if((ACCEPTED_PLAN.defer||[]).includes(n.id))labels.push('deferred');
    const oi=(ACCEPTED_PLAN.order||[]).indexOf(n.id);if(oi>=0)labels.push(`course #${oi+1}`);
    return{...common,mode:'static',revision:ACCEPTED_PLAN.revision||0,labels};
  }
  if(planError)return{...common,mode:'error',error:planError};
  if(!planContext||!planDraft)return{...common,mode:'loading'};
  const a=planAnalysis;
  const result=!a?'':[
    `new prerequisites: ${a.delta.newPrerequisites.length?a.delta.newPrerequisites.join(', '):'none'}`,
    `ready uptake: ${a.recommendations.after.length?a.recommendations.after.join(', '):'none'}`,
    `pushed out: ${a.recommendations.displaced.length?a.recommendations.displaced.join(', '):'none'}`,
    `V1 targets deferred: ${a.opportunityCost.displacedCurrentV1Targets.length?a.opportunityCost.displacedCurrentV1Targets.join(', '):'none'}`,
    `releases affected: ${a.releaseImplications.affectedReleases.length?a.releaseImplications.affectedReleases.join(', '):'none'}`,
    ...(a.warnings||[]).map(value=>'warning: '+value),
  ].join('\n');
  return{...common,mode:'ready',revision:planContext.overlay.revision,promoted:planDraft.promote.includes(n.id),
    deferred:planDraft.defer.includes(n.id),first:planDraft.order[0]===n.id,rationale:planRationale,result,
    canApply:Boolean(a),pending:planPanelPending};
}

function storyLocationModel(n){
  if(typeof nodeHierarchyPath!=='function')return null;
  const path=nodeHierarchyPath(n),levels=[path.root,...path.groups].filter(Boolean);
  if(!levels.length)return null;
  const crumbs=levels.map(group=>({id:group.id,kind:structuralKindLabel(group.kind)||'group',title:group.parent?structuralTitle(group):group.title}));
  const inner=path.groups[path.groups.length-1]||path.root;
  const siblings=inner?deliveryNodes.filter(node=>nodeBelongsToGroup(node,inner.id)):[];
  const progress=inner&&siblings.length?`${siblings.filter(node=>node.g==='shipped').length}/${siblings.length} shipped in this ${structuralKindLabel(inner.kind)||'group'}`:'';
  return{crumbs,progress,capability:n.c};
}
function storyJourneyModel(index){
  const links=[];
  for(const plan of DATA.journeys?.plans||[])for(const step of plan.steps){
    if(!step.checks.some(check=>check.node===index))continue;
    links.push({href:`#journeys?plan=${encodeURIComponent(plan.id)}&step=${encodeURIComponent(step.id)}&mode=task`,text:`${plan.title} · ${step.action}`});
  }
  return links;
}
function testReviewModels(i){
  return nodeTestReviews(i).slice().reverse().map((packet,index)=>{
    const fields=[['Goal',packet.goal],['Selectors',packet.selectors],['Bounds',packet.bounds],['Evidence',packet.evidence],['Defect',packet.defect],
      ['Challenge',packet.challenge],['Opportunity',packet.opportunity],['Source boundary',packet.sourceBoundary],['Falsifiers',packet.falsifiers],
      ['Environment',packet.environment],['Executor',packet.executor],['Current phase',packet.phase],['Elapsed',packet.elapsed],
      ['Reviewer',packet.reviewer],['Reviewer session',packet.reviewerSession],['Reviewed at',packet.reviewedAt]];
    return{...packet,key:`${packet.createdAt||''}-${index}`,storyId:DATA.nodes[i].id,
      designGate:packet.risk==='A'?'':packet.verdict==='PASS'?'approved':'rejected',
      facts:fields.filter(([,value])=>value).map(([label,value])=>({label,value})),bodyHtml:renderStoryMarkdown(packet.body)};
  });
}
function createTestModel(i){
  const n=DATA.nodes[i];if(!storyNeedsTestReview(n)||nodeTestReviews(i).length)return null;
  const queued=activeTestDesignRequest(n.id,discussionContext?.queue);
  return queued?{queued:true,provider:queued.provider,fingerprint:queued.fingerprint.slice(0,12)}:{queued:false,index:i};
}
function storyFactModels(i,n){
  const touched=n.ts?new Date(n.ts*1000).toISOString().slice(0,10):'—';
  const trail=lens.progress?progressText(n):'',size=n.size;
  const facets=Object.entries(n.facets||{}).map(([name,values])=>`${name}: ${(values||[]).join(', ')}`).join(' · ');
  const facts=[['role',ROLE_LABELS[n.role||'delivery']||n.role||'delivery'],['area',(n.c||'uncategorized').replace(/-/g,' ')]];
  if(facets)facts.push(['facets',facets]);if((n.tags||[]).length)facts.push(['tags',n.tags.join(', ')]);
  facts.push(['epic',n.e],['release',n.r||'—'],['activity',`${n.ac} spec commit${n.ac===1?'':'s'} · ${n.am} doc mention${n.am===1?'':'s'}`],
    ['visual',`${Math.round(progressOpacity(n)*100)}% fill progress · ${relKey(n)} ${Math.round(versionOpacity(n)*100)}% version ${versionChannelName(n)}`],['touched',touched]);
  if(trail)facts.push(['progress',trail]);
  if(size?.state==='known'&&size.size>=1&&size.size<=5){
    facts.push(['size',`${size.size} ${['','tiny','small','medium','large','very large'][size.size]}`]);
    if(size.size===5)facts.push(['', 'May need splitting']);
    for(const key of ['effort','complexity','risk'])if(size[key]!=null)facts.push([key,String(size[key])]);
    if(size.reason)facts.push(['why this size',size.reason]);
    facts.push(['size from',size.source==='written'?'written in the story':'estimated by a model']);
    if(size.stale)facts.push(['', 'out of date: the story changed since']);
  }else if(size?.state==='cannot-tell'&&n.g!=='shipped'){
    facts.push(['size',"Size can't be estimated yet. Still open: "+(size.open||[]).join(' · ')]);
    if(size.reason)facts.push(['why this size',size.reason]);
    facts.push(['size from','estimated by a model']);
    if(size.stale)facts.push(['', 'out of date: the story changed since']);
  }else if(DATA.hasSizes&&n.g!=='shipped'&&(n.role||'delivery')==='delivery')facts.push(['size','Size not estimated yet']);
  const assessment=n.assess;
  if(assessment){
    const range=assessment.range?assessment.range.filter(Boolean).join('–'):'?';
    const burden=Object.entries(assessment.dimensions||{}).map(([name,value])=>`${name} ${value.band||'?'} (${value.provenance||'unknown'})`).join(' · ');
    const measured=assessment.burdenEstablished===true?`${assessment.band||'unassessed'} · `
      :`unassessed · authored-appetite proxy ${assessment.appetiteBand||'?'} · `;
    facts.push(['delivery size',`${measured}${assessment.uncertainty||'U3'} · plausible ${range}${assessment.burdenEstablished===true?` · ${assessment.provenance||'unknown'}`:''}`],
      ['authored appetite',assessment.rawAuthoredAppetite||'—'],['burden',burden||'dimensions not established'],
      ['structural impact',`${assessment.targetReach||0} target(s) · ${assessment.immediateUnlock||0} immediate unlock(s) · ${assessment.frontierReach||0} frontier · ${assessment.impactProvenance||'unknown'}`],
      ['parallel safety',`${assessment.parallel||'unknown'}${assessment.lane?' · '+assessment.lane+' lane':''}`]);
    const evidence=(assessment.evidence||[]).slice(0,4).join(' · '), unknowns=(assessment.unknowns||[]).slice(0,4).join(' · ');
    if(evidence)facts.push(['assessment evidence',evidence]);if(unknowns)facts.push(['assessment unknowns',unknowns]);
  }
  if(lens.delivery&&n.ps!=null)facts.push(['priority',`#${n.pr} · ${n.ps} · ${n.pu||0} target dependents`],['why',n.pw||'']);
  if(lens.delivery&&n.dr!=null)facts.push(['known-reach rank',`#${n.dr} · ${n.dt||0} V1 targets · ${n.dd||0} downstream · ${n.dl==='bug-against'?'linked contract':'story-only estimate'}`],['known graph reach',n.dw||'']);
  return{facts:facts.map(([label,value])=>({label,value})),trail};
}
function dependencyModels(i){
  const groups=[],add=(label,items)=>{if(items.length)groups.push({label,items});};
  const hard=(list)=>list.map(index=>({index,group:DATA.nodes[index].g,text:DATA.nodes[index].t}));
  const relation=(list,incoming=false)=>list.map(([index,kind])=>({index,group:DATA.nodes[index].g,text:incoming?`${kind.replace(/_/g,' ')} by: ${DATA.nodes[index].t}`:`${kind.replace(/_/g,' ')}: ${DATA.nodes[index].t}`}));
  if(dependencyFocus)add('all hard dependencies',hard([...dependencyFocus.indices].filter(index=>index!==i)));
  if(lens.structure){add('depends on',hard(nbr[i].up));add('unblocks',hard(nbr[i].dn));add('lineage',relation(relNbr[i].out));add('reverse lineage',relation(relNbr[i].inc,true));}
  return groups;
}

function storyFooterModel(n,questions){
  if(n.role==='reference')return null;
  const provider=defaultDiscussionProvider(n),queued=discussionQueuePosition(n.id);
  const discussionStatus=discussionMessages.get(n.id)||discussionError||(
    queued?`Queued #${queued.index+1} · ${queued.provider}`:
    !SERVED?'Read-only file · run vizzer serve to queue discussion':
    !discussionContext?'Loading discussion queue…':`Default · ${provider} (last relevant touch)`);
  const ready=questions.filter(q=>q.ready).length,total=questions.length;
  const countText=total===1?(ready?'Selected · ready to answer':'0 of 1 ready'):`${ready} selected · ${total-ready} remaining`;
  return{provider,discussionStatus,discussionReady:Boolean(discussionContext),discussionBusy:String(discussionStatus).startsWith('Queuing'),
    questionCount:total,queueStatus:questionSubmissionPending?(questionSubmissionStatus||'Providing answers…'):(questionSubmissionError||countText),
    canSubmit:Boolean(questionContext&&ready===total&&!questionSubmissionPending),pending:questionSubmissionPending,viewsBehind:viewsBehindNote};
}
function storySectionsModel(n){
  if(n.foundation)return[];
  const sections=[];
  if(n.blockers)sections.push({key:'blockers',title:'Declared blockers',className:'reviewsteps declaredblockers',content:renderStoryMarkdown(n.blockers)});
  if(n.nextAction)sections.push({key:'next-action',title:'Next action',className:'reviewsteps nextaction',content:renderStoryMarkdown(n.nextAction)});
  sections.push({key:'review-steps',title:'Review steps',className:'reviewsteps',content:n.rs?renderStoryMarkdown(n.rs):'',missing:'No review steps written yet for this item.'});
  sections.push({key:'acceptance',title:'Acceptance criteria',className:'storyaccordion acceptance',accordion:true,open:true,content:n.acx?renderStoryMarkdown(n.acx):'',missing:'No acceptance criteria written yet for this item.'});
  sections.push({key:'definition-of-done',title:'Definition of done',className:'storyaccordion acceptance',accordion:true,open:false,content:n.dod?renderStoryMarkdown(n.dod):'',missing:'No definition of done written yet for this item.'});
  if(SERVED&&n.id)sections.push({key:'full-story',title:'Full story',className:'storyaccordion',accordion:true,open:false,full:true,storyId:n.id});
  return sections;
}
function storyLinkModels(n,{reference=false}={}){
  if(reference)return n.h?[{kind:'link',key:'document-source',href:n.h,target:'_blank',rel:'noopener',text:'Open source document'}]:[];
  const links=[];
  if(n.h&&!SERVED)links.push({kind:'link',key:'markdown',href:n.h,text:'open Markdown',external:true});
  // Markdown opens here; only a file this page cannot show goes to its own app.
  if(n.id&&SERVED)links.push({kind:!n.p||/\.md$/i.test(n.p)?'read':'open',key:'open',id:n.id});
  if(DATA.root&&n.p)links.push({kind:'link',key:'obsidian',href:'obsidian://open?path='+encodeURIComponent(DATA.root+'/'+n.p),text:'obsidian'});
  if(REPO&&n.p)links.push({kind:'link',key:'source',href:REPO+n.p,target:'_blank',rel:'noopener',text:'source',external:true});
  return links;
}
function panelStoryModel(i,insight=nodeInsightModel(i)){
  const n=DATA.nodes[i],unresolved=ownerQuestions(i),questions=unresolved.map(questionPanelModel);
  const {facts,trail}=storyFactModels(i,n);
  const active=workNavigationIndexes('active').length,recent=workNavigationIndexes('recent').length;
  dossier.setAttribute('aria-keyshortcuts',active||recent?'ArrowLeft ArrowRight ArrowUp ArrowDown':'');
  const work=lens.activity?(n.aw||[]).map(index=>DATA.work[index]).filter(Boolean).map(entry=>{
    const stale=Date.now()>=Date.parse(entry.staleAt),progress=entry.total?`${entry.done}/${entry.total} checkpoints`:'0/0 checkpoints (not estimated)';
    return{...entry,stale,progress,stateText:[entry.state,stale?'stale':''].filter(Boolean).join(' · '),checkpoint:entry.checkpoint?' · now: '+entry.checkpoint:''};
  }):[];
  const decisions=ownerDecisions(i).map(decisionPanelModel);
  const historical=historicalQuestions(i).map(q=>({...q}));
  const reference=n.role==='reference';
  const sections=reference?(SERVED&&n.id?[{key:'full-story',title:'Document',className:'storyaccordion',accordion:true,open:true,full:true,storyId:n.id}]:[]):storySectionsModel(n);
  const summary=n.summary||trail||'';
  return{kind:'story',key:n.id||String(i),index:i,node:{...n,canEdit:Boolean(SERVED&&n.id?.startsWith('story:'))},
    identity:{title:n.t,summary,location:storyLocationModel(n),navigator:questionNavigatorState(i),
      pills:[{text:n.st,background:`var(--${n.g},var(--faint))`},...(n.rec?[{text:'next step',background:'var(--accent)',icon:'star-fill'}]:[])],
      navigationHint:{active,recent}},
    insight,journeys:storyJourneyModel(i),createTest:reference?null:createTestModel(i),testReviews:reference?[]:testReviewModels(i),
    facts:reference?[]:facts,blocker:unresolved.length?{text:`${unresolved.length} owner decision${unresolved.length===1?'':'s'} must be resolved before this story is dispatchable. Select an option below or suggest something else.`}:null,
    work:reference?[]:work,questions:reference?[]:questions,decisions:reference?[]:decisions,historicalQuestions:reference?[]:historical,
    planning:reference?null:planningPanelModel(n),deepLink:n.id?storyDeepLink(n.id):'',sections,links:storyLinkModels(n,{reference}),
    dependencies:reference?[]:dependencyModels(i),linkList:selectedLinkItems(i),reference,fullStory:Boolean(SERVED&&n.id),footer:storyFooterModel(n,questions)};
}

function panelGroupModel(groupId){
  const group=(DATA.groups||[]).find(candidate=>candidate.id===groupId);if(!group)return null;
  const nodes=deliveryNodes.filter(node=>nodeBelongsToGroup(node,groupId));
  const shipped=nodes.filter(node=>node.g==='shipped').length,progress=groupProgressDetails(nodes);
  const stuck=nodes.flatMap(node=>{
    const index=DATA.nodes.indexOf(node),work=(node.aw||[]).map(workIndex=>DATA.work[workIndex]).filter(entry=>entry?.state==='blocked');
    const unmet=(DATA.edges||[]).filter(([from,to])=>to===index&&DATA.nodes[from]?.g!=='shipped').map(([from])=>DATA.nodes[from]?.t).filter(Boolean);
    if(!node.blockers&&!work.length&&!unmet.length)return[];
    return[{id:node.id,index,title:node.t,status:node.st,blockers:node.blockers?renderStoryMarkdown(node.blockers):'',work,unmet,nextAction:node.nextAction?renderStoryMarkdown(node.nextAction):''}];
  });
  const remaining=typeof foundationRemaining==='function'?foundationRemaining(nodes):0;
  const tier=group.foundationTier?` · Foundation tier ${group.foundationTier}`:'';
  return{kind:'group',key:group.id,identity:{title:group.title,summary:structuralKindLabel(group.kind)+tier},remaining,shipped,total:nodes.length,progress,stuck,
    purpose:markdownModel(group.purpose||group.summary||'No purpose has been recorded for this group.'),
    plans:markdownModel(group.plans||'No candidate plans have been recorded for this group.'),
    source:group.h?{href:group.h,label:structuralKindLabel(group.kind)}:null};
}

function panelAreaModel(id){
  const view=areaViews.get(id);
  if(!view)return{kind:'area',key:id,id,loading:true,identity:{title:'Capability planning'}};
  if(view.error)return{kind:'area',key:id,id,error:view.error,identity:{title:'Capability planning'}};
  const area=view.data;
  return{kind:'area',key:id,id,identity:{title:area.title,summary:`${area.project} · Capability planning`},
    purpose:{html:`<h3>Purpose</h3>${renderStoryMarkdown(area.purpose||'Purpose has not been recorded.')}`,className:'areapurpose storymd',as:'section'},
    plans:markdownModel(area.plans||'No plans recorded yet.','structurebody storymd'),storageNote:area.storageNote,
    messages:(area.messages||[]).map(message=>({...message,createdAtText:new Date(message.createdAt).toLocaleString()})),pending:area.pending,
    draft:areaDrafts.get(id)||'',busy:Boolean(view.busy),status:view.status||''};
}

function panelModel(kind,value){
  if(kind==='story')return panelStoryModel(value);
  if(kind==='group')return panelGroupModel(value);
  if(kind==='area')return panelAreaModel(value);
  return null;
}
let storyShown=null; // the last story model drawn
function showPanel(model,actions=panelActions){
  storyShown=model?.kind==='story'?model:null;
  if(model&&window.VizzerReact?.renderPanel)window.VizzerReact.renderPanel(model,actions);
  return model;
}
function drawPanel(kind,value){return showPanel(panelModel(kind,value));}
// A reply may arrive after the reader has moved on: it must not take the panel back.
function redrawArea(id){
  if(activePlanningArea===id&&dossier.classList.contains('open'))drawPanel('area',id);
}

function liveQuestion(id){return(DATA.questions||[]).find(question=>question.id===id);}
function mutableQuestionDraft(id){
  const q=liveQuestion(id),draft=testingPlanDraft(q||{id});questionDrafts.set(id,draft);return draft;
}
// The reader's own edit: only the drawing changes, not the place, the announcement
// or the story's relations, which take a walk over every story.
function redrawStory(){
  if(sel>=0)showPanel(panelStoryModel(sel,storyShown?.index===sel?storyShown.insight:undefined));
}
function mutateQuestion(id,change){
  setQuestionSubmissionError('');const draft=mutableQuestionDraft(id);change(draft);persistQuestionDrafts();redrawStory();
}
async function enqueueDiscussion(storyId,provider){
  const n=DATA.nodes.find(node=>node.id===storyId);if(!n||!discussionContext)return;
  provider=provider||defaultDiscussionProvider(n);
  discussionMessages.set(n.id,`Queuing at top · ${provider}…`);redrawStory();
  try{
    const authority=await preflightDiscussionAuthority();
    const liveQuestions=(authority.questions||[]).filter(question=>questionTargetsStory(question,n.id)).map(question=>({id:question.id,fingerprint:question.fingerprint}));
    const response=await fetch('/api/discussions/queue',{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':discussionContext.csrfToken},body:JSON.stringify({
      expectedRevision:discussionContext.queue.revision,provider,storyId:n.id,questions:liveQuestions,
    })});
    const body=await response.json();if(!response.ok)throw new Error(body.error||'discussion queue failed');
    discussionContext.queue=body.queue;discussionMessages.set(n.id,body.changed?`Queued first · ${provider}`:`Already first · ${provider}`);redrawStory();
  }catch(error){discussionMessages.set(n.id,error.message||String(error));redrawStory();dossierFooter.querySelector('[data-chat-primary]')?.focus();}
}
function applyAreaData(id,data){
  const pending=areaPending.get(id);
  if(pending&&data.messages.some(message=>message.id===pending.id&&message.author==='Owner'&&message.text===pending.text)){
    if((areaDrafts.get(id)||'').trim()===pending.text)areaDrafts.delete(id);
    areaPending.delete(id);
  }
  const view=areaViews.get(id)||{};
  // A failed send stays on screen until the discussion itself changes.
  if(JSON.stringify(view.data?.messages)!==JSON.stringify(data.messages))view.status='';
  view.data=data;view.error='';areaViews.set(id,view);
}
function scheduleAreaPoll(id,ticket){
  setTimeout(async()=>{
    if(ticket!==areaRequest||activePlanningArea!==id||!dossier.classList.contains('open'))return;
    try{const response=await fetch('/api/area-chat/'+encodeURIComponent(id));if(response.ok){applyAreaData(id,await response.json());drawPanel('area',id);}}catch(_){}
    if(ticket===areaRequest&&activePlanningArea===id&&dossier.classList.contains('open'))scheduleAreaPoll(id,ticket);
  },5000);
}

const panelActions={
  // The pressed button goes with the old story: the map takes the keyboard rather than the page's start.
  openNode:index=>{openNode(index);if(document.activeElement===document.body)cv.focus({preventScroll:true});},
  openGroup:(id,capability)=>{
    if(typeof questionEditor!=='undefined'&&questionEditor)return;
    if(typeof clearRailContext==='function')clearRailContext();
    enterClusterFocus(capability);openHierarchyDetails(id);
  },
  navigateQuestion:step=>navigateOwnerQuestion(step),
  focusQuestion:id=>{
    if(questionNavFocusId===id)return;
    setQuestionNavFocusId(id);redrawStory();announceOwnerQuestion();
  },
  scrollQuestion:id=>{
    const form=[...dbody.querySelectorAll('form[data-question-id]')].find(value=>value.dataset.questionId===id);
    form?.scrollIntoView({block:'center'});focusOwnerQuestionCard(id);
  },
  chooseQuestionOption:(id,optionId)=>mutateQuestion(id,draft=>{draft.kind='option';draft.optionId=optionId;delete draft.planChanged;}),
  chooseQuestionCustom:(id,target)=>{
    mutateQuestion(id,draft=>{draft.kind='freeform';draft.optionId='';delete draft.planChanged;});
    openQuestionEditor(id,target);
  },
  ensureQuestionCustom:id=>{
    const draft=mutableQuestionDraft(id);if(draft.kind==='freeform')return;
    mutateQuestion(id,value=>{value.kind='freeform';value.optionId='';delete value.planChanged;});
  },
  updateQuestionText:(id,text)=>mutateQuestion(id,draft=>{draft.kind='freeform';draft.optionId='';draft.text=text;delete draft.planChanged;}),
  editQuestion:(id,target)=>openQuestionEditor(id,target),
  fitQuestionText:text=>sizeQuestionInput(text),
  toggleQuestionComment:(questionId,optionId)=>{
    const key=`${questionId}\u0000${optionId??''}`;
    const opening=!commentPanelOpen(questionId,optionId??'',mutableQuestionDraft(questionId));
    openCommentPanels.set(key,opening);redrawStory();
    if(!opening)return;
    const q=liveQuestion(questionId),token=questionToken(q);
    const panelId=optionId===undefined?`${token}-qc`:`${token}-oc-${q.options.findIndex(option=>option.id===optionId)}`;
    document.getElementById(panelId)?.querySelector('textarea')?.focus();
  },
  updateQuestionComment:(id,optionId,text)=>mutateQuestion(id,draft=>{
    openCommentPanels.set(`${id}\u0000${optionId||''}`,true);
    if(optionId){
      if(text.trim()){draft.comments=draft.comments||{};draft.comments[optionId]=text;}
      else if(draft.comments){delete draft.comments[optionId];if(!Object.keys(draft.comments).length)delete draft.comments;}
    }else if(text.trim())draft.comment=text;else delete draft.comment;
  }),
  updatePlanCases:(id,caseIds,revision)=>{
    const q=revision?revisionSource(id).question:liveQuestion(id),included=new Set(caseIds);
    const ordered=(q?.testingPlan||[]).filter(testCase=>included.has(testCase.id)).map(testCase=>testCase.id);
    if(revision){keepRevisionDraft(id,{includedCaseIds:ordered});return;}
    mutateQuestion(id,draft=>{draft.includedCaseIds=ordered;draft.planEdited=true;});
  },
  submitQuestions:async()=>{
    if(!questionContext||questionSubmissionPending||sel<0)return;
    const questions=ownerQuestions(sel),forms=questions.map(q=>({dataset:{questionId:q.id}}));
    const answers=questions.map(q=>{const draft=mutableQuestionDraft(q.id);return{questionId:q.id,expectedFingerprint:q.fingerprint,answer:draftAnswer(q,draft)};});
    const ready=draft=>(draft.kind==='option'&&Boolean(draft.optionId))||(draft.kind==='freeform'&&Boolean(draft.text.trim()))||draftHasComments(draft);
    if(questions.some(q=>!ready(mutableQuestionDraft(q.id))))return;
    setQuestionSubmissionError('');setQuestionSubmissionPending(true);questionSubmissionStatus='Checking current Vizzer and question authority…';redrawStory();
    try{
      const accepted=await recordQuestionAnswers(forms,answers,{onStatus:text=>{questionSubmissionStatus=text;redrawStory();}});
      setQuestionSubmissionPending(false);questionSubmissionStatus='';reconcileAcceptedDecisions(accepted.decisions,accepted.revision,{showFromTop:true,notes:accepted.notes});
    }catch(error){
      setQuestionSubmissionPending(false);questionSubmissionStatus='';setQuestionSubmissionError(error.message||String(error));redrawStory();
      dossierFooter.querySelector('[data-question-queue] button')?.focus();
    }
  },
  updateRevision:(id,field,value)=>keepRevisionDraft(id,{[field]:value}),
  updateRevisionOptionComment:(id,optionId,value)=>keepRevisionDraft(id,{optionId,value}),
  submitRevision:(id,revision,fingerprint)=>submitRevision(id,revision,fingerprint),
  togglePlan:(field,id)=>{
    if(!planContext||!planDraft)return;
    const values=planDraft[field],index=values.indexOf(id);if(index>=0)values.splice(index,1);else values.push(id);
    const opposite=field==='promote'?'defer':'promote',other=planDraft[opposite].indexOf(id);if(other>=0)planDraft[opposite].splice(other,1);
    setPlanAnalysis(null);redrawStory();
  },
  takePlanFirst:id=>{
    if(!planContext||!planDraft)return;
    if(!(ACCEPTED_PLAN.baseTargets||[]).includes(id)&&!planDraft.promote.includes(id))planDraft.promote.push(id);
    planDraft.defer=planDraft.defer.filter(value=>value!==id);planDraft.order=planDraft.order.filter(value=>value!==id);planDraft.order.unshift(id);
    setPlanAnalysis(null);redrawStory();
  },
  updatePlanRationale:value=>{setPlanRationale(value);redrawStory();},
  analyzePlan:async()=>{
    if(!planContext||!planDraft||planPanelPending)return;planPanelPending='analyze';redrawStory();
    try{const response=await fetch('/api/plan/analyze',{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':planContext.csrfToken},body:JSON.stringify({state:planDraft})});
      const body=await response.json();if(!response.ok)throw new Error(body.error||'analysis failed');setPlanAnalysis(body.analysis);
    }catch(error){setPlanError(error.message||String(error));}finally{planPanelPending='';redrawStory();}
  },
  applyPlan:async()=>{
    if(!planContext||!planDraft||planPanelPending)return;
    const rationale=planRationale.trim();if(!rationale){document.getElementById('planreason')?.focus();return;}
    planPanelPending='apply';redrawStory();
    try{const response=await fetch('/api/plan/apply',{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':planContext.csrfToken},body:JSON.stringify({state:planDraft,expectedRevision:planContext.overlay.revision,rationale})});
      const body=await response.json();if(!response.ok)throw new Error(body.error||'course apply failed');location.reload();
    }catch(error){setPlanError(error.message||String(error));planPanelPending='';redrawStory();}
  },
  setNodePathPreview:route=>{setNodePathPreview(route);},
  dismissPanel:focusCanvas=>dismissDossier({focusCanvas}),
  copyStoryLink:async value=>{
    try{await navigator.clipboard.writeText(value);return'Copied';}
    catch(_){dbody.querySelector('.deeplink input')?.select();return'Select and copy';}
  },
  loadStoryBody:async id=>{
    try{const response=await fetch('/api/story/'+encodeURIComponent(id)+'/body');if(!response.ok)throw new Error();return{ok:true,html:renderStoryMarkdown(await response.text())};}
    catch(_){return{ok:false};}
  },
  openItem:async id=>{
    try{const response=await fetch('/api/open/'+encodeURIComponent(id),{method:'POST'});if(!response.ok)throw new Error();return'opened';}
    catch(_){return'failed';}
  },
  readItem:(id,opener)=>openStoryReader(id,opener),
  editStory:(index,opener)=>openStoryReader(DATA.nodes[index].id,opener,{edit:true}),
  createTest:(index,button)=>queueTestDesignRequest(index,button),
  queueDiscussion:(storyId,provider)=>enqueueDiscussion(storyId,provider),
  updateAreaDraft:(id,value)=>{areaDrafts.set(id,value);redrawArea(id);},
  submitAreaMessage:async id=>{
    let view=areaViews.get(id);const area=view?.data,text=(areaDrafts.get(id)||'').trim();if(!view||!area||!text||view.busy)return;
    let pending=areaPending.get(id);if(!pending||pending.text!==text){pending={id:crypto.randomUUID(),text};areaPending.set(id,pending);}
    view.busy=true;view.status='Saving…';redrawArea(id);
    try{
      const response=await fetch('/api/area-chat/'+encodeURIComponent(id),{method:'POST',headers:{'Content-Type':'application/json','X-Vizzer-CSRF':area.csrfToken},body:JSON.stringify({id:pending.id,text})});
      const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not save message');
      if((areaDrafts.get(id)||'').trim()===text)areaDrafts.delete(id);if(areaPending.get(id)===pending)areaPending.delete(id);view=areaViews.get(id)||view;view.status='';applyAreaData(id,data);
    }catch(error){view=areaViews.get(id)||view;view.status=error.message+' · Your draft is retained.';}
    finally{view.busy=false;redrawArea(id);}
  },
};

export {
  applyAreaData, areaViews, drawPanel, revisionPending, revisionStatuses, scheduleAreaPoll, showPanel,
};

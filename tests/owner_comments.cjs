// Runs the real question card and answer builder against a stub DOM.
const fs=require('fs'),path=require('path'),vm=require('vm');
const dir=path.join(__dirname,'..','src','vizzer','render','constellation');
const read=n=>fs.readFileSync(path.join(dir,n),'utf8');
const store={};
const sandbox={SERVED:true,console,questionContext:{csrfToken:'t'},location:{origin:'test://vizzer'},
  localStorage:{getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=v;}},
  document:{getElementById:()=>null},
  DATA:{questions:[{id:'question:q',n:0,storyId:'story:a',owner:'Ryder',prompt:'Where?',
    options:[{id:'paths',label:'Paths',tradeoff:'one site'},{id:'subs',label:'Subdomains',tradeoff:'three sites'}],
    recommendation:{optionId:'paths',rationale:'r'},falsifier:'f',evidence:['e'],fingerprint:'0'.repeat(64)}],decisions:[]}};
sandbox.window=sandbox;
vm.createContext(sandbox);
const esc="const esc = s => String(s).replace(/[&<>\"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));const renderStoryMarkdown=s=>String(s);";
vm.runInContext(esc+read('questions.js')+';this.api={questionCard,decisionCard,answerFromDraft,questionDrafts,questionStatusText};',sandbox);
const fail=m=>{console.error('FAIL '+m);process.exit(1);};
const q=sandbox.DATA.questions[0], api=sandbox.api;
let card=api.questionCard(q);
if((card.match(/data-option-feedback=/g)||[]).length!==2)fail('one feedback icon per option');
if(!card.includes('data-question-feedback'))fail('feedback icon on the question');
if(!card.includes('aria-label="Comment on “Paths”"'))fail('icon has an accessible name');
if(!card.includes('Suggest something else'))fail('own-words answer still offered');
if((card.match(/class="questionfeedbackpanel" id="[^"]*" hidden/g)||[]).length!==3)fail('comment boxes start closed');
api.questionDrafts.set(q.id,{kind:'',optionId:'',text:'',comment:'',comments:{subs:'Only for illmater'}});
card=api.questionCard(q);
if(!card.includes('Only for illmater'))fail('draft comment rendered');
if(!/questionfeedback has-comment[^>]*data-option-feedback="subs"/.test(card))fail('icon marks an option with a comment');
if(api.questionStatusText(api.questionDrafts.get(q.id))!=='Comments only · ready to send')fail('comments-only status');
let answer=api.answerFromDraft(q,api.questionDrafts.get(q.id));
if(answer.kind!=='freeform'||!answer.text.includes('No option chosen')||answer.optionComments.subs!=='Only for illmater'||'comment' in answer)fail('comments-only answer: '+JSON.stringify(answer));
answer=api.answerFromDraft(q,{kind:'option',optionId:'paths',text:'',comment:' Reword it ',comments:{paths:'yes',subs:'  '}});
if(answer.kind!=='option'||answer.optionId!=='paths'||answer.comment!=='Reword it'||JSON.stringify(answer.optionComments)!=='{"paths":"yes"}')fail('option answer with comments: '+JSON.stringify(answer));
answer=api.answerFromDraft(q,{kind:'option',optionId:'paths',text:'',comment:'',comments:{}});
if('comment' in answer||'optionComments' in answer)fail('no empty comment fields');
answer=api.answerFromDraft(q,{kind:'',optionId:'',text:'',comment:'Ask me again with prices',comments:{}});
if(answer.text!=='Ask me again with prices'||'comment' in answer)fail('question comment becomes text when nothing is chosen');
const done=api.decisionCard({question:q,kind:'option',optionId:'paths',comment:'c1',optionComments:{subs:'c2'},answeredAt:'x',revision:3,fingerprint:'0'.repeat(64)});
if(!done.includes('On the question</b> · c1')||!done.includes('On Subdomains</b> · c2'))fail('answered card shows comments');
console.log('owner comments: 11 checks passed');

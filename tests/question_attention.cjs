// Runs the real questions.js attention panel and card against a stub DOM.
const fs=require('fs'),path=require('path'),vm=require('vm');
const dir=path.join(__dirname,'..','src','vizzer','render','constellation');
const read=n=>fs.readFileSync(path.join(dir,n),'utf8');
const panel={hidden:true};
let attentionModel=null;
const sandbox={SERVED:false,console,location:{origin:'test://vizzer'},
  localStorage:{getItem:()=>null,setItem:()=>{}},
  document:{getElementById:id=>id==='questionattention'?panel:null},
  DATA:{
    questions:[
      {id:'question:ok',n:0,storyId:'story:a',owner:'Ryder',prompt:'Fine?',options:[{id:'a',label:'A',tradeoff:'t'},{id:'b',label:'B',tradeoff:'t'}],recommendation:{optionId:'a',rationale:'r'},falsifier:'f',evidence:['e']},
      {id:'question:no-rec',n:0,storyId:'story:a',owner:'Ryder',prompt:'Repaired?',options:[{id:'a',label:'A',tradeoff:'t'},{id:'b',label:'B',tradeoff:'t'}],recommendation:{optionId:'(not provided)',rationale:'(not provided)'},falsifier:'(not provided)',evidence:['e'],problems:['missing falsifier','missing recommendation']},
    ],
    unlistedQuestions:[{id:'question:elsewhere',storyId:'story:missing',prompt:'Where?',options:[{id:'x',label:'Option X',tradeoff:''}],reason:'story not found in this checkout: story:missing — pull main, or fix the storyId'}],
    questionAttention:'2 owner questions need attention: 1 shown with placeholder fields, 1 cannot attach to a story card (listed with the reason)',
  }};
sandbox.window=sandbox;
sandbox.VizzerReact={renderRegion:(name,model)=>{if(name==='questionattention')attentionModel=model}};
vm.createContext(sandbox);
const stateJsEsc="const esc = s => String(s).replace(/[&<>\"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));";
vm.runInContext(stateJsEsc+read('questions.js')+read('panel.js')+';this.api={renderQuestionAttention,questionPanelModel};',sandbox);
const fail=m=>{console.error('FAIL '+m);process.exit(1);};
sandbox.api.renderQuestionAttention();
if(panel.hidden)fail('attention panel stayed hidden');
if(attentionModel.summary!=='2 owner questions need attention: 1 shown with placeholder fields, 1 cannot attach to a story card (listed with the reason)')fail('count summary');
const attentionText=JSON.stringify(attentionModel);
if(!attentionText.includes('question:elsewhere')||!attentionText.includes('story not found in this checkout: story:missing'))fail('unlisted question and reason');
if(!attentionText.includes('Option X'))fail('unlisted options');
if(!attentionModel.items.some(item=>item.kind==='repaired'&&item.id==='question:no-rec'))fail('repaired question link');
if(attentionText.includes('question:ok'))fail('well-formed question listed as needing attention');
const card=sandbox.api.questionPanelModel(sandbox.DATA.questions[1]);
if(!card.problems.join().includes('missing recommendation'))fail('card names its problems');
if(card.recommendationLabel!=='(not provided)')fail('card shows missing recommendation');
if(sandbox.api.questionPanelModel(sandbox.DATA.questions[0]).problems.length)fail('well-formed card marked');
sandbox.DATA.questionAttention=null;
sandbox.api.renderQuestionAttention();
if(!panel.hidden)fail('panel hides when nothing needs attention');
if(attentionModel!==null)fail('attention model stayed mounted');
console.log('attention ok: checks passed');

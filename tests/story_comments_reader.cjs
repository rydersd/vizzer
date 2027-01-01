// Pure comment logic from story_reader.js: quote anchoring and payload shape.
const vm=require('vm');
const read=require('./constellation_node_loader.cjs').source;
const sandbox={SERVED:true,console};sandbox.window=sandbox;sandbox.document={};
vm.createContext(sandbox);
const esc="const esc = s => String(s).replace(/[&<>\"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));";
vm.runInContext(esc+read('markdown.js')+read('story_reader.js')+
  ';this.api={findQuoteSegments,storyCommentPayload,quoteOccurrenceAt,selectionQuote,carryOccurrence};',sandbox);
const {findQuoteSegments,storyCommentPayload,quoteOccurrenceAt,selectionQuote,carryOccurrence}=sandbox.api;
const fail=m=>{console.error('FAIL '+m);process.exit(1);};
const eq=(a,b,m)=>{if(JSON.stringify(a)!==JSON.stringify(b))fail(m+' '+JSON.stringify(a));};
// anchoring inside one text node
eq(findQuoteSegments(['Water moves on the page.'],'moves on'),[{node:0,start:6,end:14}],'single node');
// across inline elements, no separator
eq(findQuoteSegments(['Water ','moves',' on'],'Water moves on'),[{node:0,start:0,end:6},{node:1,start:0,end:5},{node:2,start:0,end:3}],'across nodes');
// across blocks: selection text has a newline where the DOM has none
eq(findQuoteSegments(['First para','Second para'],'First para\nSecond para').length,2,'across blocks');
// whitespace differences are tolerated; absence is null
eq(findQuoteSegments(['a   b\n c'],'a b c'),[{node:0,start:0,end:8}],'whitespace');
eq(findQuoteSegments(['nothing here'],'missing passage'),null,'unanchored');
eq(findQuoteSegments(['abc'],'  '),null,'blank quote');
// payload
const p=storyCommentPayload({storyId:'story:a',path:'p.md',questionId:'question:q',quote:'q'.repeat(2500),heading:'H',comment:'  hi  '});
eq([p.storyId,p.path,p.questionId,p.heading,p.comment],['story:a','p.md','question:q','H','hi'],'payload fields');
if(p.quote.length!==2000)fail('quote capped at 2000');
if(!/^\d{4}-\d\d-\d\dT/.test(p.clientTime))fail('client time ISO');
if('questionId' in storyCommentPayload({storyId:'s',path:'p',quote:'q',heading:'',comment:'c'}))fail('no question id omitted');
// PR #37 review: repeated prose anchors to the selected occurrence, not the first.
const repeated=['water moves. Later, water moves.'];
eq(findQuoteSegments(repeated,'water moves',1),[{node:0,start:20,end:31}],'second occurrence');
eq(findQuoteSegments(repeated,'water moves',2),null,'missing occurrence is unanchored');
eq(quoteOccurrenceAt(repeated,'water moves',0,20),1,'selection at the second copy');
eq(quoteOccurrenceAt(repeated,'water moves',0,0),0,'selection at the first copy');
if(storyCommentPayload({storyId:'s',path:'p',quote:'q',heading:'',comment:'c',occurrence:1}).occurrence!==1)fail('payload occurrence');
// Review round 2: the copy is counted on the quote as it is saved (capped), not the full selection.
const prefix='p'.repeat(2000);
const long=[prefix+' then later '+prefix+'q'];
const quote=selectionQuote(' '+prefix+'q ');
if(quote.length!==2000)fail('selection quote is capped to what is saved');
const at=long[0].lastIndexOf(prefix);
eq(quoteOccurrenceAt(long,quote,0,at),1,'occurrence counted on the saved quote');
// PR #163 review round 2: a comment keeps its words while the story around it is rewritten.
const was=['Intro.','The line is kept.','Middle words.','The line is kept.','End.'];
eq(carryOccurrence(was,was,'The line',1),1,'an unchanged story');
eq(carryOccurrence(was,['New intro.','The line is kept.','Middle words.','The line is kept.','Another end.'],'The line',1),1,'changes before and after');
eq(carryOccurrence(was,['New intro.','The line is kept.','Middle words.','The line here.','The line is kept.','Another end.'],'line is kept',1),1,'a near copy added');
eq(carryOccurrence(was,['Middle words.','The line is kept.','An end.'],'Middle words',0),0,'an earlier block removed');
eq(carryOccurrence(was,['Intro.','The line is kept.','Middle thoughts.','The line is kept.','End.'],'Middle words',0),null,'the words themselves rewritten');
eq(carryOccurrence(['Draft one. Keep this. Old end.'],['Draft two. Keep this. New end.'],'Keep this',0),0,'changes around it in one paragraph');
eq(carryOccurrence(['foo','bar'],['foobar',' foo bar'],'foo bar',0),null,'never on other words when the blocks are divided differently');
eq(carryOccurrence(['a b'],[],'a b',0),null,'everything removed');
const many=Array.from({length:3000},(_,i)=>`Paragraph ${i} says something of its own.`);
const started=Date.now();
eq(carryOccurrence(many,many.map((t,i)=>i%300?t:'Changed here. '+t),'Paragraph 2950 says',0),0,'a very long story');
if(Date.now()-started>1000)fail('a very long story is slow: '+(Date.now()-started)+' ms');
console.log('comments ok');



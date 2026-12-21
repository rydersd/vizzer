#!/usr/bin/env node
const assert=require('assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const [caseName,root]=process.argv.slice(2);
if(!caseName||!root)throw new Error('usage: node tests/dependency_periphery_harness.js CASE REPOSITORY_ROOT');
const read=relative=>fs.readFileSync(path.join(root,relative),'utf8');

function loadHelper(){
  const context={globalThis:{}};context.globalThis=context;
  vm.runInNewContext(read('src/vizzer/render/constellation/dependency_periphery.js'),context);
  return context.collectOpenDependencyPeriphery;
}
function runHelper(){
  return loadHelper()({
    nodes:[
      {id:'focus',group:'inside',g:'ready'},
      {id:'bridge',group:'outside',g:'shipped'},
      {id:'open',group:'outside',g:'specced'},
    ], edges:[[1,0],[2,1],[1,2]],
    groups:[{id:'inside'},{id:'outside'}],roots:[0],groupId:'inside',
  });
}

function stateSlice(){
  const source=read('src/vizzer/render/constellation/state.js');
  const start=source.indexOf('let dependencyFocus=null;');
  const end=source.indexOf('// Centre the map on these stories',start);
  assert(start>=0&&end>start,'dependency state slice is unavailable');
  return source.slice(start,end)+'\nglobalThis.peripheryState=()=>dependencyPeriphery;';
}

function runEscape(){
  const events=[];
  const listeners=[];
  const sandbox={
    DATA:{nodes:[{id:'focus',c:'cap',g:'ready',role:'delivery'},{id:'open',c:'other',g:'specced',role:'delivery'}],edges:[[1,0]],groups:[]},
    collectOpenDependencyPeriphery:loadHelper(),
    ct:{x:1,y:2,z:3},zoom:1,panX:0,panY:0,clusterFocus:null,reducedMotion:false,
    dependencyExit:{hidden:true},clearPointerState:()=>events.push('clear-pointer'),
    document:{getElementById:()=>({classList:{contains:()=>false}})},
    addEventListener:(type,listener)=>listeners.push({type,listener}),
  };
  sandbox.globalThis=sandbox;
  vm.runInNewContext(stateSlice(),sandbox);
  assert.equal(sandbox.openCapabilityDependencyPeriphery('cap'),true);
  assert(sandbox.peripheryState(),'capability selection must create periphery state');
  const event={key:'Escape',defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
  for(const entry of listeners)if(entry.type==='keydown')entry.listener(event);
  assert.equal(event.defaultPrevented,true,'Escape must claim an open periphery');
  assert.equal(sandbox.peripheryState(),null,'Escape must return every pulled node without a dossier');
  assert(events.includes('clear-pointer'),'returning nodes must clear stale pointer state');
}

let measureReads=0;
class Element{
  constructor(tag='div'){this.tagName=tag;this.children=[];this.style={};this.dataset={};this.hidden=false;this.className='';this.attributes={};this.textContent='';this.onclick=null;}
  appendChild(child){this.children.push(child);return child;}
  remove(){this.removed=true;}
  removeChild(child){this.children.splice(this.children.indexOf(child),1);}
  setAttribute(key,value){this.attributes[key]=String(value);}
  get firstChild(){return this.children[0]||null;}
  get scrollWidth(){measureReads++;return String(this.textContent).length*7;}
  get offsetWidth(){measureReads++;return Number.parseFloat(this.style.width)||
    Math.min(Number.parseFloat(this.style.maxWidth)||Infinity,
      Math.max(48,...this.children.map(child=>child.scrollWidth+18)));}
  get offsetHeight(){
    measureReads++;
    if(!this.children.length)return 15;
    const contentWidth=Math.max(1,this.offsetWidth-18);
    const titleLines=Math.ceil(this.children[0].scrollWidth/contentWidth);
    return 10+15*Math.max(1,titleLines)+15;
  }
}
function canvasSlice(){
  const source=read('src/vizzer/render/constellation/canvas.js');
  const start=source.indexOf('function positionDependencyPeriphery(bounds){');
  const end=source.indexOf('// Derived, cached, concave capability regions.',start);
  assert(start>=0&&end>start,'periphery canvas slice is unavailable');
  return source.slice(start,end)+'\nglobalThis.syncPeriphery=syncDependencyPeriphery;globalThis.positionPeriphery=positionDependencyPeriphery;globalThis.buttons=peripheryButtons;';
}
function runFilteredVisibility(node,periphery){
  const source=read('src/vizzer/render/constellation/state.js');
  const start=source.indexOf('const passesSharedFilters = n =>');
  const sharedEnd=source.indexOf('const passesHierarchyFocus=',start);
  const canvasStart=source.indexOf('const canvasVisible=',sharedEnd);
  const canvasEnd=source.indexOf('\n',canvasStart);
  assert(start>=0&&sharedEnd>start&&canvasStart>=0&&canvasEnd>canvasStart,
    'filter visibility slice is unavailable');
  const sandbox={filt:{specced:false},rfilt:{dependency:true},relKey:()=> 'dependency',
    roleFocus:'all',passesAreaFilters:()=>true,questionOnly:false,nodeHasOwnerQuestions:()=>false,
    nodeById:new Map([[node.id,0]]),inDependencyFocus:index=>periphery.indices.has(index)};
  sandbox.globalThis=sandbox;
  vm.runInNewContext(source.slice(start,sharedEnd)+source.slice(canvasStart,canvasEnd)+
    '\nglobalThis.passesSharedFilters=passesSharedFilters;globalThis.canvasVisible=canvasVisible;',sandbox);
  assert.equal(sandbox.passesSharedFilters(node),false,'the lifecycle filter must hide the prerequisite first');
  return sandbox.canvasVisible(node);
}
function runLabel(){
  const layer=new Element(),nodes=[{t:'A long prerequisite name that needs two complete visible lines',g:'specced'}];
  const bounds={left:100,top:100,right:600,bottom:400};
  const periphery={roots:new Set([0]),pulled:new Set([0]),indices:new Set([0]),why:{0:'specced · open prerequisite: a fully visible reason'}};
  const sandbox={
    DATA:{nodes},P:[{x:595,y:395}],dependencyPeriphery:periphery,
    document:{getElementById:id=>id==='dependencyperiphery'?layer:null,createElement:tag=>new Element(tag)},
    canvasInteractionBounds:()=>bounds,
    openNode:index=>{sandbox.opened=index;},
  };
  sandbox.globalThis=sandbox;
  vm.runInNewContext(canvasSlice(),sandbox);
  assert.equal(runFilteredVisibility(nodes[0],periphery),true,'periphery state must override the active lifecycle filter');
  sandbox.syncPeriphery();
  const button=sandbox.buttons.get(0);assert(button,'a filter-hidden prerequisite must create a label');
  assert.equal(button.children[0].textContent,nodes[0].t,'the full prerequisite name must be retained');
  assert.equal(button.children[1].textContent,sandbox.dependencyPeriphery.why[0],'the full reason must be retained');
  const match=button.style.transform.match(/translate\(([-\d]+)px,([-\d]+)px\)/);assert(match,'label must have a positioned real box');
  const [x,y]=match.slice(1).map(Number),side=8;
  assert(x>=bounds.left+side&&x+button.offsetWidth<=bounds.right-side,{x,width:button.offsetWidth,bounds});
  assert(y>=bounds.top+side&&y+button.offsetHeight<=bounds.bottom-side,{y,height:button.offsetHeight,bounds});
  assert(Math.ceil(button.children[0].scrollWidth/Math.max(1,button.offsetWidth-18))<=2,
    'the complete name must wrap to no more than two lines');
  assert(button.offsetWidth>=button.children[1].scrollWidth+16,
    'the one-line reason must grow the label instead of truncating');
  button.onclick();assert.equal(sandbox.opened,0,'a visible label must remain clickable');
}

function runRedraw(){
  const layer=new Element(),longReason='specced · open prerequisite: '+'a reason far wider than the visible map '.repeat(4);
  const nodes=[{t:'Prerequisite',g:'specced'}];
  const bounds={left:100,top:100,right:600,bottom:400};
  const periphery={roots:new Set([0]),pulled:new Set([0]),indices:new Set([0]),why:{0:longReason}};
  const sandbox={
    DATA:{nodes},P:[{x:300,y:200}],dependencyPeriphery:periphery,
    document:{getElementById:id=>id==='dependencyperiphery'?layer:null,createElement:tag=>new Element(tag)},
    canvasInteractionBounds:()=>bounds,openNode:()=>{},
  };
  sandbox.globalThis=sandbox;
  vm.runInNewContext(canvasSlice(),sandbox);
  sandbox.syncPeriphery();
  const button=sandbox.buttons.get(0);
  // Every canvas frame calls the sync; an unchanged map must not force layout.
  measureReads=0;sandbox.P[0].x=320;sandbox.syncPeriphery();
  assert.equal(measureReads,0,'a redraw with unchanged bounds must reuse the measured label size');
  bounds.right=500;measureReads=0;sandbox.syncPeriphery();
  assert(measureReads>0,'a narrower map must re-measure the label');
  assert(Number.parseFloat(button.style.width)<=bounds.right-bounds.left-16,'the label must fit the map');
  assert.equal(button.children[1].style.whiteSpace,'normal','a reason wider than the map must wrap inside the label');
}

if(caseName==='redraw')runRedraw();
else if(caseName==='indirect'){
  const result=runHelper();assert.deepEqual(result.pulled,[2]);assert.deepEqual(result.edges,[]);
}else if(caseName==='escape')runEscape();
else if(caseName==='label')runLabel();
else if(caseName==='acceptance'){
  const failures=[];
  for(const check of [
    ['indirect prerequisite through shipped bridge',()=>{const result=runHelper();assert.deepEqual(result.pulled,[2]);assert.deepEqual(result.edges,[]);} ],
    ['Escape returns a capability periphery without a dossier',runEscape],
    ['filter-hidden label stays visible and clickable',runLabel],
  ]){
    try{check[1]();}catch(error){failures.push(`${check[0]}: ${error.message}`);}
  }
  if(failures.length)throw new Error(failures.join('\n'));
}
else throw new Error(`unknown case: ${caseName}`);

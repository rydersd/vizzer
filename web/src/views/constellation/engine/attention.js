import "./story_reader.js"; // runs first
import { C, RGB, reducedMotion } from "./state.js";
import { viewBackdrop } from "./views.js";
import { H, P, W, nodeRadius, questionGlyphRadius } from "./canvas.js";

// ---- marks that wait for the owner ----
// A steady glow behind every open question, and now and then a white glint: a
// circle with sharp, uneven points. Each mark has its own small canvas between
// the map's two, so a glint never repaints the map and never covers an icon.
const ATTENTION_REACH=4/3;
// Points keep a readable length on the smallest icons, whose edge they still hug.
const glintRadius=mark=>Math.max(8,mark.r),glintBox=mark=>2*(mark.r+2.5*glintRadius(mark));
const attentionLayer=document.getElementById('attention');
const attentionMarks=new Map();
let attentionTimer=0,attentionFrame=0,attentionClip='';
function attentionMark(host){
  const root=document.createElement('span'),glow=document.createElement('i'),
    canvas=document.createElement('canvas');
  root.className='attentionmark';root.setAttribute('aria-hidden','true');
  for(const part of [glow,canvas])root.appendChild(part);
  host.appendChild(root);
  return {root,glow,canvas,x:NaN,y:NaN,r:0,start:0,until:0,peak:0,points:[],drawn:false,
    next:performance.now()+400+Math.random()*2600};
}
function placeAttention(mark,x,y,r){
  // Half pixels are below what the eye can follow, and skip most idle frames.
  const [px,py,size]=[x,y,r].map(value=>Math.round(value*2)/2);
  if(mark.x!==px||mark.y!==py)mark.root.style.transform=`translate(${px}px,${py}px)`;
  if(mark.r!==size){
    mark.r=size;
    const glow=size*ATTENTION_REACH,box=glintBox(mark);
    mark.glow.style.cssText=`left:${-glow}px;top:${-glow}px;width:${2*glow}px;height:${2*glow}px;opacity:${mark.glow.style.opacity||.6}`;
    mark.canvas.style.cssText=`left:${-box/2}px;top:${-box/2}px;width:${box}px;height:${box}px`;
  }
  mark.x=px;mark.y=py;
}
function dropAttention(key){attentionMarks.get(key)?.root.remove();attentionMarks.delete(key);}
// Called by every map paint with the stories whose question mark was drawn.
function syncAttention(indices,bounds){
  const clip=`inset(${bounds.top}px ${Math.max(0,W-bounds.right)}px ${Math.max(0,H-bounds.bottom)}px ${bounds.left}px)`;
  if(clip!==attentionClip)attentionLayer.style.clipPath=attentionClip=clip;
  // A mark off the open map cannot be seen, so it gets no canvas to paint.
  const wanted=new Set(indices.filter(i=>P[i].x>=bounds.left&&P[i].x<=bounds.right
    &&P[i].y>=bounds.top&&P[i].y<=bounds.bottom));
  for(const key of [...attentionMarks.keys()])if(key!=='count'&&!wanted.has(key))dropAttention(key);
  for(const i of wanted){
    let mark=attentionMarks.get(i);
    if(!mark)attentionMarks.set(i,mark=attentionMark(attentionLayer));
    placeAttention(mark,P[i].x,P[i].y,Math.max(questionGlyphRadius(i),nodeRadius(i)));
  }
  scheduleAttention();
}
// The question count at the top of the page. Setting its label empties the
// button, so the mark is put back and measured again each time.
function syncQuestionCountAttention(open){
  if(!open){dropAttention('count');return;}
  const questionFilter=document.getElementById('questionfilter');
  if(!questionFilter)return;
  let mark=attentionMarks.get('count');
  if(!mark)attentionMarks.set('count',mark=attentionMark(questionFilter));
  else if(mark.root.parentNode!==questionFilter)questionFilter.appendChild(mark.root);
  placeCountAttention(mark);scheduleAttention();
}
function placeCountAttention(mark){
  const questionFilter=document.getElementById('questionfilter');
  if(!questionFilter)return;
  const label=questionFilter.firstChild;
  if(!label)return;
  const range=document.createRange();range.selectNodeContents(label);
  const text=range.getBoundingClientRect(),box=questionFilter.getBoundingClientRect(),
    style=getComputedStyle(questionFilter),sign=getComputedStyle(questionFilter,'::before');
  if(!box.width)return;
  // The × is generated text, which cannot be measured: it fills the space
  // between the button's padding and the label.
  const left=parseFloat(style.paddingLeft)||0,edge=parseFloat(style.borderLeftWidth)||0,
    gap=(parseFloat(sign.marginRight)||0)+(parseFloat(style.letterSpacing)||0),
    right=text.left-box.left-edge-gap;
  placeAttention(mark,(left+right)/2,box.height/2-edge,(parseFloat(sign.fontSize)||13)*.36);
}
function startGlint(mark,now){
  const count=11+Math.floor(Math.random()*6),turn=Math.random()*7;
  mark.points=Array.from({length:count},(_,k)=>({
    angle:turn+(k+(Math.random()-.5)*.75)/count*2*Math.PI,
    // Cubing the noise leaves most points short and a few very long.
    reach:.22+Math.random()**3*1.75,rate:9+Math.random()*16,phase:Math.random()*7}));
  mark.start=now;mark.until=now+420+Math.random()*380;mark.peak=.65+Math.random()*.35;
  mark.next=mark.until+900+Math.random()*3800;
}
function glintEnergy(mark,now){
  if(now>=mark.until)return 0;
  const u=(now-mark.start)/(mark.until-mark.start);
  // Snaps on, then dies away, with a fast flicker on top.
  return mark.peak*(u<.18?u/.18:(1-(u-.18)/.82)**1.7)*(.82+.18*Math.sin(now/23));
}
function glintPath(context,mark,scale,energy,size,width,now){
  const r=mark.r*scale,reach=glintRadius(mark)*scale;
  context.beginPath();context.arc(0,0,r*1.02,0,7);
  for(const point of mark.points){
    const length=r+reach*point.reach*size*energy*(.72+.28*Math.sin(now/1000*point.rate+point.phase)),
      base=width*(.6+.4*point.reach),
      at=(angle,distance)=>[Math.cos(point.angle+angle)*distance,Math.sin(point.angle+angle)*distance];
    // Needles: the sides hug the mark's edge, then turn sharply out to the point.
    context.moveTo(...at(-base,r));context.quadraticCurveTo(...at(-base*.16,r*1.06),...at(0,length));
    context.quadraticCurveTo(...at(base*.16,r*1.06),...at(base,r));context.closePath();
  }
}
function paintGlint(mark,now){
  const energy=glintEnergy(mark,now);
  if(!energy&&!mark.drawn)return;
  const scale=devicePixelRatio||1,width=Math.ceil(glintBox(mark)*scale),
    context=mark.canvas.getContext('2d');
  // Setting the width also clears the canvas.
  if(mark.canvas.width!==width)mark.canvas.width=mark.canvas.height=width;
  else context.clearRect(0,0,width,width);
  mark.glow.style.opacity=.6+.4*energy;mark.drawn=energy>0;
  if(!energy)return;
  const [red,green,blue]=RGB.bg,light=.2126*red+.7152*green+.0722*blue>127;
  context.save();context.translate(width/2,width/2);context.globalAlpha=Math.min(1,energy*1.3);
  context.shadowColor=C.owner;context.shadowBlur=glintRadius(mark)*scale*.5;
  // White cannot show on a light page, so there the points are edged in the question colour.
  context.fillStyle=light?C.owner:'#fff';glintPath(context,mark,scale,energy,1,.2,now);context.fill();
  context.shadowColor=context.fillStyle='#fff';
  glintPath(context,mark,scale,energy,light?.7:1,.13,now);context.fill();
  if(mark===attentionMarks.get('count')){
    // The count's × is a thin letter, white in some themes: leave its middle clear.
    context.shadowBlur=0;context.globalAlpha=1;context.globalCompositeOperation='destination-out';
    context.beginPath();context.arc(0,0,mark.r*scale,0,7);context.fill();
  }
  context.restore();
}
const attentionStill=()=>reducedMotion||document.hidden;
// Off the map only the count at the top is in view.
const attentionShown=()=>viewBackdrop.hidden
  ?[attentionMarks.get('count')].filter(Boolean):[...attentionMarks.values()];
function stepAttention(){
  attentionTimer=attentionFrame=0;
  if(attentionStill())return;
  const now=performance.now();
  for(const mark of attentionShown()){
    // A mark that was hidden for a while starts afresh rather than all at once.
    if(now-mark.next>1000)mark.next=now+Math.random()*3800;
    if(now>=mark.next)startGlint(mark,now);
    paintGlint(mark,now);
  }
  scheduleAttention();
}
// Between glints this sleeps until the next one is due.
function scheduleAttention(){
  if(attentionFrame||attentionStill())return;
  const now=performance.now(),marks=attentionShown();
  if(!marks.length)return;
  if(marks.some(mark=>mark.drawn||now<mark.until)){
    clearTimeout(attentionTimer);attentionTimer=0;
    attentionFrame=requestAnimationFrame(stepAttention);
  }else if(!attentionTimer){
    const due=Math.min(...marks.map(mark=>mark.next))-now;
    attentionTimer=setTimeout(stepAttention,Math.min(500,Math.max(16,due)));
  }
}
addEventListener('visibilitychange',scheduleAttention);
// A theme or a late font resizes the count's button and moves its ×.
if(typeof ResizeObserver==='function')new ResizeObserver(()=>{
  const mark=attentionMarks.get('count');if(mark)placeCountAttention(mark);
}).observe(document.getElementById('meter'));

export { syncAttention, syncQuestionCountAttention };

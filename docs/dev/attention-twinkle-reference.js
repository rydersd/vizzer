// Reference from the demo Ryder approved on 2026-12-23. Not product code:
// product-spec/stories/attention-pulse.md is the contract.
function demoMark(before,after){
  const make=(html,anchor,where)=>{const d=document.createElement('div');d.className='demomark';d.innerHTML=html;anchor[where](d);return d;};
  const glow=make('<i></i><canvas></canvas>',before,'before'),top=make('<b>?</b>',after,'after');
  return {parts:[glow,top],glow:glow.firstChild,spark:glow.lastChild,badge:top.firstChild,r:8,next:performance.now()+400+Math.random()*2600,until:0};
}
function demoStyle(m,x,y,r,owner,bg){
  m.r=r;m.owner=owner;
  for(const d of m.parts)d.style.cssText=`left:${x}px;top:${y}px;--r:${r}px;--owner:${owner};--bg:${bg}`;
}
function demoPlace(i,x,y,radius){
  let m=DEMO.marks.get(i);if(!m)DEMO.marks.set(i,m=demoMark(nodeCtx.canvas,nodeCtx.canvas));
  DEMO.seen.add(i);const box=nodeCtx.canvas.getBoundingClientRect();
  demoStyle(m,box.left+x,box.top+y,radius,C.owner,C.bg);m.still=i===sel;
}
function demoEnd(){for(const [i,m] of DEMO.marks)for(const d of m.parts)d.hidden=!DEMO.seen.has(i);}
// A puckered circle: sharp noisy points, with the edge pulled inward between them.
function demoBurst(m){
  const n=11+Math.floor(Math.random()*6),turn=Math.random()*7;
  m.points=Array.from({length:n},(_,k)=>({a:turn+(k+(Math.random()-.5)*.75)/n*2*Math.PI,
    // Cubing the noise leaves most points short and a few very long.
    l:.22+Math.random()**3*1.75,f:9+Math.random()*16,p:Math.random()*7}));
  m.start=performance.now();m.length=420+Math.random()*380;m.until=m.start+m.length;m.peak=.65+Math.random()*.35;
}
function demoSpark(c,m,e,s,size,width){
  // Needles: the sides hug the badge's edge, then turn sharply out to the point.
  const r=m.r*s;c.beginPath();c.arc(0,0,r*1.02,0,7);
  for(const q of m.points){
    const l=r*(1+q.l*size*e*(.72+.28*Math.sin(performance.now()/1000*q.f+q.p))),w=width*(.6+.4*q.l),at=(a,d)=>[Math.cos(q.a+a)*d,Math.sin(q.a+a)*d];
    c.moveTo(...at(-w,r));c.quadraticCurveTo(...at(-w*.16,r*1.06),...at(0,l));c.quadraticCurveTo(...at(w*.16,r*1.06),...at(w,r));c.closePath();
  }
}
function demoPaint(m,now){
  const live=DEMO.mode==='twinkle'&&!reducedMotion&&!m.still&&now<m.until,u=live?(now-m.start)/m.length:1;
  // Snaps on, then dies away, with a fast flicker on top.
  const e=live?m.peak*(u<.18?u/.18:(1-(u-.18)/.82)**1.7)*(.82+.18*Math.sin(now/23)):0;
  m.energy=e;m.glow.style.opacity=.6+.4*e;
  const s=window.devicePixelRatio||1,w=Math.ceil(m.r*7*s),k=m.spark,c=k.getContext('2d');
  if(k.width!==w){k.width=k.height=w;}else c.clearRect(0,0,w,w);
  if(!e)return;
  c.save();c.translate(w/2,w/2);
  const dark=matchMedia('(prefers-color-scheme:dark)').matches;
  c.shadowColor=m.owner;c.shadowBlur=m.r*s*.5;
  c.globalAlpha=Math.min(1,e*1.3);c.fillStyle=dark?'#fff':m.owner;demoSpark(c,m,e,s,1,.2);c.fill();
  c.shadowColor='#fff';c.fillStyle='#fff';demoSpark(c,m,e,s,dark?1:.7,.13);c.fill();
  c.restore();
}
function demoTick(){
  const now=performance.now();let busy=false,soon=Infinity;
  for(const m of [...DEMO.marks.values(),...(DEMO.sample?[DEMO.sample]:[])]){
    if(now>=m.next){demoBurst(m);m.next=m.until+(m===DEMO.sample?700:900+Math.random()*3800);}
    demoPaint(m,now);busy||=now<m.until;soon=Math.min(soon,m.next-now);
  }
  // Between glints nothing runs.
  busy?requestAnimationFrame(demoTick):setTimeout(demoTick,Math.min(500,Math.max(16,soon)));
}

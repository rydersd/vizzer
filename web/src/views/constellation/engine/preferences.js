import "./chrome_layout.js"; // runs first
import { recolor } from "./state.js";
import { startAppearance } from "./appearance.js";
import { applyCyberDepth } from "./canvas.js";

startAppearance(recolor);

// ---- title-bar: left-sidebar geometry ----
const railResize=document.getElementById('railresize'),railElement=document.getElementById('rail'),
  railCollapsedElement=document.getElementById('railcollapsed'),showRail=document.getElementById('showrail'),
  railSearch=document.getElementById('search');
const RAIL_MIN=180,RAIL_MAX=420,RAIL_COMPACT=760,RAIL_COLLAPSED_WIDTH=52;
const railStorageKey=`vizzer:rail-width:${document.title}`;
const railCollapsedStorageKey=`vizzer:rail-collapsed:${document.title}`;
let railWidth=236,railCollapsed=false,railResizeState=null;
function railWidthBounds(){return{min:RAIL_MIN,max:Math.max(RAIL_MIN,Math.min(RAIL_MAX,innerWidth-340))};}
// The collapse is a desktop preference: the compact layout keeps its list, as it ignores the handle.
function railShownCollapsed(){return railCollapsed&&innerWidth>RAIL_COMPACT;}
function applyRailWidth(value,{persist=false}={}){
  const bounds=railWidthBounds(),parsed=Number(value);
  railWidth=Math.round(Math.max(bounds.min,Math.min(bounds.max,Number.isFinite(parsed)?parsed:236)));
  document.documentElement.style.setProperty('--rail-width',`${railWidth}px`);
  if(railShownCollapsed())document.documentElement.style.setProperty('--rail-width',`${RAIL_COLLAPSED_WIDTH}px`);
  railResize?.setAttribute('aria-valuemin',String(bounds.min));railResize?.setAttribute('aria-valuemax',String(bounds.max));railResize?.setAttribute('aria-valuenow',String(railWidth));
  if(persist){try{sessionStorage.setItem(railStorageKey,String(railWidth));}catch(_){}}
}
function showRailCollapsed(){
  const collapsed=railShownCollapsed();
  if(railElement)railElement.hidden=collapsed;
  if(railSearch)railSearch.hidden=collapsed;
  if(railCollapsedElement)railCollapsedElement.hidden=!collapsed;
  document.documentElement.classList.toggle('rail-collapsed',collapsed);
  document.documentElement.style.setProperty('--rail-width',`${collapsed?RAIL_COLLAPSED_WIDTH:railWidth}px`);
  railResize?.setAttribute('aria-expanded',String(!collapsed));
}
function applyRailCollapsed(value,{persist=false}={}){
  railCollapsed=Boolean(value);showRailCollapsed();
  if(persist){try{sessionStorage.setItem(railCollapsedStorageKey,String(railCollapsed));}catch(_){}}
}
let storedRailWidth=null,storedRailCollapsed=null;
try{storedRailWidth=sessionStorage.getItem(railStorageKey);storedRailCollapsed=sessionStorage.getItem(railCollapsedStorageKey);}catch(_){}
applyRailWidth(storedRailWidth);
applyRailCollapsed(storedRailCollapsed==='true');
railResize?.addEventListener('pointerdown',event=>{
  if(innerWidth<=RAIL_COMPACT)return;
  event.preventDefault();railResize.setPointerCapture(event.pointerId);
  railResizeState={pointerId:event.pointerId,startX:event.clientX,startWidth:railElement.getBoundingClientRect().width};
  railResize.classList.add('dragging');
});
railResize?.addEventListener('pointermove',event=>{
  if(!railResizeState||event.pointerId!==railResizeState.pointerId)return;
  applyRailWidth(railResizeState.startWidth+event.clientX-railResizeState.startX);
});
function finishRailResize(event){
  if(!railResizeState||event.pointerId!==railResizeState.pointerId)return;
  if(railResize.hasPointerCapture(event.pointerId))railResize.releasePointerCapture(event.pointerId);
  railResizeState=null;railResize.classList.remove('dragging');applyRailWidth(railWidth,{persist:true});
}
railResize?.addEventListener('pointerup',finishRailResize);railResize?.addEventListener('pointercancel',finishRailResize);
railResize?.addEventListener('dblclick',()=>{if(innerWidth>RAIL_COMPACT)applyRailCollapsed(!railCollapsed,{persist:true});});
showRail?.addEventListener('click',()=>applyRailCollapsed(false,{persist:true}));
railResize?.addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','Home'].includes(event.key)||innerWidth<=RAIL_COMPACT||railCollapsed)return;
  event.preventDefault();const step=event.shiftKey?48:16;
  applyRailWidth(event.key==='Home'?236:railWidth+(event.key==='ArrowLeft'?-step:step),{persist:true});
});
addEventListener('resize',()=>{if(innerWidth>RAIL_COMPACT)applyRailWidth(railWidth);showRailCollapsed();});

// ---- Cyber scanlines: on unless this browser turned them off ----
const scanlineKey='vizzer:cyber-scanlines',depthKey='vizzer:cyber-depth';
let storedDepth=65,storedScanlines=true;
try{
  storedScanlines=localStorage.getItem(scanlineKey)!=='off';
  const savedDepth=localStorage.getItem(depthKey)??localStorage.getItem('vizzer:cyper-depth');
  if(savedDepth!=null&&/^(?:100|[0-9]{1,2})$/.test(savedDepth))storedDepth=Number(savedDepth);
}catch(_){}
const backgroundPanelState={depth:storedDepth,depthLabel:storedDepth?storedDepth+'%':'Off',scanlines:storedScanlines,
  opacity:25,hasImage:false,status:'PNG, JPEG or WebP, up to 5 MB.'};
function renderBackgroundPanel(){window.VizzerReact?.renderRegion?.('background',backgroundPanelState,backgroundPanelActions);}
const backgroundPanelActions={
  close:()=>{},file:()=>{},opacity:()=>{},remove:()=>{},
  scanlines:checked=>{
    backgroundPanelState.scanlines=Boolean(checked);
    if(backgroundPanelState.scanlines)delete document.documentElement.dataset.scanlines;
    else document.documentElement.dataset.scanlines='off';
    try{localStorage.setItem(scanlineKey,backgroundPanelState.scanlines?'on':'off');}catch(_){}
    renderBackgroundPanel();
  },
  depth:(value,persist)=>{
    if(typeof applyCyberDepth==='function')applyCyberDepth(value,{persist,interact:true});
    else{backgroundPanelState.depth=Math.max(0,Math.min(100,Math.round(Number(value)||0)));
      backgroundPanelState.depthLabel=backgroundPanelState.depth?backgroundPanelState.depth+'%':'Off';renderBackgroundPanel();}
  },
};
backgroundPanelActions.scanlines(storedScanlines);
renderBackgroundPanel();

export { backgroundPanelActions, backgroundPanelState, depthKey, railWidth, renderBackgroundPanel };

// Theme belongs to the local UI, not to a project or its delivery state.
const themeStorageKey='vizzer:color-mode';
const earlierCyberNames=['matrix','cyper'];
const themeChoice=document.getElementById('themechoice');
// Themes kept on this computer, never in the project. Absent on most machines.
const localThemes=(globalThis.VIZZER_LOCAL_THEMES||[]);
for(const theme of localThemes){
  const option=document.createElement('option');option.value=theme.id;option.textContent=theme.label;
  themeChoice?.append(option);
}
function applyColorMode(mode,{persist=false}={}){
  if(earlierCyberNames.includes(mode))mode='cyber'; // Migrate existing saved preferences.
  mode=['light','dark','cyber','rez','orange','slate','system',...localThemes.map(theme=>theme.id)].includes(mode)?mode:'system';
  if(mode==='system')document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme',mode);
  if(themeChoice)themeChoice.value=mode;
  recolor();
  if(persist){try{localStorage.setItem(themeStorageKey,mode);}catch(_){}}
}
let storedColorMode='system';try{storedColorMode=localStorage.getItem(themeStorageKey)||'system';}catch(_){}
applyColorMode(storedColorMode,{persist:earlierCyberNames.includes(storedColorMode)});
themeChoice?.addEventListener('change',()=>applyColorMode(themeChoice.value,{persist:true}));

// ---- title-bar reading preferences and left-sidebar geometry ----
const sidebarTypeControl=document.getElementById('sidebartype');
const sidebarTypeSizes=[12,14,16];
const sidebarTypeStorageKey=`vizzer:sidebar-type-px:${document.title}`;
function applySidebarTypeSize(value,{persist=false}={}){
  const parsed=Number(value),size=sidebarTypeSizes.includes(parsed)?parsed:12;
  document.documentElement.style.setProperty('--sidebar-type-size',`${size}px`);
  sidebarTypeControl?.querySelectorAll('[data-sidebar-size]').forEach(button=>{
    const active=Number(button.dataset.sidebarSize)===size;
    button.classList.toggle('on',active);button.setAttribute('aria-pressed',String(active));
  });
  if(persist){try{sessionStorage.setItem(sidebarTypeStorageKey,String(size));}catch(_){}}
}
let storedSidebarType=null;try{storedSidebarType=sessionStorage.getItem(sidebarTypeStorageKey);}catch(_){}
applySidebarTypeSize(storedSidebarType);
sidebarTypeControl?.querySelectorAll('[data-sidebar-size]').forEach(button=>button.onclick=()=>applySidebarTypeSize(button.dataset.sidebarSize,{persist:true}));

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
const scanlineToggle=document.getElementById('cyber-scanlines'),scanlineKey='vizzer:cyber-scanlines';
if(scanlineToggle){
  const showScanlines=()=>{
    if(scanlineToggle.checked)delete document.documentElement.dataset.scanlines;
    else document.documentElement.dataset.scanlines='off';
  };
  try{scanlineToggle.checked=localStorage.getItem(scanlineKey)!=='off';}catch(_){}
  showScanlines();
  scanlineToggle.addEventListener('change',()=>{
    showScanlines();try{localStorage.setItem(scanlineKey,scanlineToggle.checked?'on':'off');}catch(_){}
  });
}

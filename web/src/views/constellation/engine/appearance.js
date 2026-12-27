// Theme and text size, shared by the map and the hub page.
// Theme belongs to the local UI, not to a project or its delivery state.
const themeStorageKey='vizzer:color-mode';
const earlierCyberNames=['matrix','cyper'];
// Themes kept on this computer, never in the project. Absent on most machines.
const localThemes=(globalThis.VIZZER_LOCAL_THEMES||[]);
const builtInThemeOptions=[['system','System'],['light','Light'],['dark','Dark'],['cyber','Cyber'],['rez','Rez'],['orange','Orange'],['slate','Slate']]
  .map(([value,label])=>({value,label}));
const themeGroups=new Map(),themeMenuOptions=builtInThemeOptions.slice();
for(const theme of localThemes){
  const option={value:theme.id,label:theme.label};
  if(!theme.group){themeMenuOptions.push(option);continue;}
  let group=themeGroups.get(theme.group);
  if(!group){group={label:theme.group,options:[]};themeGroups.set(theme.group,group);themeMenuOptions.push(group);}
  group.options.push(option);
}
// A private theme with both a light and a dark version follows the computer unless told.
const schemeStorageKey='vizzer:theme-scheme';
let selectedTheme='system',selectedScheme='auto';
let repaint=()=>{}; // the map redraws its canvas; the hub has nothing to repaint
function renderThemeMenus(){window.VizzerReact?.renderRegion?.('themes',{theme:selectedTheme,scheme:selectedScheme,
  showScheme:Boolean(localThemes.find(theme=>theme.id===selectedTheme)?.schemes),options:themeMenuOptions},themeMenuActions);}
const themeMenuActions={theme:value=>applyColorMode(value,{persist:true}),scheme:value=>applyThemeScheme(value,{persist:true})};
function applyThemeScheme(scheme,{persist=false}={}){
  scheme=['light','dark'].includes(scheme)?scheme:'auto';
  selectedScheme=scheme;
  for(const sheet of document.querySelectorAll?.('style[data-vizzer-scheme]')||[]){
    const own=sheet.dataset.vizzerScheme;
    sheet.media=scheme==='auto'?`(prefers-color-scheme:${own})`:scheme===own?'all':'not all';
  }
  renderThemeMenus();
  if(persist){repaint();try{localStorage.setItem(schemeStorageKey,scheme);}catch(_){}}
}
function applyColorMode(mode,{persist=false}={}){
  if(earlierCyberNames.includes(mode))mode='cyber'; // Migrate existing saved preferences.
  mode=['light','dark','cyber','rez','orange','slate','system',...localThemes.map(theme=>theme.id)].includes(mode)?mode:'system';
  if(mode==='system')document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme',mode);
  selectedTheme=mode;renderThemeMenus();
  repaint();
  if(persist){try{localStorage.setItem(themeStorageKey,mode);}catch(_){}}
}

// One text size for the whole app: every font size on every page follows --type-scale.
const typeSizes=[12,14,16],typeBase=12,typeStorageKey='vizzer:type-px';
let typeSize=typeBase;
const typeActions={size:value=>applyTypeSize(value,{persist:true})};
function applyTypeSize(value,{persist=false}={}){
  const parsed=Number(value),before=typeSize;typeSize=typeSizes.includes(parsed)?parsed:typeBase;
  document.documentElement.style?.setProperty('--type-scale',String(typeSize/typeBase));
  window.VizzerReact?.renderRegion?.('sidebartype',{size:typeSize,sizes:typeSizes},typeActions);
  if(typeSize!==before)repaint(); // the map measures its own labels
  if(persist){try{localStorage.setItem(typeStorageKey,String(typeSize));}catch(_){}}
}
function storedTypeSize(){try{return localStorage.getItem(typeStorageKey);}catch(_){return null;}}

// Apply what this browser saved. The page passes how to repaint itself.
function startAppearance(repaintPage){
  repaint=repaintPage;
  let storedScheme='auto';try{storedScheme=localStorage.getItem(schemeStorageKey)||'auto';}catch(_){}
  applyThemeScheme(storedScheme);
  let storedColorMode='system';try{storedColorMode=localStorage.getItem(themeStorageKey)||'system';}catch(_){}
  applyColorMode(storedColorMode,{persist:earlierCyberNames.includes(storedColorMode)});
  applyTypeSize(storedTypeSize());
  if(typeof addEventListener==='function')addEventListener('storage',event=>{if(event.key===typeStorageKey)applyTypeSize(event.newValue);});
}

export { startAppearance };

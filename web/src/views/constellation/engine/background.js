import "./session_history.js"; // runs first
import { backgroundPanelActions, backgroundPanelState, renderBackgroundPanel } from "./preferences.js";

// Browser-local images are keyed by project identity and never enter the graph.
// IndexedDB keeps binary images out of localStorage and out of project files.
(function(){
  const layer=document.getElementById('cluster-background');
  const panel=document.getElementById('background-panel');
  const open=document.getElementById('background-open');
  const canPersist=Boolean(DATA.projectIdConfigured);
  const key='project:'+DATA.projectId+':'+location.pathname;
  let current=null,objectURL='',revision=0,queue=Promise.resolve();
  const database=new Promise((resolve,reject)=>{
    if(!canPersist){resolve(null);return;}
    if(!window.indexedDB){reject(new Error('Image storage is unavailable in this browser.'));return;}
    const request=window.indexedDB.open('vizzer-cluster-backgrounds',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('projects');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(new Error('Cannot open browser image storage.'));
    request.onblocked=()=>reject(new Error('Close older Vizzer tabs and try again.'));
  });
  database.catch(()=>{});
  async function storage(mode,record){
    if(!canPersist)throw new Error('Set a unique project.id to save this image between visits.');
    const db=await database;
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('projects',mode),store=tx.objectStore('projects');
      const request=mode==='readonly'?store.get(key):record?store.put(record,key):store.delete(key);
      tx.oncomplete=()=>resolve(request.result);
      tx.onerror=tx.onabort=()=>reject(new Error('Could not save the image. Browser storage may be full or disabled.'));
    });
  }
  function showStatus(message){backgroundPanelState.status=message;renderBackgroundPanel();}
  function enqueue(operation){
    queue=queue.catch(()=>{}).then(operation);
    queue.catch(error=>showStatus(error.message));
    return queue;
  }
  function syncVisibility(){layer.hidden=!current||document.getElementById('cv').hidden;}
  function apply(record){
    if(objectURL)URL.revokeObjectURL(objectURL);
    current=record;objectURL=record?URL.createObjectURL(record.blob):'';
    if(record)layer.src=objectURL;else layer.removeAttribute('src');
    backgroundPanelState.opacity=Number(record?.opacity??25);
    backgroundPanelState.hasImage=Boolean(record);
    layer.style.opacity=String(backgroundPanelState.opacity/100);
    renderBackgroundPanel();syncVisibility();
  }
  // Background sits in the Look menu, which steps aside for the panel and takes the focus back.
  const menu=document.getElementById('lookmenu');
  // Opening any menu puts the panel away, without taking the focus from that menu.
  for(const id of ['filtermenu','lookmenu','viewmenu','exportmenu']){
    const other=document.getElementById(id);
    other?.addEventListener?.('toggle',()=>{if(other.open&&!panel.hidden){panel.hidden=true;open.setAttribute('aria-expanded','false');}});
  }
  function toggle(show){
    if(show&&menu)menu.open=false;
    panel.hidden=!show;open.setAttribute('aria-expanded',String(show));
    if(show){const depth=document.getElementById('cyber-depth'),file=document.getElementById('background-file');(depth?.offsetWidth?depth:file)?.focus();}
    else (menu?.querySelector('summary')||open).focus();
  }
  backgroundPanelActions.close=()=>toggle(false);
  backgroundPanelActions.file=async selected=>{
    const attempt=++revision;
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(selected.type))throw new Error('Choose a PNG, JPEG or WebP image.');
      if(selected.size>5*1024*1024)throw new Error('Choose an image up to 5 MB.');
      const url=URL.createObjectURL(selected),image=new Image();
      try{image.src=url;await image.decode();if(image.naturalWidth*image.naturalHeight>24000000)throw new Error('Choose an image with at most 24 million pixels.');}
      finally{URL.revokeObjectURL(url);}
      if(attempt!==revision)return;
      const record={blob:selected,opacity:backgroundPanelState.opacity,name:selected.name};
      await enqueue(async()=>{
        if(attempt!==revision)return;if(canPersist)await storage('readwrite',record);
        if(attempt===revision){apply(record);showStatus(canPersist?'Saved for this project: '+record.name:'Image active for this page. Set a unique project.id to save it between visits.');}
      });
    }catch(error){if(attempt===revision)showStatus(error.message||'Could not read this image.');}
  };
  backgroundPanelActions.opacity=(value,persist)=>{
    if(!current)return;
    const opacity=Math.max(0,Math.min(50,Math.round(Number(value)||0)));
    current={...current,opacity};backgroundPanelState.opacity=opacity;layer.style.opacity=String(opacity/100);renderBackgroundPanel();
    if(persist){const record=current,attempt=revision;enqueue(async()=>{if(canPersist&&attempt===revision)await storage('readwrite',record);});}
  };
  backgroundPanelActions.remove=()=>{
    const attempt=++revision;
    enqueue(async()=>{if(canPersist)await storage('readwrite',null);if(attempt===revision){apply(null);showStatus('Background removed.');}});
  };
  open.addEventListener('click',()=>toggle(panel.hidden));
  panel.addEventListener('keydown',event=>{if(event.key==='Escape'){toggle(false);event.stopPropagation();}});
  new MutationObserver(syncVisibility).observe(document.getElementById('cv'),{attributes:true,attributeFilter:['hidden']});
  renderBackgroundPanel();
  const initial=revision;
  enqueue(async()=>{
    const record=canPersist?await storage('readonly'):null;if(initial!==revision)return;
    if(record){apply(record);showStatus('Saved for this project: '+record.name);}
    else{apply(null);if(!canPersist)showStatus('Set a unique project.id to save images between visits.');}
  });
})();

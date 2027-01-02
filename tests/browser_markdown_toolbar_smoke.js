const fs=require('fs'),http=require('http'),os=require('os'),path=require('path');
const {spawn}=require('child_process');

(async()=>{
const [chrome,assetDir,recordPath]=process.argv.slice(2);
if(!chrome||!assetDir||!recordPath)throw new Error('usage: browser_markdown_toolbar_smoke.js <chrome> <assets> <record>');
const html=fs.readFileSync(0,'utf8'),root=fs.mkdtempSync(path.join(os.tmpdir(),'vizzer-markdown-toolbar-'));
const profile=path.join(root,'profile');fs.mkdirSync(profile);
const assets=new Map(['milkdown.js','milkdown.css'].map(name=>['/'+name,{body:fs.readFileSync(path.join(assetDir,name)),type:name.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'}]));
const server=http.createServer((request,response)=>{
  const pathname=new URL(request.url,'http://127.0.0.1').pathname;
  if(pathname==='/'&&request.method==='GET'){response.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});response.end(html);return;}
  const asset=assets.get(pathname);
  if(asset&&request.method==='GET'){response.writeHead(200,{'Content-Type':asset.type});response.end(asset.body);return;}
  response.writeHead(404,{'Content-Type':'application/json'});response.end('{}');
});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const useProcessGroup=process.platform!=='win32';
const browserRunning=child=>{
  if(useProcessGroup&&Number.isInteger(child.pid)){try{process.kill(-child.pid,0);return true;}catch(error){if(error.code==='ESRCH'||error.code==='EPERM')return false;throw error;}}
  return child.exitCode===null;
};
const signalBrowser=(child,signal)=>{try{return useProcessGroup?process.kill(-child.pid,signal):child.kill(signal);}catch(error){if(error.code==='ESRCH')return false;throw error;}};
const waitFor=async(fn,label,timeout=12000)=>{
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){try{const value=await fn();if(value)return value;}catch(_){}await delay(30);}
  throw new Error(`timed out waiting for ${label}`);
};
let browser,socket;
try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const url=`http://127.0.0.1:${server.address().port}/`;
  browser=spawn(chrome,['--headless=new','--disable-features=MacAppCodeSignClone','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-dev-shm-usage','--remote-debugging-port=0',`--user-data-dir=${profile}`,url],{stdio:['ignore','ignore','pipe'],detached:useProcessGroup});
  fs.writeFileSync(recordPath,JSON.stringify({pid:browser.pid,profile}));
  const port=await waitFor(()=>{
    const active=path.join(profile,'DevToolsActivePort');return fs.existsSync(active)&&fs.readFileSync(active,'utf8').split('\n')[0];
  },'DevTools port',20000);
  const target=await waitFor(async()=>{
    const targets=await (await fetch(`http://127.0.0.1:${port}/json/list`,{signal:AbortSignal.timeout(1000)})).json();
    return targets.find(candidate=>candidate.type==='page'&&candidate.url===url);
  },'Vizzer page');
  socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  let id=0;const pending=new Map();
  socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(!message.id)return;const slot=pending.get(message.id);if(!slot)return;pending.delete(message.id);message.error?slot.reject(new Error(message.error.message)):slot.resolve(message.result);});
  const send=(method,params={})=>new Promise((resolve,reject)=>{const requestId=++id;pending.set(requestId,{resolve,reject});socket.send(JSON.stringify({id:requestId,method,params}));});
  const evaluate=async expression=>{
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
  await waitFor(()=>evaluate(`document.readyState==='complete'&&typeof openQuestionEditor==='function'`),'Vizzer boot');
  await evaluate(`(()=>{const original=window.VizzerMarkdownEditor;window.VizzerMarkdownEditor={...original,mount:async(...args)=>{const editor=await original.mount(...args);args[0].__vizzerMarkdownEditor=editor;return editor;}};switchView('constellation');questionContext={schema:1,revision:0,csrfToken:'test',questions:DATA.questions,decisions:[]};questionError='';openNode(DATA.questions[0].n);openQuestionEditor(DATA.questions[0].id,'');})()`);
  await waitFor(()=>evaluate(`Boolean(document.querySelector('.vizzer-markdown-toolbar'))`),'Markdown toolbar');
  const result=await evaluate(`(async()=>{
    const waitFrame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const key=(node,value)=>node.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}));
    const pointer=node=>node.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,view:window}));
    const toolbar=()=>document.querySelector('.vizzer-markdown-toolbar');
    const controls=container=>[...container.querySelectorAll(':scope > [data-format-control]')];
    const names=container=>controls(container).map(control=>control.dataset.formatControl);
    // ProseMirror reads a DOM selection on the async selectionchange event; wait
    // for it (and a frame) so the command sees the selected text, as a user's would.
    const selection=async()=>{
      const editable=document.querySelector('.markdownsurface [contenteditable]'),range=document.createRange(),pick=editable.querySelector('p')||editable;
      editable.focus();await waitFrame();await new Promise(resolve=>setTimeout(resolve,0));
      range.selectNodeContents(pick);const selected=getSelection();selected.removeAllRanges();selected.addRange(range);
      await new Promise(resolve=>{document.addEventListener('selectionchange',resolve,{once:true});setTimeout(resolve,250);});
      await waitFrame();
    };
    const reset=async()=>{
      const panel=document.querySelector('.questioneditor'),text=panel.querySelector('textarea');
      const mode=panel.querySelector('[data-markdown-mode]');
      if(text.hidden)mode.click();
      await waitFrame();text.value='same';text.dispatchEvent(new Event('input',{bubbles:true}));mode.click();
      await new Promise(resolve=>setTimeout(resolve,0));await waitFrame();
      if(!document.querySelector('.vizzer-markdown-toolbar'))throw new Error('toolbar did not remount');
    };
    const markdown=()=>document.querySelector('.markdownsurface').__vizzerMarkdownEditor.getMarkdown();
    // Milkdown reports edits through a debounced markdownUpdated listener.
    const settled=async()=>{for(let i=0;i<50&&markdown()==='same';i++)await new Promise(resolve=>setTimeout(resolve,20));return markdown();};
    const sample=async width=>{
      const start=performance.now();applyDossierWidth(width);await waitFrame();
      const bar=toolbar(),row=bar.querySelector('.vizzer-markdown-toolbar-row'),menu=bar.querySelector('.vizzer-markdown-overflow'),rowControls=controls(row);
      const tops=rowControls.map(control=>control.offsetTop);
      return {width,oneRow:tops.every(top=>top===tops[0]),visible:names(row),overflow:names(menu),morePresent:!bar.querySelector('.vizzer-markdown-more').hidden,resizeMs:performance.now()-start};
    };
    const runFormatting=async()=>{
      applyDossierWidth(720);await waitFrame();await reset();await selection();
      const source=[...document.querySelectorAll('.vizzer-native-top-bar .top-bar-item')][2];pointer(source);await waitFrame();const direct=await settled();
      applyDossierWidth(320);await waitFrame();await reset();await selection();
      const bar=toolbar(),more=bar.querySelector('.vizzer-markdown-more');pointer(more);await waitFrame();
      const overflow=[...bar.querySelectorAll('.vizzer-markdown-overflow [data-format-control="Strikethrough"]')][0];
      if(!overflow)throw new Error('Strikethrough was not in the overflow menu');pointer(overflow.querySelector('button')||overflow);await waitFrame();await settled();
      if(direct!==markdown())throw new Error('overflow formatting differed: '+JSON.stringify([direct,markdown()]));
      return markdown();
    };
    const keyboard=async()=>{
      applyDossierWidth(320);await waitFrame();await reset();const bar=toolbar(),more=bar.querySelector('.vizzer-markdown-more');
      more.focus();key(more,'Enter');await waitFrame();const menu=bar.querySelector('.vizzer-markdown-overflow'),first=document.activeElement;
      const opens=!menu.hidden&&menu.getAttribute('role')==='menu',firstItemFocused=first.getAttribute('role')==='menuitem';
      key(first,'ArrowDown');const moved=document.activeElement,downMoves=moved!==first&&moved.getAttribute('role')==='menuitem';
      key(moved,'Escape');await waitFrame();const escapeCloses=menu.hidden,returnsFocus=document.activeElement===more;
      await selection();more.focus();key(more,'Enter');await waitFrame();
      const item=document.activeElement;key(item,'Enter');await waitFrame();const enterRuns=(await settled())!=='same'&&menu.hidden;
      return {opens,firstItemFocused,downMoves,enterRuns,escapeCloses,returnsFocus,...await headingKeyboard(),...await activeState()};
    };
    // Heading style sits last in the "…" menu at narrow widths and opens its own sub-menu.
    const headingKeyboard=async()=>{
      applyDossierWidth(320);await waitFrame();await reset();const bar=toolbar(),more=bar.querySelector('.vizzer-markdown-more'),menu=bar.querySelector('.vizzer-markdown-overflow');
      more.focus();key(more,'Enter');await waitFrame();
      for(let i=0;i<14&&document.activeElement?.getAttribute('aria-label')!=='Heading style';i++)key(document.activeElement,'ArrowDown');
      const heading=document.activeElement,reached=heading.getAttribute('aria-label')==='Heading style';
      key(heading,'Enter');await new Promise(resolve=>setTimeout(resolve,50));await waitFrame();
      const headingMenu=bar.querySelector('.vizzer-markdown-heading-menu'),inSub=()=>headingMenu.contains(document.activeElement)&&document.activeElement.getAttribute('role')==='menuitem';
      const headingOpens=!headingMenu.hidden&&inSub(),firstOption=document.activeElement;
      // A narrower toolbar moves controls into the menu; focus must stay where it was.
      const fitted=controls(bar.querySelector('.vizzer-markdown-toolbar-row')).length;bar.style.width='calc(100% - 60px)';await waitFrame();await waitFrame();
      const focusSurvivesResize=controls(bar.querySelector('.vizzer-markdown-toolbar-row')).length<fitted&&inSub()&&document.activeElement===firstOption;bar.style.width='';await waitFrame();await waitFrame();
      key(firstOption,'ArrowDown');const headingArrowStays=inSub()&&document.activeElement!==firstOption;
      key(document.activeElement,'Escape');await waitFrame();const subEscapeReturns=headingMenu.hidden&&document.activeElement===heading&&!menu.hidden;
      key(document.activeElement,'Escape');await waitFrame();const outerEscapeCloses=menu.hidden&&document.activeElement===more;
      // Focus never vanishes: a button that moves into the closed menu hands it to "…", which hands it back.
      const inRow=()=>bar.querySelector('.vizzer-markdown-toolbar-row').contains(document.activeElement);
      const last=[...bar.querySelectorAll('.vizzer-markdown-toolbar-row .vizzer-markdown-control')].pop();last.focus();bar.style.width='calc(100% - 60px)';await waitFrame();await waitFrame();
      const toMore=document.activeElement===more;more.focus();bar.style.width='1200px';await waitFrame();await waitFrame();
      const focusNeverVanishes=toMore&&more.hidden&&inRow();bar.style.width='';await waitFrame();await waitFrame();
      return {headingReached:reached,headingOpens,focusSurvivesResize,focusNeverVanishes,headingArrowStays,subEscapeReturns,outerEscapeCloses};
    };
    // A visible control shows the same active state as Crepe's own button.
    const activeState=async()=>{
      applyDossierWidth(720);await waitFrame();await reset();await selection();
      const bold=()=>toolbar().querySelector('[data-format-control="Bold"]');
      pointer(bold());await waitFrame();await settled();await waitFrame();
      return {boldActive:bold().classList.contains('active')&&bold().getAttribute('aria-pressed')==='true'};
    };
    const themes={};
    for(const theme of ['light','dark']){
      document.documentElement.dataset.theme=theme;await waitFrame();
      themes[theme]={widths:[]};for(const width of [320,400,520,640,720])themes[theme].widths.push(await sample(width));
      themes[theme].formatting=await runFormatting();themes[theme].keyboard=await keyboard();
    }
    return {themes};
  })()`);
  process.stdout.write(JSON.stringify(result));
}finally{
  try{socket?.close();}catch(_){}
  if(browser&&browserRunning(browser)){
    signalBrowser(browser,'SIGTERM');const deadline=Date.now()+2500;
    while(browserRunning(browser)&&Date.now()<deadline)await delay(25);
    if(browserRunning(browser))signalBrowser(browser,'SIGKILL');
  }
  await new Promise(resolve=>server.close(resolve));
  try{fs.rmSync(root,{recursive:true,force:true});}catch(_){}
}
})().catch(error=>{process.stderr.write((error&&error.stack)||String(error));process.exitCode=1;});

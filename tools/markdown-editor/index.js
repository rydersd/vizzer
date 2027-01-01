import { remarkStringifyOptionsCtx } from '@milkdown/kit/core';
import { CrepeBuilder } from '@milkdown/crepe/builder';
import { toolbar } from '@milkdown/crepe/feature/toolbar';
import { topBar } from '@milkdown/crepe/feature/top-bar';
import { listItem } from '@milkdown/crepe/feature/list-item';
import { table } from '@milkdown/crepe/feature/table';
import '@milkdown/crepe/theme/common/prosemirror.css';
import '@milkdown/crepe/theme/common/reset.css';
import '@milkdown/crepe/theme/common/toolbar.css';
import '@milkdown/crepe/theme/common/top-bar.css';
import '@milkdown/crepe/theme/common/list-item.css';
import '@milkdown/crepe/theme/common/table.css';
import '@milkdown/crepe/theme/classic-dark.css';

const toolbarControls=[
  ['Bold',0],['Italic',1],['Link',7],['Bulleted list',4],['Numbered list',5],['Inline code',3],
  ['Checklist',6],['Quote',10],['Code block',9],['Strikethrough',2],['Table',8],['Divider',11],
];
const pointerDown=target=>target.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,view:window}));

// Crepe owns the formatting commands. Keep its bar as the command source and
// present responsive controls over it, so menu commands and row commands stay
// exactly the same commands.
function installResponsiveToolbar(root){
  const sourceBar=root.querySelector('.milkdown-top-bar');
  const sourceHeading=sourceBar?.querySelector('.top-bar-heading-button');
  // Crepe may re-render its buttons, so look them up when a command runs.
  const sourceAt=index=>sourceBar.querySelectorAll('.top-bar-item')[index];
  if(!sourceBar||!sourceHeading||sourceBar.querySelectorAll('.top-bar-item').length<12)return()=>{};
  sourceBar.classList.add('vizzer-native-top-bar');
  const bar=document.createElement('div');bar.className='vizzer-markdown-toolbar';bar.setAttribute('aria-label','Markdown formatting');
  const row=document.createElement('div');row.className='vizzer-markdown-toolbar-row';
  const more=document.createElement('button');more.type='button';more.className='vizzer-markdown-more';more.textContent='…';more.setAttribute('aria-label','More formatting');more.setAttribute('aria-expanded','false');
  const menu=document.createElement('div');menu.className='vizzer-markdown-overflow';menu.hidden=true;menu.setAttribute('role','menu');menu.setAttribute('aria-label','More formatting');
  bar.append(row,more,menu);sourceBar.before(bar);
  const controls=[];
  const makeControl=(name,index)=>{
    const source=sourceAt(index);source.setAttribute('aria-label',name);
    const control=document.createElement('button');control.type='button';control.className='vizzer-markdown-control';control.dataset.formatControl=name;control.setAttribute('aria-label',name);control.innerHTML=source.innerHTML;
    // A command run from the overflow menu closes it; Crepe keeps focus in the text.
    const run=()=>{const fromMenu=Boolean(control.closest('.vizzer-markdown-overflow'));pointerDown(sourceAt(index));if(fromMenu)closeMenu();};
    control.addEventListener('pointerdown',event=>{event.preventDefault();run();});
    control.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();run();}});
    control.setAttribute('aria-pressed','false');
    return control;
  };
  const formatControls=toolbarControls.map(([name,index])=>[makeControl(name,index),index]);
  for(const [control] of formatControls)controls.push(control);
  // Mirror Crepe's active state (for example Bold inside bold text) onto the visible controls.
  const syncActive=()=>{for(const [control,index] of formatControls){const on=Boolean(sourceAt(index)?.classList.contains('active'));control.classList.toggle('active',on);control.setAttribute('aria-pressed',String(on));}};
  const activeObserver=new MutationObserver(syncActive);activeObserver.observe(sourceBar,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});syncActive();
  const headingWrap=document.createElement('div');headingWrap.className='vizzer-markdown-heading';headingWrap.dataset.formatControl='Heading style';
  const heading=document.createElement('button');heading.type='button';heading.className='vizzer-markdown-control vizzer-markdown-heading-button';heading.setAttribute('aria-label','Heading style');heading.setAttribute('aria-haspopup','menu');heading.setAttribute('aria-expanded','false');
  const headingMenu=document.createElement('div');headingMenu.className='vizzer-markdown-heading-menu';headingMenu.hidden=true;headingMenu.setAttribute('role','menu');headingMenu.setAttribute('aria-label','Heading style');headingWrap.append(heading,headingMenu);controls.push(headingWrap);
  const updateHeadingLabel=()=>{heading.textContent=sourceHeading.textContent.trim()||'Paragraph';};updateHeadingLabel();
  const headingObserver=new MutationObserver(updateHeadingLabel);headingObserver.observe(sourceHeading,{childList:true,characterData:true,subtree:true});
  const closeHeading=()=>{headingMenu.hidden=true;heading.setAttribute('aria-expanded','false');};
  const openHeading=({focusFirst=false}={})=>{
    pointerDown(sourceHeading);
    window.setTimeout(()=>{
      const choices=[...sourceBar.querySelectorAll('.top-bar-heading-option')];if(!choices.length)return;
      headingMenu.replaceChildren(...choices.map((choice,index)=>{
        const option=document.createElement('button');option.type='button';option.className='vizzer-markdown-heading-option';option.setAttribute('role','menuitem');option.textContent=choice.textContent.trim();
        const choose=()=>{pointerDown(choice);closeHeading();updateHeadingLabel();};
        option.addEventListener('pointerdown',event=>{event.preventDefault();choose();});
        option.addEventListener('keydown',event=>{
          if(['Enter',' ','Escape','ArrowDown','ArrowUp'].includes(event.key))event.stopPropagation();
          if(event.key==='Enter'||event.key===' '){event.preventDefault();choose();heading.focus();}
          if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeHeading();heading.focus();}
          if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();const options=[...headingMenu.querySelectorAll('[role="menuitem"]')];options[(index+(event.key==='ArrowDown'?1:options.length-1))%options.length]?.focus();}
        });return option;
      }));headingMenu.hidden=false;heading.setAttribute('aria-expanded','true');
      if(focusFirst)headingMenu.querySelector('[role="menuitem"]')?.focus();
    },0);
  };
  heading.addEventListener('pointerdown',event=>{event.preventDefault();headingMenu.hidden?openHeading():closeHeading();});
  heading.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();headingMenu.hidden?openHeading({focusFirst:true}):closeHeading();}if(event.key==='Escape'&&!headingMenu.hidden){event.preventDefault();event.stopPropagation();closeHeading();}});
  row.append(...controls);
  let widths=[],menuOpen=false,placed=-1;
  const menuItems=()=>[...menu.querySelectorAll('.vizzer-markdown-control,[data-format-control] > .vizzer-markdown-control')];
  const closeMenu=({restoreFocus=false}={})=>{menuOpen=false;menu.hidden=true;more.setAttribute('aria-expanded','false');closeHeading();if(restoreFocus)more.focus();};
  const openMenu=()=>{if(!menu.childElementCount)return;menuOpen=true;menu.hidden=false;more.setAttribute('aria-expanded','true');menuItems()[0]?.focus();};
  more.addEventListener('pointerdown',event=>{event.preventDefault();menuOpen?closeMenu():openMenu();});
  more.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();menuOpen?closeMenu():openMenu();}});
  menu.addEventListener('keydown',event=>{
    const items=menuItems(),index=items.indexOf(document.activeElement);
    // Escape belongs to the menu here, not to the panel that hosts the editor.
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeMenu({restoreFocus:true});return;}
    if((event.key==='ArrowDown'||event.key==='ArrowUp')&&items.length){event.preventDefault();items[(Math.max(0,index)+(event.key==='ArrowDown'?1:items.length-1))%items.length].focus();}
  });
  const closeOutside=event=>{if(!bar.contains(event.target))closeMenu();};document.addEventListener('pointerdown',closeOutside);
  const reflow=width=>{
    if(!widths.length)return;
    const allWidth=widths.reduce((sum,value)=>sum+value,0);let shown=controls.length;
    if(allWidth>width){const room=Math.max(0,width-36);let used=0;shown=0;while(shown<controls.length&&used+widths[shown]<=room)used+=widths[shown++];}
    if(shown===placed)return;placed=shown;
    // Moving a control drops keyboard focus. Opening the sub-menu can cause this by adding a scroll bar.
    const focused=bar.contains(document.activeElement)?document.activeElement:null;
    row.replaceChildren(...controls.slice(0,shown));menu.replaceChildren(...controls.slice(shown));more.hidden=shown===controls.length;if(more.hidden)closeMenu();
    for(const control of controls){const action=control.matches('button')?control:control.querySelector('button');action?.setAttribute('role',control.parentElement===menu||control.parentElement?.parentElement===menu?'menuitem':'button');}
    if(focused&&focused!==document.activeElement)focused.focus({preventScroll:true});
    // That control may now be hidden: go to "…", or to the row when "…" itself is gone.
    if(focused&&!bar.contains(document.activeElement))(more.hidden?row.querySelector('button'):more)?.focus({preventScroll:true});
  };
  // The individual dimensions are cached once; ResizeObserver supplies only
  // the changing container width while the dossier handle is dragged.
  requestAnimationFrame(()=>{widths=controls.map(control=>control.getBoundingClientRect().width);reflow(bar.getBoundingClientRect().width);});
  const observer=new ResizeObserver(entries=>{for(const entry of entries)if(entry.target===bar)reflow(entry.contentRect.width);});observer.observe(bar);
  return()=>{observer.disconnect();headingObserver.disconnect();activeObserver.disconnect();document.removeEventListener('pointerdown',closeOutside);bar.remove();};
}

export async function mount(root, original, onChange) {
  let ready=false, dirty=false, baseline='';
  const crepe=new CrepeBuilder({root,defaultValue:original}).addFeature(toolbar).addFeature(topBar).addFeature(listItem).addFeature(table);
  const serialize=markdown=>markdown.replace(/\n+$/,'')+(original.endsWith('\n')?'\n':'');
  const bullet=original.match(/^\s*([-+*]) /m)?.[1]||'-';
  crepe.editor.config(ctx=>ctx.update(remarkStringifyOptionsCtx,options=>({...options,bullet,fences:true})));
  crepe.on(listener=>listener.markdownUpdated((_ctx,markdown)=>{
    if(!ready||markdown===baseline)return;
    baseline=markdown;dirty=true;onChange(serialize(markdown));
  }));
  await crepe.create();baseline=crepe.getMarkdown();ready=true;
  const disposeToolbar=installResponsiveToolbar(root);
  const editable=root.querySelector('[contenteditable]');
  editable?.setAttribute('aria-label','Formatted Markdown editor');
  // The listener reports a moment after the last key, so words typed just now are compared here.
  const current=()=>{const markdown=crepe.getMarkdown();return dirty||markdown!==baseline?serialize(markdown):original;};
  return {getMarkdown:current,normalized:baseline,
    focus:()=>editable?.focus(),setReadonly:value=>crepe.setReadonly(value),destroy:()=>{ready=false;disposeToolbar();return crepe.destroy();}};
}

type Command = {id:string; label:string; disabled?:boolean; run:()=>void};
type MenuOptions = {
  label:string; anchor:DOMRect; commands:Command[]; trigger:HTMLElement;
  compact?:boolean; focus?:boolean; returnFocus?:HTMLElement;
};

let dismiss:((restoreFocus?:boolean)=>void)|undefined;
export const closeContextMenu=()=>dismiss?.();
export const contextKey=(e:KeyboardEvent)=>e.key==='ContextMenu' || (e.shiftKey && e.key==='F10');

export function openContextMenu({label,anchor,commands,trigger,compact,focus,returnFocus=trigger}:MenuOptions) {
  closeContextMenu();
  const menu=document.createElement('div');
  menu.className='target-menu'+(compact?' compact':'');
  menu.setAttribute('role','menu');
  menu.ariaLabel=label;
  menu.setAttribute('aria-orientation',compact?'horizontal':'vertical');
  if(!compact){
    const caption=document.createElement('div');
    caption.className='target-menu-caption';
    caption.ariaHidden='true';
    caption.textContent=label;
    menu.append(caption);
  }
  const listeners=new AbortController();
  const stop=(restoreFocus=false)=>{
    if(dismiss!==stop)return;
    dismiss=undefined;
    listeners.abort();
    menu.remove();
    if(trigger.hasAttribute('aria-haspopup'))trigger.setAttribute('aria-expanded','false');
    if(restoreFocus && returnFocus.isConnected)returnFocus.focus({preventScroll:true});
  };
  dismiss=stop;
  for(const command of commands){
    const button=document.createElement('button');
    button.type='button';
    button.setAttribute('role','menuitem');
    button.tabIndex=-1;
    button.dataset.command=command.id;
    button.textContent=command.label;
    button.disabled=!!command.disabled;
    // Keep the PDF selection intact when invoking a command with a pointer.
    button.onmousedown=e=>e.preventDefault();
    button.onclick=()=>{stop(true);command.run();};
    menu.append(button);
  }
  document.querySelector('.app-shell')!.append(menu);
  if(trigger.hasAttribute('aria-haspopup'))trigger.setAttribute('aria-expanded','true');
  const bounds=menu.getBoundingClientRect(),gap=6;
  const above=anchor.top-bounds.height-gap;
  const below=anchor.bottom+gap;
  const placeAbove=(compact && above>=gap) || below+bounds.height>innerHeight-gap;
  const top=placeAbove ? above : below;
  const clamp=(value:number,limit:number)=>Math.max(gap,Math.min(value,limit-gap));
  menu.style.left=clamp(anchor.left,innerWidth-bounds.width)+'px';
  menu.style.top=clamp(top,innerHeight-bounds.height)+'px';
  const enabled=[...menu.querySelectorAll<HTMLButtonElement>('button:enabled')];
  if(focus)enabled[0]?.focus({preventScroll:true});
  const options={capture:true,signal:listeners.signal};
  document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target as Node))stop();},options);
  document.addEventListener('focusin',e=>{if(!menu.contains(e.target as Node) && e.target!==trigger)stop();},options);
  document.addEventListener('scroll',e=>{if(!menu.contains(e.target as Node))stop();},options);
  window.addEventListener('resize',()=>stop(),options);
  window.addEventListener('blur',()=>stop(),options);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();stop(true);return;}
    if(!menu.contains(document.activeElement)){
      if(e.key!=='Shift' && !contextKey(e))stop();
      return;
    }
    if(e.key==='Tab'){stop(true);return;}
    const index=enabled.indexOf(document.activeElement as HTMLButtonElement);
    if(index>=0 && (e.key==='Enter' || e.key===' ')){
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat)enabled[index].click();
      return;
    }
    const next=['ArrowDown','ArrowRight'].includes(e.key)?index+1:
      ['ArrowUp','ArrowLeft'].includes(e.key)?index-1:e.key==='Home'?0:e.key==='End'?enabled.length-1:null;
    if(next!==null && enabled.length){
      e.preventDefault();e.stopImmediatePropagation();
      enabled[(next+enabled.length)%enabled.length].focus({preventScroll:true});
    }else{
      e.stopImmediatePropagation();
    }
  },options);
  return stop;
}

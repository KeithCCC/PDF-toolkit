import {f} from './feature-text';
import {toolbarIcon} from './toolbar-icons';

const modes = [
  {id:'reading', label:'readingMode', guide:'readingGuide', action:'view-mode', editorId:'text-view-mode'},
  {id:'text', label:'textMode', guide:'textGuide', action:'edit-text', editorId:'text-edit-mode'},
  {id:'pages', label:'pagesMode', guide:'pagesGuide', action:'organize-pages', editorId:'text-organize-mode'},
] as const;
type Mode = typeof modes[number]['id'];

export function createModeStrip(surface:'toolbar'|'editor') {
  const strip=document.createElement('div');
  strip.className='mode-strip';
  const guideId=surface+'-mode-guide';
  strip.innerHTML=`
    <div class="mode-switch" role="group" aria-label="${f('documentModes')}">
      ${modes.map(mode=>`<button type="button" data-workspace-mode="${mode.id}"
        ${surface==='editor'?`id="${mode.editorId}"`:`data-action="${mode.action}"`}>${toolbarIcon(mode.id)}${f(mode.label)}</button>`).join('')}
    </div>
    <button type="button" class="mode-guide-trigger" popovertarget="${guideId}"
      aria-label="${f('modeHelp')}" title="${f('modeHelp')}"><span aria-hidden="true">?</span></button>
    <section id="${guideId}" class="mode-guide" popover="auto" aria-label="${f('modeHelp')}">
      <p>${f('modeHint')}</p>
      <dl>${modes.map(mode=>`<dt>${f(mode.label)}</dt><dd>${f(mode.guide)}</dd>`).join('')}</dl>
    </section>`;
  const guide=strip.querySelector<HTMLElement>('.mode-guide')!;
  const trigger=strip.querySelector<HTMLButtonElement>('.mode-guide-trigger')!;
  guide.addEventListener('beforetoggle',event=>{
    if((event as ToggleEvent).newState==='open'){
      const rect=trigger.getBoundingClientRect();
      guide.style.top=rect.bottom+6+'px';
      guide.style.left=Math.max(8,Math.min(rect.left,document.documentElement.clientWidth-328))+'px';
    }
  });
  strip.querySelector('.mode-switch')!.addEventListener('click',()=>{
    if(guide.matches(':popover-open'))guide.hidePopover();
  });
  return strip;
}

export function updateModeStrip(strip:HTMLElement,active:Mode,canEditText:boolean,canOrganize:boolean) {
  for(const button of strip.querySelectorAll<HTMLButtonElement>('[data-workspace-mode]')){
    const mode=button.dataset.workspaceMode;
    button.setAttribute('aria-pressed',String(mode===active));
    button.disabled=(mode==='text'&&!canEditText) || (mode==='pages'&&!canOrganize);
  }
}

// Escape dismisses the guide before the editor or the reader's search shortcuts run.
export function dismissModeGuide(event:KeyboardEvent) {
  if(event.key!=='Escape' || event.isComposing || event.keyCode===229)return;
  const guide=document.querySelector<HTMLElement>('.mode-guide:popover-open');
  if(!guide)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  guide.hidePopover();
  guide.parentElement?.querySelector<HTMLButtonElement>('.mode-guide-trigger')?.focus({preventScroll:true});
}

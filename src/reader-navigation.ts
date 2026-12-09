import {orientSurface,type ViewerPosition} from './document';
import {navigationLabel,r} from './reader-labels';

type OutlineTarget = {pageId:string; point:[number,number]|null};
type OutlineItem = {title:string; target:OutlineTarget|null; children:OutlineItem[]};
export type OutlineSection = {name:string|null; items:OutlineItem[]};
type Context = {
  position:ViewerPosition;
  pageCount:number;
  dimensions:(index:number)=>{width:number;height:number};
  rotation:(index:number)=>number;
  render:(index:number,width:number)=>Promise<string>;
  loadOutline:()=>Promise<OutlineSection[]>;
  pageIndex:(id:string)=>number|undefined;
  go:(index:number)=>void;
  follow:(index:number,target:OutlineTarget)=>void;
  bodyBusy:()=>boolean;
};

const thumbnailLimit=24;

export function mountReaderNavigation(host:HTMLElement,c:Context) {
  host.innerHTML=`
    <div class="reader-navigation-modes" role="group" aria-label="${navigationLabel('navigation')}">
      <button type="button" id="reader-pages-tab" aria-controls="reader-pages" aria-pressed="true">${navigationLabel('pages')}</button>
      <button type="button" id="reader-outline-tab" aria-controls="reader-outline" aria-pressed="false">${navigationLabel('outline')}</button>
    </div>
    <div class="reader-nav-list" id="reader-pages" aria-labelledby="reader-pages-tab"></div>
    <div class="reader-nav-list" id="reader-outline" aria-labelledby="reader-outline-tab" hidden></div>`;
  const pagesTab=host.querySelector<HTMLButtonElement>('#reader-pages-tab')!;
  const outlineTab=host.querySelector<HTMLButtonElement>('#reader-outline-tab')!;
  const pages=host.querySelector<HTMLElement>('#reader-pages')!;
  const outline=host.querySelector<HTMLElement>('#reader-outline')!;
  pages.innerHTML=Array.from({length:c.pageCount},(_,i)=>`
    <button type="button" class="reader-thumbnail" data-reader-go="${i}" aria-label="${r('page')} ${i+1}" tabindex="-1">
      <span class="reader-thumbnail-box" aria-hidden="true"><span class="rotation-surface"></span></span>
      <span>${i+1}</span>
    </button>`).join('');
  const buttons=[...pages.querySelectorAll('button')];
  const outlineButtons=new Map<number,HTMLButtonElement[]>();
  const images=new Map<number,HTMLImageElement>();
  const failed=new Set<number>();
  let current=-1,tabStop=-1,frame=0,request=0,loading=false,disposed=false,outlineLoading=false,outlineReady=false;
  let currentOutline:HTMLButtonElement|undefined;
  let lastOutline:HTMLButtonElement|undefined;
  const visible=()=>!disposed&&host.clientWidth>0;
  const showingPages=()=>visible()&&!pages.hidden;

  function reveal(container:HTMLElement,button:HTMLElement) {
    const bounds=container.getBoundingClientRect(),rect=button.getBoundingClientRect();
    if(rect.top<bounds.top)container.scrollTop+=rect.top-bounds.top;
    if(rect.bottom>bounds.bottom)container.scrollTop+=rect.bottom-bounds.bottom;
  }

  function updateOutlineCurrent(scroll:boolean) {
    const entries=outlineButtons.get(c.position.page);
    const active=lastOutline&&entries?.includes(lastOutline)?lastOutline:entries?.[0];
    if(currentOutline!==active){
      currentOutline?.removeAttribute('aria-current');
      currentOutline=active;
      active?.setAttribute('aria-current','location');
    }
    if(scroll&&visible()&&!outline.hidden&&active)reveal(outline,active);
  }

  function updateCurrent() {
    if(current!==c.position.page){
      buttons[current]?.removeAttribute('aria-current');
      current=c.position.page;
      buttons[current].setAttribute('aria-current','page');
      if(!pages.contains(document.activeElement))setTabStop(current);
      if(showingPages())reveal(pages,buttons[current]);
      updateOutlineCurrent(true);
    }
    if(showingPages())layoutThumbnail(current);
    schedule();
  }

  function setTabStop(index:number) {
    if(buttons[tabStop])buttons[tabStop].tabIndex=-1;
    tabStop=index;
    buttons[index].tabIndex=0;
  }

  function layoutThumbnail(index:number) {
    const box=buttons[index].firstElementChild as HTMLElement;
    const surface=box.firstElementChild as HTMLElement;
    const d=c.dimensions(index);
    const scale=Math.min(96/d.width,78/d.height);
    box.style.width=`${d.width*scale}px`;
    box.style.height=`${d.height*scale}px`;
    orientSurface(surface,c.rotation(index));
    return surface;
  }

  function thumbnailCandidates() {
    const start=buttons[0].offsetTop;
    const step=buttons.length>1?buttons[1].offsetTop-start:buttons[0].offsetHeight;
    const first=Math.max(0,Math.floor((pages.scrollTop-start)/step));
    const last=Math.min(buttons.length-1,Math.floor((pages.scrollTop+pages.clientHeight-start)/step));
    const indexes:number[]=[];
    for(let index=first;index<=last&&indexes.length<thumbnailLimit;index++)indexes.push(index);
    for(const index of [first-1,last+1]){
      if(index>=0&&index<buttons.length&&indexes.length<thumbnailLimit)indexes.push(index);
    }
    return indexes;
  }

  function schedule() {
    if(!showingPages()||loading||frame||c.bodyBusy())return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(showingPages()&&!c.bodyBusy())void renderThumbnail();
    });
  }

  async function renderThumbnail() {
    const candidates=thumbnailCandidates();
    candidates.forEach(layoutThumbnail);
    const index=candidates.find(index=>!images.has(index)&&!failed.has(index));
    if(index===undefined)return;
    loading=true;
    const ticket=request;
    try {
      const src=await c.render(index,192);
      if(ticket!==request||!showingPages()||!thumbnailCandidates().includes(index))return;
      const image=new Image();
      image.alt='';
      image.draggable=false;
      image.src=src;
      layoutThumbnail(index).append(image);
      images.set(index,image);
      if(images.size>thumbnailLimit){
        const protectedIndexes=new Set(candidates);
        const stale=[...images.keys()].find(i=>!protectedIndexes.has(i));
        const remove=stale??index;
        images.get(remove)?.remove();
        images.delete(remove);
      }
    } catch {
      if(ticket===request)failed.add(index);
    } finally {
      loading=false;
      schedule();
    }
  }

  function outlineEntries(items:OutlineItem[]) {
    const list=document.createElement('ul');
    for(const item of items){
      const entry=document.createElement('li');
      const button=document.createElement('button');
      button.type='button';
      button.textContent=item.title||navigationLabel('untitled');
      const target=item.target;
      const index=target?c.pageIndex(target.pageId):undefined;
      button.disabled=index===undefined;
      if(index!==undefined&&target){
        const entries=outlineButtons.get(index)??[];
        entries.push(button);
        outlineButtons.set(index,entries);
        button.onclick=()=>{
          lastOutline=button;
          c.follow(index,target);
          updateOutlineCurrent(false);
        };
      }
      entry.append(button);
      if(item.children.length)entry.append(outlineEntries(item.children));
      list.append(entry);
    }
    return list;
  }

  async function loadOutline() {
    if(outlineLoading||outlineReady)return;
    outlineLoading=true;
    const status=document.createElement('p');
    status.role='status';
    status.textContent=navigationLabel('loading');
    outline.replaceChildren(status);
    try {
      const sections=await c.loadOutline();
      if(disposed)return;
      outlineReady=true;
      if(!sections.length){
        status.textContent=navigationLabel('empty');
        return;
      }
      outline.replaceChildren();
      for(const section of sections){
        if(section.name){
          const heading=document.createElement('h2');
          heading.textContent=section.name;
          outline.append(heading);
        }
        outline.append(outlineEntries(section.items));
      }
      updateOutlineCurrent(true);
    } catch {
      if(!disposed)status.textContent=navigationLabel('failed');
    } finally {
      outlineLoading=false;
    }
  }

  function showPages(show:boolean) {
    request++;
    pages.hidden=!show;
    outline.hidden=show;
    pagesTab.setAttribute('aria-pressed',String(show));
    outlineTab.setAttribute('aria-pressed',String(!show));
    if(show){
      reveal(pages,buttons[c.position.page]);
      schedule();
    } else {
      void loadOutline();
      updateOutlineCurrent(true);
    }
  }

  pagesTab.onclick=()=>showPages(true);
  outlineTab.onclick=()=>showPages(false);
  pages.onscroll=schedule;
  for(const [index,button] of buttons.entries())button.onclick=()=>c.go(index);
  pages.addEventListener('focusin',event=>{
    const index=buttons.indexOf(event.target as HTMLButtonElement);
    if(index>=0)setTabStop(index);
  });
  pages.addEventListener('focusout',event=>{
    if(!pages.contains(event.relatedTarget as Node|null))setTabStop(current);
  });
  pages.onkeydown=event=>{
    const index=buttons.indexOf(event.target as HTMLButtonElement);
    const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:
      event.key==='ArrowUp'?index-1:event.key==='ArrowDown'?index+1:NaN;
    if(index<0||Number.isNaN(next)||event.isComposing)return;
    event.preventDefault();
    buttons[Math.max(0,Math.min(buttons.length-1,next))].focus();
  };
  const resize=new ResizeObserver(schedule);
  resize.observe(host);
  resize.observe(pages);
  return {
    schedule,
    updateCurrent,
    setVisible(shown:boolean){
      request++;
      host.hidden=!shown;
      if(shown){
        if(pages.hidden)updateOutlineCurrent(true);
        else reveal(pages,buttons[c.position.page]);
        schedule();
      } else cancelFrame();
    },
    dispose(){disposed=true;request++;cancelFrame();resize.disconnect();},
  };

  function cancelFrame(){
    cancelAnimationFrame(frame);
    frame=0;
  }
}

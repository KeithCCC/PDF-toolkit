import {mountPageContent,type ReaderPageContent} from './viewer-content';
import {f} from './feature-text';
import {r,searchLabel} from './reader-labels';
import {fitScale,pageDimensions,currentPageIndex,wheelZoom,zoomScrollOffset,resolveAnchorIndex,type ViewerPosition} from './document';

type Page={id:string;width:number;height:number;rotation:number};
type Anchor={index:number;fx:number;fy:number;vx:number;vy:number};
type TextMatch = {pageId: string; rectangles: [number, number, number, number][]};
export type ReaderSearchState = {
  query: string; open: boolean; revision?: string;
  result?: {query: string; matches: TextMatch[]; active: number; truncated: boolean};
};
type SearchBatch = {matches: TextMatch[]; nextPage: number | null};
type Context={pages:Page[];position:ViewerPosition;controlsHost:HTMLElement;navigationVisible:boolean;renderPage:(index:number,width:number)=>Promise<string>;search:ReaderSearchState;revision:string;pageContent:(index:number)=>Promise<ReaderPageContent>;searchPages:(query:string,start:number,end:number)=>Promise<SearchBatch>;onError:(error:unknown)=>void};

export function mountViewer(host:HTMLElement,c:Context) {
  let live=true,running=false,generation=0,refreshTimer=0,scrollFrame=0;
  const pending=new Map<number,HTMLElement>();
  const position=c.position;
  position.page=Math.min(Math.max(0,position.page),c.pages.length-1);
  host.innerHTML=`<section class="pdf-viewer"><div class="reader-layout"><nav id="reader-navigation" class="reader-thumbnails" aria-label="${r('page')}">${c.pages.map((_,i)=>`<button data-reader-go="${i}" aria-label="${r('page')} ${i+1}">${i+1}</button>`).join('')}</nav><div class="reader-scroll" tabindex="0" aria-label="PDF"></div></div></section>`;
  const controls=c.controlsHost;
  controls.innerHTML=`<div class="reader-controls"><button id="reader-prev" aria-label="${f('previous')}">‹</button><label><span class="reader-page-label">${r('page')}</span><input id="reader-page" type="number" min="1" max="${c.pages.length}" value="${position.page+1}" aria-label="${r('page')}"><span>/ ${c.pages.length}</span></label><button id="reader-next" aria-label="${f('next')}">›</button><span class="separator"></span><button id="reader-minus" aria-label="${r('zoomOut')}">−</button><label><input id="reader-zoom" type="number" min="10" max="500" step="10" aria-label="${r('zoom')}"><span>%</span></label><button id="reader-plus" aria-label="${r('zoomIn')}">+</button><select id="reader-fit" aria-label="${r('zoom')}"><option value="width">${f('fitWidth')}</option><option value="page">${f('fitPage')}</option><option value="custom">%</option></select></div>`;
  const scroll=host.querySelector<HTMLElement>('.reader-scroll')!;
  const navigation=host.querySelector<HTMLElement>('.reader-thumbnails')!;
  navigation.hidden=!c.navigationVisible;
  const pageInput=controls.querySelector<HTMLInputElement>('#reader-page')!;
  const zoomInput=controls.querySelector<HTMLInputElement>('#reader-zoom')!;
  const fit=controls.querySelector<HTMLSelectElement>('#reader-fit')!;
  scroll.innerHTML=c.pages.map((_,i)=>`<figure class="reader-paper" data-reader-page="${i}"><figcaption>${r('page')} ${i+1}</figcaption></figure>`).join('');
  const figures=[...scroll.querySelectorAll<HTMLElement>('.reader-paper')];
  const navButtons=[...navigation.querySelectorAll<HTMLButtonElement>('[data-reader-go]')];
  let navPage=-1;
  const pageIndices = new Map(c.pages.map((page, index) => [page.id, index]));
  const searchButton = document.createElement('button');
  searchButton.type = 'button';
  searchButton.id = 'reader-search-toggle';
  searchButton.ariaLabel = searchLabel('find');
  searchButton.title = `${searchLabel('find')} (Ctrl+F)`;
  searchButton.setAttribute('aria-keyshortcuts', 'Control+F');
  searchButton.setAttribute('aria-expanded', 'false');
  searchButton.setAttribute('aria-controls', 'reader-search');
  searchButton.innerHTML = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>';
  controls.querySelector('.reader-controls')!.append(searchButton);
  const searchBar = document.createElement('div');
  searchBar.id = 'reader-search';
  searchBar.setAttribute('role', 'search');
  searchBar.ariaLabel = searchLabel('find');
  searchBar.hidden = !c.search.open;
  searchBar.innerHTML = `
    <input id="reader-search-query" type="text" maxlength="256" autocomplete="off" aria-label="${searchLabel('query')}" placeholder="${searchLabel('query')}">
    <button type="button" class="search-submit">${searchLabel('submit')}</button>
    <button type="button" class="search-prev" aria-label="${searchLabel('previous')}" title="${searchLabel('previous')} (Shift+F3)" disabled>‹</button>
    <button type="button" class="search-next" aria-label="${searchLabel('next')}" title="${searchLabel('next')} (F3)" disabled>›</button>
    <output id="reader-search-status" role="status"></output>
    <button type="button" class="search-close" aria-label="${searchLabel('close')}" title="${searchLabel('close')} (Esc)">×</button>`;
  host.querySelector('.reader-layout')!.before(searchBar);
  const searchInput = searchBar.querySelector<HTMLInputElement>('input')!;
  const searchStatus = searchBar.querySelector<HTMLOutputElement>('output')!;
  const previousMatch = searchBar.querySelector<HTMLButtonElement>('.search-prev')!;
  const nextMatch = searchBar.querySelector<HTMLButtonElement>('.search-next')!;
  searchInput.value = c.search.query;
  searchButton.setAttribute('aria-expanded', String(c.search.open));
  let searchGeneration = 0;
  let runningQuery = '';
  let completedQuery = '';
  let matches: TextMatch[] = [];
  let activeMatch = -1;
  let truncated = false;
  let highlights: HTMLElement[] = [];
  let lastViewport={width:0,height:0};
  let remembered:Anchor|undefined;

  function capture(x?:number,y?:number):Anchor {
    const viewport=scroll.getBoundingClientRect();
    const px=x??viewport.left+scroll.clientWidth*.5;
    const py=y??viewport.top+scroll.clientHeight*.4;
    let index=figures.findIndex(p=>{const b=p.getBoundingClientRect();return py>=b.top&&py<=b.bottom;});
    if(index<0) index=Math.min(position.page,figures.length-1);
    const rect=figures[index].getBoundingClientRect();
    return {index,fx:(px-rect.left)/Math.max(1,rect.width),fy:(py-rect.top)/Math.max(1,rect.height),vx:(px-viewport.left)/Math.max(1,scroll.clientWidth),vy:(py-viewport.top)/Math.max(1,scroll.clientHeight)};
  }
  function restore(anchor:Anchor) {
    const figure=figures[anchor.index];
    scroll.scrollLeft=zoomScrollOffset(figure.offsetLeft,anchor.fx,figure.clientWidth,anchor.vx,scroll.clientWidth);
    scroll.scrollTop=zoomScrollOffset(figure.offsetTop,anchor.fy,figure.clientHeight,anchor.vy,scroll.clientHeight);
  }
  function updatePosition() {
    const viewport=scroll.getBoundingClientRect();
    position.page=currentPageIndex(figures.map(p=>p.getBoundingClientRect()),viewport);
    pageInput.value=String(position.page+1);
    if(navPage !== position.page) {
      navButtons[navPage]?.removeAttribute('aria-current');
      navPage=position.page;
      navButtons[navPage].setAttribute('aria-current','page');
    }
    if(!navigation.hidden){
      const navRect=navigation.getBoundingClientRect();
      const buttonRect=navButtons[navPage].getBoundingClientRect();
      if(buttonRect.top<navRect.top) navigation.scrollTop+=buttonRect.top-navRect.top;
      if(buttonRect.bottom>navRect.bottom) navigation.scrollTop+=buttonRect.bottom-navRect.bottom;
    }
    if(position.fit!=='custom') {
      const page=c.pages[position.page],d=pageDimensions(page.width,page.height,page.rotation);
      position.zoom=figures[position.page].clientWidth/d.width;
      zoomInput.value=String(Math.round(position.zoom*100));
    }
    remembered=capture();
    position.anchor={index:remembered.index,pageId:c.pages[remembered.index].id,fx:remembered.fx,fy:remembered.fy};
  }
  const widthFor=(figure:HTMLElement)=>Math.min(2400,Math.max(500,Math.round(figure.clientWidth*devicePixelRatio)));
  function enqueueVisible() {
    if(!live)return;
    const viewport=scroll.getBoundingClientRect();
    pending.clear();
    figures.forEach((figure,index)=>{const rect=figure.getBoundingClientRect();if(rect.bottom>=viewport.top-600&&rect.top<=viewport.bottom+600&&(!figure.querySelector('img')||Number(figure.dataset.renderWidth)!==widthFor(figure)))pending.set(index,figure);});
    void pump();
  }
  async function pump() {
    if(running||!live)return;
    running=true;
    try {
      while(pending.size&&live) {
        const [index,figure]=pending.entries().next().value!;pending.delete(index);
        const ticket=generation,width=widthFor(figure);
        if(figure.querySelector('img')&&Number(figure.dataset.renderWidth)===width)continue;
        try {
          const data=await c.renderPage(index,width);
          if(!live)return;
          if(ticket!==generation)continue;
          const bounds=figure.getBoundingClientRect(),viewport=scroll.getBoundingClientRect();
          if(bounds.bottom<viewport.top-600 || bounds.top>viewport.bottom+600)continue;
          const image=new Image();image.alt=`${r('page')} ${index+1}`;image.src=data;image.draggable=false;
          figure.querySelector('img')?.remove();figure.append(image);figure.dataset.renderWidth=String(width);figure.classList.remove('render-error');
          const rendered=[...scroll.querySelectorAll<HTMLElement>('.reader-paper:has(img)')];
          if(rendered.length>16) {
            rendered.sort((a,b)=>Math.abs(Number(b.dataset.readerPage)-position.page)-Math.abs(Number(a.dataset.readerPage)-position.page));
            for(const old of rendered.slice(0,rendered.length-12)){
              if(Math.abs(Number(old.dataset.readerPage)-position.page)<=5 || selectionIntersects(old))continue;
              old.querySelector('img')?.remove();
              old.querySelector('.reader-page-content')?.remove();
            }
          }
          if(!figure.querySelector('.reader-page-content')){
            try {
              const content=await c.pageContent(index);
              if(!live)return;
              mountPageContent(figure,content,(target,x,y)=>{
                const index=pageIndices.get(target);
                if(index===undefined)return;
                restore({index,fx:x,fy:y,vx:0,vy:0});
                scroll.focus({preventScroll:true});
                updatePosition();
                enqueueVisible();
              });
            } catch(error) {if(live)c.onError(error);}
          }
        } catch(error) {if(live&&ticket===generation){figure.classList.add('render-error');figure.title=String(error);c.onError(error);}}
      }
    } finally {running=false;}
  }
  function layout(anchor?:Anchor) {
    if(!live)return;
    lastViewport={width:scroll.clientWidth,height:scroll.clientHeight};
    const available={width:Math.max(100,scroll.clientWidth-16),height:Math.max(100,scroll.clientHeight)};
    for(const [index,figure] of figures.entries()) {
      const page=c.pages[index],dimensions=pageDimensions(page.width,page.height,page.rotation);
      const scale=position.fit==='custom'?position.zoom:fitScale(dimensions,available,position.fit);
      figure.style.width=`${Math.round(dimensions.width*scale)}px`;figure.style.height=`${Math.round(dimensions.height*scale)}px`;
    }
    if(anchor)restore(anchor);
    fit.value=position.fit;zoomInput.value=String(Math.round(position.zoom*100));
    updatePosition();
    generation++;pending.clear();clearTimeout(refreshTimer);refreshTimer=window.setTimeout(()=>{refreshTimer=0;enqueueVisible();},120);
  }
  function changeZoom(scale:number,x?:number,y?:number) {
    const anchor=capture(x,y);
    position.zoom=Math.max(.1,Math.min(5,scale));position.fit='custom';layout(anchor);
  }
  function go(index:number) {
    index=Math.max(0,Math.min(c.pages.length-1,Math.trunc(index)||0));
    position.page=index;scroll.scrollTop=figures[index].offsetTop;updatePosition();enqueueVisible();
  }
  function showSearch() {
    c.search.open = true;
    searchBar.hidden = false;
    searchButton.setAttribute('aria-expanded', 'true');
    if(activeMatch>=0)displayMatch(false);
    searchInput.focus();
    searchInput.select();
  }
  function clearHighlights() {
    highlights.forEach(element => element.remove());
    highlights = [];
  }
  function clearSearch() {
    searchGeneration++;
    runningQuery = completedQuery = '';
    matches = [];
    activeMatch = -1;
    previousMatch.disabled = nextMatch.disabled = true;
    searchStatus.value = '';
    clearHighlights();
  }
  function closeSearch() {
    if (searchBar.hidden) return false;
    c.search.open = false;
    searchBar.hidden = true;
    searchButton.setAttribute('aria-expanded', 'false');
    clearHighlights();
    scroll.focus({preventScroll:true});
    return true;
  }
  function moveMatch(direction: number) {
    if (!matches.length) return;
    activeMatch = (activeMatch + direction + matches.length) % matches.length;
    displayMatch(true);
  }
  function displayMatch(reveal: boolean) {
    c.search.result={query:completedQuery,matches,active:activeMatch,truncated};
    c.search.revision=c.revision;
    clearHighlights();
    const match = matches[activeMatch];
    if(!match){
      searchStatus.value=searchLabel('empty');
      return;
    }
    const index = pageIndices.get(match.pageId)!;
    highlights = (searchBar.hidden?[]:match.rectangles).map(([left, top, width, height]) => {
      const marker = document.createElement('span');
      marker.className = 'reader-search-highlight';
      marker.ariaHidden = 'true';
      marker.style.left = `${left * 100}%`;
      marker.style.top = `${top * 100}%`;
      marker.style.width = `${width * 100}%`;
      marker.style.height = `${height * 100}%`;
      return marker;
    });
    figures[index].append(...highlights);
    const [left, top, width, height] = match.rectangles[0];
    if(reveal){
      restore({index, fx: left + width / 2, fy: top + height / 2, vx: .5, vy: .4});
      updatePosition();
      enqueueVisible();
    }
    searchStatus.value = `${activeMatch + 1} / ${matches.length}${truncated ? '+' : ''}`;
  }
  async function findMatch(direction = 1, refreshing = false) {
    const query = searchInput.value.trim();
    if (!query || query === runningQuery) return;
    if (query === completedQuery) {
      moveMatch(direction);
      return;
    }

    const ticket = ++searchGeneration;
    runningQuery = query;
    searchStatus.value = searchLabel('pending');
    const found: TextMatch[] = [];
    const maxMatches = 2000;
    try {
      const viewport = scroll.getBoundingClientRect();
      const readingPage = position.page;
      const readingTop = (viewport.top-figures[readingPage].getBoundingClientRect().top)/figures[readingPage].clientHeight;
      const previous = refreshing ? c.search.result?.matches[c.search.result.active] : undefined;
      const ranges = [[readingPage,c.pages.length],[0,readingPage]];
      for(const [first,end] of ranges){
        for(let start:number|null=first;start!==null && start<end;){
          const batch=await c.searchPages(query,start,end);
          if(!live||ticket!==searchGeneration)return;
          found.push(...batch.matches);
          if(found.length>maxMatches)break;
          start=batch.nextPage;
        }
        if(found.length>maxMatches)break;
      }
      completedQuery=query;
      truncated=found.length>maxMatches;
      matches=found.slice(0,maxMatches).sort((a,b)=>pageIndices.get(a.pageId)!-pageIndices.get(b.pageId)!);
      previousMatch.disabled=nextMatch.disabled=!matches.length;
      const prior=previous ? matches.findIndex(match=>match.pageId===previous.pageId &&
        JSON.stringify(match.rectangles)===JSON.stringify(previous.rectangles)) : -1;
      const after=matches.findIndex(match=>{
        const index=pageIndices.get(match.pageId)!;
        return index>readingPage || (index===readingPage &&
          match.rectangles[0][1]+match.rectangles[0][3]>=readingTop);
      });
      activeMatch=prior>=0?prior:direction<0
        ? (after<=0?matches.length-1:after-1)
        : Math.max(0,after);
      displayMatch(!refreshing);
    } catch (error) {
      if (live && ticket === searchGeneration) {
        searchStatus.value = searchLabel('failed');
        c.onError(error);
      }
    } finally {
      if (ticket === searchGeneration) runningQuery = '';
    }
  }
  searchButton.onclick = showSearch;
  searchInput.oninput = () => {
    c.search.query=searchInput.value;
    c.search.result=undefined;
    clearSearch();
  };
  searchInput.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    void findMatch(event.shiftKey ? -1 : 1);
  };
  searchBar.querySelector<HTMLButtonElement>('.search-submit')!.onclick = () => void findMatch();
  searchBar.querySelector<HTMLButtonElement>('.search-close')!.onclick = closeSearch;
  previousMatch.onclick = () => moveMatch(-1);
  nextMatch.onclick = () => moveMatch(1);
  controls.querySelector('#reader-prev')!.addEventListener('click',()=>go(position.page-1));
  controls.querySelector('#reader-next')!.addEventListener('click',()=>go(position.page+1));
  pageInput.onchange=()=>go(Number(pageInput.value)-1);
  navigation.querySelectorAll<HTMLElement>('[data-reader-go]').forEach(button=>button.onclick=()=>go(Number(button.dataset.readerGo)));
  zoomInput.onchange=()=>changeZoom(Number(zoomInput.value)/100||1);
  controls.querySelector('#reader-minus')!.addEventListener('click',()=>changeZoom(position.zoom-.1));
  controls.querySelector('#reader-plus')!.addEventListener('click',()=>changeZoom(position.zoom+.1));
  fit.onchange=()=>{const anchor=capture();position.fit=fit.value as ViewerPosition['fit'];layout(anchor);};
  const wheel=(event:WheelEvent)=>{if(!event.ctrlKey)return;event.preventDefault();const anchor=capture(event.clientX,event.clientY),page=c.pages[anchor.index],dimensions=pageDimensions(page.width,page.height,page.rotation);const actualScale=figures[anchor.index].clientWidth/dimensions.width;changeZoom(wheelZoom(actualScale,event.deltaY,event.deltaMode),event.clientX,event.clientY);};
  scroll.addEventListener('wheel',wheel,{passive:false});
  scroll.addEventListener('copy', event=>{
    const selection=window.getSelection();
    if(!selection || selection.isCollapsed || !event.clipboardData)return;
    const range=selection.getRangeAt(0);
    const fragment=range.cloneContents();
    fragment.querySelectorAll('figcaption,button').forEach(node=>node.remove());
    const text=fragment.textContent;
    if(!text)return;
    event.clipboardData.setData('text/plain',text);
    event.preventDefault();
  });
  scroll.onscroll=()=>{if(scrollFrame)return;scrollFrame=requestAnimationFrame(()=>{scrollFrame=0;if(live){updatePosition();if(!refreshTimer)enqueueVisible();}});};
  scroll.onkeydown=event=>{
    if(event.key==='PageDown'||event.key==='PageUp'){
      event.preventDefault();
      scroll.scrollBy(0,Math.max(1,scroll.clientHeight-48)*(event.key==='PageDown'?1:-1));
    }
  };
  const resize=new ResizeObserver(()=>{if(live&&(scroll.clientWidth!==lastViewport.width||scroll.clientHeight!==lastViewport.height))layout(remembered);});
  const initialPage=position.page,initialAnchor=position.anchor;
  layout(initialAnchor?{...initialAnchor,index:resolveAnchorIndex(initialAnchor,c.pages),vx:.5,vy:.4}:undefined);
  if(!initialAnchor)go(initialPage);
  resize.observe(scroll);enqueueVisible();
  const saved=c.search.result;
  if(saved && saved.query===searchInput.value.trim()){
    if(c.search.revision===c.revision){
      ({query:completedQuery,matches,active:activeMatch,truncated}=saved);
      previousMatch.disabled=nextMatch.disabled=!matches.length;
      displayMatch(false);
    }else void findMatch(1,true);
  }
  function selectionIntersects(element: HTMLElement) {
    const selection=window.getSelection();
    return selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(element);
  }
  return {
    focus:()=>scroll.focus({preventScroll:true}),
    rememberPosition:updatePosition,
    showSearch,
    closeSearch,
    findMatch(direction: number) {
      if (searchBar.hidden) showSearch();
      void findMatch(direction);
    },
    refreshLayout(change?:()=>void){const anchor=capture();change?.();layout(anchor);},
    setNavigationVisible(visible:boolean){const anchor=capture();navigation.hidden=!visible;layout(anchor);},
    dispose(){if(!live)return;updatePosition();live=false;generation++;pending.clear();clearTimeout(refreshTimer);cancelAnimationFrame(scrollFrame);resize.disconnect();scroll.removeEventListener('wheel',wheel);scroll.onscroll=null;scroll.onkeydown=null;controls.replaceChildren();}
  };
}

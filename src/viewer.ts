import {mountPageContent,type ReaderPageContent} from './viewer-content';
import {bindReaderSelection,type SelectedText} from './reader-selection';
import {f} from './feature-text';
import {navigationLabel,r,searchLabel} from './reader-labels';
import {mountReaderNavigation,type OutlineSection} from './reader-navigation';
import {rotationButtons,toolbarIcon} from './toolbar-icons';
import {fitScale,pageDimensions,orientSurface,rotateFraction,currentPageIndex,wheelZoom,zoomScrollOffset,resolveAnchorIndex,type ViewerPosition} from './document';

type Page={id:string;width:number;height:number;rotation:number};
type Anchor={index:number;fx:number;fy:number;vx:number;vy:number};
type TextMatch = {pageId: string; rectangles: [number, number, number, number][]};
export type ReaderSearchState = {
  query: string; open: boolean; revision?: string;
  result?: {query: string; matches: TextMatch[]; active: number; truncated: boolean};
};
type SearchBatch = {matches: TextMatch[]; nextPage: number | null};
import type {HighlightActions} from './reader-highlights';

type Context={positionChanged?:(position:ViewerPosition)=>void;openWeb?:(pageId:string,linkId:number)=>void;highlights?:HighlightActions;pages:Page[];position:ViewerPosition;controlsHost:HTMLElement;pagerHost:HTMLElement;navigationVisible:boolean;renderPage:(index:number,width:number)=>Promise<string>;outline:()=>Promise<OutlineSection[]>;search:ReaderSearchState;revision:string;pageContent:(index:number)=>Promise<ReaderPageContent>;searchPages:(query:string,start:number,end:number)=>Promise<SearchBatch>;onError:(error:unknown)=>void;canCopy:boolean;editSelection?:(index:number,target:SelectedText)=>void};

export function mountViewer(host:HTMLElement,c:Context) {
  let live=true,running=false,generation=0,refreshTimer=0,scrollFrame=0;
  const pending=new Map<number,HTMLElement>();
  const position=c.position;
  const rotations=position.viewRotations??=new Map<string,number>();
  const viewRotation=(index:number)=>rotations.get(c.pages[index].id)??0;
  const dimensionsAt=(index:number)=>{
    const page=c.pages[index];
    return pageDimensions(page.width,page.height,page.rotation+viewRotation(index));
  };
  position.page=Math.min(Math.max(0,position.page),c.pages.length-1);
  host.innerHTML=`<section class="pdf-viewer"><div class="reader-layout"><nav id="reader-navigation" class="reader-thumbnails" aria-label="${navigationLabel('navigation')}"></nav><div class="reader-scroll" tabindex="0" aria-label="PDF"></div></div></section>`;
  const controls=c.controlsHost;
  controls.innerHTML=`
    <div class="reader-controls">
      <button type="button" id="reader-search-toggle" title="${searchLabel('find')} (Ctrl+F)"
        aria-keyshortcuts="Control+F" aria-controls="reader-search" aria-expanded="${c.search.open}">${toolbarIcon('search')}<span>${searchLabel('submit')}</span></button>
      ${rotationButtons(true)}
      <button type="button" id="reader-zoom-toggle" popovertarget="reader-zoom-panel" aria-label="${r('zoom')}" title="${r('zoom')}">
        ${toolbarIcon('zoom')}<span id="reader-zoom-value" aria-hidden="true"></span></button>
      <div id="reader-zoom-panel" popover="auto" role="group" aria-label="${r('zoom')}">
        <div class="reader-zoom-steps">
          <button type="button" id="reader-minus" aria-label="${r('zoomOut')}" title="${r('zoomOut')}">−</button>
          <label><input id="reader-zoom" type="number" min="10" max="500" step="10" aria-label="${r('zoom')}" autofocus><span>%</span></label>
          <button type="button" id="reader-plus" aria-label="${r('zoomIn')}" title="${r('zoomIn')}">+</button>
        </div>
        <select id="reader-fit" aria-label="${r('fit')}"><option value="width">${f('fitWidth')}</option><option value="page">${f('fitPage')}</option><option value="custom">%</option></select>
      </div>
    </div>`;
  const pager=c.pagerHost;
  pager.innerHTML=`<div class="reader-pager" role="group" aria-label="${r('page')}">
    <button type="button" id="reader-prev" aria-label="${f('previous')}" title="${f('previous')}">${toolbarIcon('previous')}</button>
    <label><span class="pager-label">${r('page')}</span><input id="reader-page" type="number" min="1" max="${c.pages.length}" value="${position.page+1}" aria-label="${r('page')}"><span>/ ${c.pages.length}</span></label>
    <button type="button" id="reader-next" aria-label="${f('next')}" title="${f('next')}">${toolbarIcon('next')}</button>
  </div>`;
  const scroll=host.querySelector<HTMLElement>('.reader-scroll')!;
  const linkStatus=document.createElement('span');
  linkStatus.className='reader-link-status';
  scroll.parentElement!.append(linkStatus);
  const showLink=(event:Event)=>{
    const el=(event.target as Element)?.closest<HTMLElement>('[data-web-link],.reader-glyph');
    linkStatus.textContent=el?.title??'';
  };
  scroll.addEventListener('pointermove',showLink);
  scroll.addEventListener('focusin',showLink);
  scroll.addEventListener('pointerleave',()=>{linkStatus.textContent='';});
  scroll.addEventListener('focusout',()=>{linkStatus.textContent='';});
  const navigation=host.querySelector<HTMLElement>('.reader-thumbnails')!;
  navigation.hidden=!c.navigationVisible;
  const pageInput=pager.querySelector<HTMLInputElement>('#reader-page')!;
  const zoomInput=controls.querySelector<HTMLInputElement>('#reader-zoom')!;
  const fit=controls.querySelector<HTMLSelectElement>('#reader-fit')!;
  const zoomButton=controls.querySelector<HTMLButtonElement>('#reader-zoom-toggle')!;
  const zoomPanel=controls.querySelector<HTMLElement>('#reader-zoom-panel')!;
  const zoomValue=controls.querySelector<HTMLElement>('#reader-zoom-value')!;
  zoomPanel.addEventListener('beforetoggle',event=>{
    if((event as ToggleEvent).newState!=='open')return;
    const rect=zoomButton.getBoundingClientRect();
    zoomPanel.style.setProperty('--zoom-button-right',rect.right+'px');
    zoomPanel.style.setProperty('--zoom-button-bottom',rect.bottom+'px');
  });
  zoomPanel.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.isComposing)return;
    event.preventDefault();
    event.stopPropagation();
    zoomPanel.hidePopover();
    zoomButton.focus({preventScroll:true});
  });
  scroll.innerHTML=c.pages.map((_,i)=>`<figure class="reader-paper" data-reader-page="${i}" data-pdf-rotation="${c.pages[i].rotation}"><div class="rotation-surface reader-surface"></div><figcaption>${r('page')} ${i+1}</figcaption></figure>`).join('');
  const figures=[...scroll.querySelectorAll<HTMLElement>('.reader-paper')];
  const surfaces=figures.map(figure=>figure.querySelector<HTMLElement>('.reader-surface')!);
  const pageIndices = new Map(c.pages.map((page, index) => [page.id, index]));
  const rail=mountReaderNavigation(navigation,{
    position,pageCount:c.pages.length,dimensions:dimensionsAt,rotation:viewRotation,
    render:c.renderPage,loadOutline:c.outline,pageIndex:id=>pageIndices.get(id),go,
    follow:(index,target)=>{
      go(index,target.point?rotateFraction({x:target.point[0],y:target.point[1]},viewRotation(index)):undefined);
    },
    bodyBusy:()=>running||refreshTimer!==0||pending.size>0,
  });
  const searchButton = controls.querySelector<HTMLButtonElement>('#reader-search-toggle')!;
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
  let searchGeneration = 0;
  let runningQuery = '';
  let completedQuery = '';
  let matches: TextMatch[] = [];
  let activeMatch = -1;
  let truncated = false;
  let highlights: HTMLElement[] = [];
  let lastViewport={width:0,height:0};
  let remembered:Anchor|undefined;
  let pageJumpScrollTop:number|undefined;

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
    if(scroll.scrollTop!==pageJumpScrollTop){
      pageJumpScrollTop=undefined;
      position.requestedPageId=undefined;
      position.page=currentPageIndex(figures.map(p=>p.getBoundingClientRect()),viewport);
    }
    pageInput.value=String(position.page+1);
    rail.updateCurrent();
    if(position.fit!=='custom') {
      const d=dimensionsAt(position.page);
      position.zoom=figures[position.page].clientWidth/d.width;
      zoomInput.value=String(Math.round(position.zoom*100));
    }
    zoomValue.textContent=zoomInput.value+'%';
    remembered=capture();
    position.anchor={index:remembered.index,pageId:c.pages[remembered.index].id,fx:remembered.fx,fy:remembered.fy};
    c.positionChanged?.(position);
  }
  const widthFor=(index:number)=>Math.min(2400,Math.max(500,Math.round(surfaces[index].clientWidth*devicePixelRatio)));
  function enqueueVisible() {
    if(!live)return;
    const viewport=scroll.getBoundingClientRect();
    pending.clear();
    figures.forEach((figure,index)=>{const rect=figure.getBoundingClientRect();if(rect.bottom>=viewport.top-600&&rect.top<=viewport.bottom+600&&(!figure.querySelector('img')||Number(figure.dataset.renderWidth)!==widthFor(index)))pending.set(index,figure);});
    void pump();
  }
  async function pump() {
    if(running||!live)return;
    running=true;
    try {
      while(pending.size&&live) {
        const [index,figure]=pending.entries().next().value!;pending.delete(index);
        const ticket=generation,width=widthFor(index);
        if(figure.querySelector('img')&&Number(figure.dataset.renderWidth)===width)continue;
        try {
          const data=await c.renderPage(index,width);
          if(!live)return;
          if(ticket!==generation)continue;
          const bounds=figure.getBoundingClientRect(),viewport=scroll.getBoundingClientRect();
          if(bounds.bottom<viewport.top-600 || bounds.top>viewport.bottom+600)continue;
          const image=new Image();image.alt=`${r('page')} ${index+1}`;image.src=data;image.draggable=false;
          figure.querySelector('img')?.remove();surfaces[index].append(image);figure.dataset.renderWidth=String(width);figure.classList.remove('render-error');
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
              mountPageContent(surfaces[index],content,()=>viewRotation(index),(target,x,y)=>{
                const index=pageIndices.get(target);
                if(index===undefined)return;
                const point=rotateFraction({x,y},viewRotation(index));
                restore({index,fx:point.x,fy:point.y,vx:0,vy:0});
                scroll.focus({preventScroll:true});
                updatePosition();
                enqueueVisible();
              },id=>{if(live && figure.isConnected)c.openWeb?.(c.pages[index].id,id);});
            } catch(error) {if(live)c.onError(error);}
          }
        } catch(error) {if(live&&ticket===generation){figure.classList.add('render-error');figure.title=String(error);c.onError(error);}}
      }
    } finally {running=false;rail.schedule();}
  }
  function layout(anchor?:Anchor) {
    if(!live)return;
    pageJumpScrollTop=undefined;
    lastViewport={width:scroll.clientWidth,height:scroll.clientHeight};
    const available={width:Math.max(100,scroll.clientWidth-16),height:Math.max(100,scroll.clientHeight)};
    for(const [index,figure] of figures.entries()) {
      const dimensions=dimensionsAt(index);
      orientSurface(surfaces[index],viewRotation(index));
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
  function go(index:number,point?:{x:number;y:number}) {
    index=Math.max(0,Math.min(c.pages.length-1,Math.trunc(index)||0));
    if(point)restore({index,fx:point.x,fy:point.y,vx:0,vy:0});
    else scroll.scrollTop=figures[index].offsetTop;
    // At low zoom several pages can fit even when scrolled to the end. Keep
    // the requested page current until the viewport moves.
    position.page=index;
    position.requestedPageId=c.pages[index].id;
    pageJumpScrollTop=scroll.scrollTop;
    updatePosition();
    enqueueVisible();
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
    surfaces[index].append(...highlights);
    const [left, top, width, height] = match.rectangles[0];
    if(reveal){
      const center=rotateFraction({x:left+width/2,y:top+height/2},viewRotation(index));
      restore({index,fx:center.x,fy:center.y,vx:.5,vy:.4});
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
        if(index!==readingPage)return index>readingPage;
        const [x,y,width,height]=match.rectangles[0];
        const angle=viewRotation(index);
        const first=rotateFraction({x,y},angle);
        const last=rotateFraction({x:x+width,y:y+height},angle);
        return Math.max(first.y,last.y)>=readingTop;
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
  searchButton.onclick = () => {
    if(searchBar.hidden)showSearch();
    else {
      closeSearch();
      searchButton.focus({preventScroll:true});
    }
  };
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
  pager.querySelector('#reader-prev')!.addEventListener('click',()=>go(position.page-1));
  pager.querySelector('#reader-next')!.addEventListener('click',()=>go(position.page+1));
  pageInput.onchange=()=>go(Number(pageInput.value)-1);
  zoomInput.onchange=()=>changeZoom(Number(zoomInput.value)/100||1);
  controls.querySelector('#reader-minus')!.addEventListener('click',()=>changeZoom(position.zoom-.1));
  controls.querySelector('#reader-plus')!.addEventListener('click',()=>changeZoom(position.zoom+.1));
  fit.onchange=()=>{const anchor=capture();position.fit=fit.value as ViewerPosition['fit'];layout(anchor);};
  controls.querySelectorAll<HTMLButtonElement>('[data-rotate]').forEach(button=>button.onclick=()=>{
    const index=position.page;
    const rotation=(viewRotation(index)+Number(button.dataset.rotate)+360)%360;
    if(rotation)rotations.set(c.pages[index].id,rotation);
    else rotations.delete(c.pages[index].id);
    layout();
    go(index);
  });
  const wheel=(event:WheelEvent)=>{if(!event.ctrlKey)return;event.preventDefault();const anchor=capture(event.clientX,event.clientY),dimensions=dimensionsAt(anchor.index);const actualScale=figures[anchor.index].clientWidth/dimensions.width;changeZoom(wheelZoom(actualScale,event.deltaY,event.deltaMode),event.clientX,event.clientY);};
  scroll.addEventListener('wheel',wheel,{passive:false});
  const unbindSelection=bindReaderSelection(scroll,c.canCopy,c.editSelection,c.onError,c.highlights);
  scroll.onscroll=()=>{if(scrollFrame)return;scrollFrame=requestAnimationFrame(()=>{scrollFrame=0;if(live){updatePosition();if(!refreshTimer)enqueueVisible();}});};
  scroll.onkeydown=event=>{
    if(event.key==='PageDown'||event.key==='PageUp'){
      event.preventDefault();
      scroll.scrollBy(0,Math.max(1,scroll.clientHeight-48)*(event.key==='PageDown'?1:-1));
    }
  };
  const resize=new ResizeObserver(()=>{if(live&&(scroll.clientWidth!==lastViewport.width||scroll.clientHeight!==lastViewport.height))layout(remembered);});
  const initialPage=position.page,initialAnchor=position.anchor;
  // A zoomed-out viewport can contain several pages. Its anchor restores the scroll
  // offset, while the explicit page jump (or the on-disk page number) restores the pager.
  const requestedPage=position.requestedPageId ? pageIndices.get(position.requestedPageId)
    : initialAnchor && !initialAnchor.pageId ? initialPage : undefined;
  layout(initialAnchor?{...initialAnchor,index:resolveAnchorIndex(initialAnchor,c.pages),vx:.5,vy:.4}:undefined);
  if(!initialAnchor)go(initialPage);
  else if(requestedPage!==undefined){
    position.page=requestedPage;
    position.requestedPageId=c.pages[requestedPage].id;
    pageJumpScrollTop=scroll.scrollTop;
    updatePosition();
  }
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
    setNavigationVisible(visible:boolean){const anchor=capture();rail.setVisible(visible);layout(anchor);},
    dispose(){if(!live)return;updatePosition();live=false;rail.dispose();generation++;pending.clear();clearTimeout(refreshTimer);cancelAnimationFrame(scrollFrame);resize.disconnect();unbindSelection();scroll.removeEventListener('wheel',wheel);scroll.onscroll=null;scroll.onkeydown=null;controls.replaceChildren();pager.replaceChildren();}
  };
}

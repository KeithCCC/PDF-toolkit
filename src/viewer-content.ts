import {localFraction} from './document';
import {f} from './feature-text';

type Rect = [number, number, number, number];
export type ReaderPageContent = {
  webLinks?: {rect: Rect; linkId: number; url: string}[];
  highlights?: [string,Rect[]][];
  glyphs: {text: string; rect: Rect | null; pdf_bounds?: Rect | null; angle: number; source?: string}[];
  links: {rect: Rect; pageId: string; x: number; y: number}[];
};

export function mountPageContent(
  figure: HTMLElement,
  content: ReaderPageContent,
  rotation:()=>number,
  follow: (pageId: string, x: number, y: number) => void,
  openWeb?: (id: number) => void,
) {
  const layer=document.createElement('div');
  layer.className='reader-page-content';
  const position=(element: HTMLElement,[left,top,width,height]:Rect)=>{
    element.style.left=`${left*100}%`;
    element.style.top=`${top*100}%`;
    element.style.width=`${width*100}%`;
    element.style.height=`${height*100}%`;
  };
  for(const glyph of content.glyphs){
    if(!glyph.rect){
      layer.append(document.createTextNode(glyph.text));
      continue;
    }
    const span=document.createElement('span');
    span.className='reader-glyph';
    if(glyph.source)span.dataset.textSource=glyph.source;
    if(glyph.pdf_bounds){
      span.dataset.pdfBounds=JSON.stringify(glyph.pdf_bounds);
      span.dataset.pdfVertical=String(Math.abs(Math.sin((glyph.angle-Number(figure.closest<HTMLElement>('[data-reader-page]')?.dataset.pdfRotation??0))*Math.PI/180))>.707);
    }
    position(span,glyph.rect);
    // Keep the text's inline direction aligned with rotated PDF content.
    const angle=((glyph.angle%360)+360)%360;
    const vertical=(angle>=45 && angle<135)||(angle>=225 && angle<315);
    if(angle>=45 && angle<135)span.style.writingMode='vertical-rl';
    if(angle>=225 && angle<315){
      span.style.writingMode='vertical-rl';
      span.style.transform='rotate(180deg)';
    }
    if(angle>=135 && angle<225)span.style.transform='rotate(180deg)';
    span.style.fontSize=`${((vertical ? glyph.rect[2] : glyph.rect[3])*100)}cq${vertical?'w':'h'}`;
    span.textContent=glyph.text;
    layer.append(span);
  }
  if(content.glyphs.length)layer.append(document.createTextNode('\n'));
  for(const [id,rects] of content.highlights??[]){
    for(const [i,rect] of rects.entries()){
      const button=document.createElement('button');
      button.type='button'; button.className='reader-highlight-hit'; button.dataset.highlightId=id;
      button.ariaLabel=f('highlight'); button.tabIndex=i===0?0:-1;
      position(button,rect); layer.append(button);
    }
  }
  const links = [
    ...content.links.map(link=>({rect:link.rect, label:f('openPageLink'), web:false, run:()=>follow(link.pageId,link.x,link.y)})),
    ...(content.webLinks??[]).map(link=>({rect:link.rect,label:link.url, web:true, run:()=>openWeb?.(link.linkId)})),
  ];
  const at=(event:MouseEvent)=>{
    const {x,y}=localFraction({x:event.clientX,y:event.clientY},figure.getBoundingClientRect(),rotation());
    return links.find(({rect:[left,top,width,height]})=>x>=left && x<=left+width && y>=top && y<=top+height);
  };
  let start: {x:number;y:number}|undefined;
  let dragged=false;
  layer.onpointerdown=e=>{start={x:e.clientX,y:e.clientY};dragged=false;};
  layer.onpointermove=e=>{
    if(start && e.buttons && Math.hypot(e.clientX-start.x,e.clientY-start.y)>4)dragged=true;
    const glyph=(e.target as Element).closest<HTMLElement>('.reader-glyph');
    if(glyph){const link=at(e);glyph.title=link?.web?link.label:'';}
  };
  for(const link of links){
    const button=document.createElement('button');
    button.type='button';
    button.className='reader-page-link';
    button.ariaLabel=link.label;
    button.title=link.label;
    if(link.web)button.dataset.webLink='true';
    position(button,link.rect);
    button.onclick=e=>{if(e.detail===0 || (!dragged && window.getSelection()?.isCollapsed))link.run();};
    layer.append(button);
  }
  layer.onclick=event=>{
    if(!(event.target as Element).closest('.reader-glyph') || !window.getSelection()?.isCollapsed)return;
    const link=dragged?undefined:at(event);
    if(link){
      event.stopPropagation();
      link.run();
    }
  };
  figure.append(layer);
}

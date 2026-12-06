import {f} from './feature-text';

type Rect = [number, number, number, number];
export type ReaderPageContent = {
  glyphs: {text: string; rect: Rect | null; angle: number; source?: string}[];
  links: {rect: Rect; pageId: string; x: number; y: number}[];
};

export function mountPageContent(
  figure: HTMLElement,
  content: ReaderPageContent,
  follow: (pageId: string, x: number, y: number) => void,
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
  for(const link of content.links){
    const button=document.createElement('button');
    button.type='button';
    button.className='reader-page-link';
    button.ariaLabel=f('openPageLink');
    position(button,link.rect);
    button.onclick=()=>follow(link.pageId,link.x,link.y);
    layer.append(button);
  }
  layer.onclick=event=>{
    if(!(event.target as Element).closest('.reader-glyph') || !window.getSelection()?.isCollapsed)return;
    const bounds=figure.getBoundingClientRect();
    const x=(event.clientX-bounds.left)/bounds.width, y=(event.clientY-bounds.top)/bounds.height;
    const link=content.links.find(({rect:[left,top,width,height]})=>
      x>=left && x<=left+width && y>=top && y<=top+height
    );
    if(link)follow(link.pageId,link.x,link.y);
  };
  figure.append(layer);
}

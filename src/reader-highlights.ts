import {openContextMenu} from './context-menu';
import {f} from './feature-text';

type Bounds=[number,number,number,number];
type Quad=[number,number,number,number,number,number,number,number];
export type HighlightSelection={index:number;quads:Quad[]};
export type HighlightActions={
  add:(selections:HighlightSelection[])=>void;
  change:(index:number,id:string,color:'yellow'|'green'|'pink'|null)=>void;
};

export function selectionHighlights(scroll:HTMLElement,range:Range):HighlightSelection[] {
  const result:HighlightSelection[]=[];
  for(const page of scroll.querySelectorAll<HTMLElement>('[data-reader-page]')){
    if(!range.intersectsNode(page))continue;
    const layer=page.querySelector('.reader-page-content');
    if(!layer)return []; // Never silently truncate a selection across unloaded pages.
    const quads:Quad[]=[];
    let line:Bounds|undefined,vertical=false;
    const flush=()=>{
      if(line){
        const [l,b,r,t]=line;
        quads.push([l,t,r,t,l,b,r,b]);
        line=undefined;
      }
    };
    for(const node of layer.childNodes){
      if(node instanceof Text){if(node.data.includes('\n'))flush();continue;}
      if(!(node instanceof HTMLElement) || !node.dataset.pdfBounds || !range.intersectsNode(node))continue;
      const text=node.firstChild;
      if(!text || (text===range.startContainer && range.startOffset===text.textContent?.length) ||
        (text===range.endContainer && range.endOffset===0))continue;
      const box=JSON.parse(node.dataset.pdfBounds) as Bounds;
      const [l,b,r,t]=box;
      if(r<=l || t<=b)continue;
      const nextVertical=node.dataset.pdfVertical==='true';
      if(line){
        const overlap=nextVertical?Math.min(r,line[2])-Math.max(l,line[0]):Math.min(t,line[3])-Math.max(b,line[1]);
        const thickness=nextVertical?Math.min(r-l,line[2]-line[0]):Math.min(t-b,line[3]-line[1]);
        const gap=nextVertical?Math.max(b-line[3],line[1]-t):Math.max(l-line[2],line[0]-r);
        if(vertical!==nextVertical || overlap<thickness*.5 || gap>thickness)flush();
      }
      vertical=nextVertical;
      line=line?[Math.min(line[0],l),Math.min(line[1],b),Math.max(line[2],r),Math.max(line[3],t)]:box;
    }
    flush();
    if(quads.length)result.push({index:Number(page.dataset.readerPage),quads});
  }
  return result;
}

export function manageHighlight(scroll:HTMLElement,event:MouseEvent,actions:HighlightActions){
  if(!window.getSelection()?.isCollapsed)return;
  const target=event.target as HTMLElement;
  if(target.closest('.reader-page-link'))return;
  const page=target.closest<HTMLElement>('[data-reader-page]');
  if(!page)return;
  const button=target.closest<HTMLElement>('[data-highlight-id]') ??
    [...page.querySelectorAll<HTMLElement>('[data-highlight-id]')].find(el=>{
      const rect=el.getBoundingClientRect();
      return event.clientX>=rect.left && event.clientX<=rect.right && event.clientY>=rect.top && event.clientY<=rect.bottom;
    });
  if(!button)return;
  const change=(color:'yellow'|'green'|'pink'|null)=>actions.change(Number(page.dataset.readerPage),button.dataset.highlightId!,color);
  openContextMenu({trigger:scroll,label:f('highlight'),anchor:button.getBoundingClientRect(),focus:true,commands:[
    ...(['yellow','green','pink'] as const).map(color=>({id:'highlight-'+color,label:f(color),run:()=>change(color)})),
    {id:'delete-highlight',label:f('deleteHighlight'),run:()=>change(null)},
  ]});
  event.preventDefault();
}

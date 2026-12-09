export type DocumentMode='view'|'edit';
export type Capabilities={ view: boolean; copy_text: boolean; assemble: boolean; annotate: boolean; modify_text: boolean; };
export type DocumentState={ mode: DocumentMode; active_group: string; capabilities: Capabilities; outputs: Record<string,{ destination: null|{ canonical_path: string; fingerprint: string ;}; saved_content_digest: string|null ;}>; project_path: string|null ;};
export type ViewerPosition={ page: number; zoom: number; fit: 'width'|'page'|'custom';viewRotations?:Map<string,number>;requestedPageId?:string;anchor?:{index:number;pageId?:string;fx:number;fy:number};};
export function pageDimensions(width: number,height: number,rotation: number) { return rotation%180? { width: height,height: width }:{ width,height }; }
export function fitScale(page: { width: number; height: number ;},available: { width: number; height: number ;},fit: 'width'|'page') {
  const width=Math.max(100,available.width-48)/page.width;
  return Math.max(0.1,Math.min(5,fit==='width'? width:Math.min(width,Math.max(100,available.height-48)/page.height)));
}
type Point = {x:number; y:number};
export function rotateFraction({x,y}:Point, degrees:number):Point {
  switch ((degrees % 360 + 360) % 360) {
    case 90: return {x:1-y, y:x};
    case 180: return {x:1-x, y:1-y};
    case 270: return {x:y, y:1-x};
    default: return {x,y};
  }
}

export function localFraction(client:Point, rect:Pick<DOMRect,'left'|'top'|'width'|'height'>, rotation:number) {
  return rotateFraction({x:(client.x-rect.left)/rect.width, y:(client.y-rect.top)/rect.height}, -rotation);
}

export function pagePoint(client:Point,rect:Pick<DOMRect,'left'|'top'|'width'|'height'>,page:{width:number;height:number},rotation=0) {
  const {x,y}=localFraction(client,rect,rotation);
  return {x:Math.max(0,Math.min(page.width,x*page.width)), y:Math.max(0,Math.min(page.height,y*page.height))};
}

export function orientSurface(surface:HTMLElement, rotation:number) {
  const sideways=rotation%180!==0;
  surface.style.width=sideways?'100cqh':'100%';
  surface.style.height=sideways?'100cqw':'100%';
  surface.style.transform=`translate(-50%, -50%) rotate(${rotation}deg)`;
}

export function currentPageIndex(pages: { top: number; bottom: number ;}[],viewport: { top: number; height: number ;}) {
  const readingLine=viewport.top+Math.min(150,viewport.height*.25);
  const index=pages.findIndex(p => p.bottom>readingLine);
  return index<0? Math.max(0,pages.length-1):index;
}

export function wheelZoom(scale:number,delta:number,mode:number) {
  if(!Number.isFinite(delta)||!Number.isFinite(scale)) return Number.isFinite(scale)?scale:1;
  const pixels=delta*(mode===1?16:mode===2?800:1);
  return Math.max(.1,Math.min(5,scale*Math.exp(-pixels*.002)));
}

export function zoomScrollOffset(pageOffset:number,pageFraction:number,newExtent:number,viewportFraction:number,viewportExtent:number) {
  return pageOffset+pageFraction*newExtent-viewportFraction*viewportExtent;
}

export function resolveAnchorIndex(anchor:{index:number;pageId?:string},pages:readonly {id:string}[]) {
  if(!pages.length)return -1;
  const found=anchor.pageId?pages.findIndex(page=>page.id===anchor.pageId):-1;
  return found>=0?found:Math.max(0,Math.min(pages.length-1,Number.isFinite(anchor.index)?Math.trunc(anchor.index):0));
}

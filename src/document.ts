export type DocumentMode='view'|'edit';
export type Capabilities={ view: boolean; copy_text: boolean; assemble: boolean; annotate: boolean; modify_text: boolean; };
export type DocumentState={ mode: DocumentMode; active_group: string; capabilities: Capabilities; outputs: Record<string,{ destination: null|{ canonical_path: string; fingerprint: string ;}; saved_content_digest: string|null ;}>; project_path: string|null ;};
export type ViewerPosition={ page: number; zoom: number; fit: 'width'|'page'|'custom' ;};
export function pageDimensions(width: number,height: number,rotation: number) { return rotation%180? { width: height,height: width }:{ width,height }; }
export function fitScale(page: { width: number; height: number ;},available: { width: number; height: number ;},fit: 'width'|'page') {
  const width=Math.max(100,available.width-48)/page.width;
  return Math.max(0.1,Math.min(5,fit==='width'? width:Math.min(width,Math.max(100,available.height-48)/page.height)));
}
export function pagePoint(client: { x: number; y: number ;},rect: { left: number; top: number; width: number; height: number ;},page: { width: number; height: number ;}) {
  return { x: Math.max(0,Math.min(page.width,(client.x-rect.left)/rect.width*page.width)),y: Math.max(0,Math.min(page.height,(client.y-rect.top)/rect.height*page.height)) };
}

export function currentPageIndex(pages: { top: number; bottom: number ;}[],viewport: { top: number; height: number ;}) {
  const readingLine=viewport.top+Math.min(150,viewport.height*.25);
  const index=pages.findIndex(p => p.bottom>readingLine);
  return index<0? Math.max(0,pages.length-1):index;
}

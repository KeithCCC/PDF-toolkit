import { f } from './feature-text';
import { getLocale } from './i18n/index';
import { pagePoint } from './document';
export type TextStyle={ font_family: string; font_size: number; bold: boolean; italic: boolean; underline: boolean; color: string; alignment: string ;};
export type TextBox={ id: string; text: string; x: number; y: number; width: number; height: number; style: TextStyle ;};
type Locator={ object_index: number; fingerprint: string; box_id: string|null ;};
type Region={ locator: Locator; text: string; x: number; y: number; width: number; height: number; style: TextStyle; supported: boolean; reason: string|null; text_box: TextBox|null ;};
export type TextEdits={ boxes: TextBox[]; replacements: { locator: Locator; replacement: TextBox ;}[] ;};
type Font={ id: string; family: string; bold: boolean; italic: boolean ;};
type Context={ page: { id: string; width: number; height: number ;}; tool: 'edit'|'add'; call: <T=any>(request: object) => Promise<T>; change: (request: object) => Promise<boolean>; dialog: (title: string,body: string,wide?: boolean) => HTMLDialogElement; notice: (message: string,error?: boolean) => void; pageNumber:number; pageCount:number; canOrganize:boolean; navigate:(mode:'view'|'edit')=>void; onClose:(save:boolean)=>void ;};
const escape=(s: unknown) => String(s??'').replace(/[&<>"']/g,c => ({ '&': '&amp;','<': '&lt;','>': '&gt;','"': '&quot;',"'": '&#39;' }[c]!));
export async function openTextEditor(c: Context) {
  const [fonts]=await Promise.all([c.call<Font[]>({ op: 'available_fonts' })]);
  const page=c.page; let tool=c.tool; let selection: { kind: 'new'|'native'|'pending'; box: TextBox; locator?: Locator ;}|null=null;
  const d=c.dialog(f(tool==='add'?'addText':'editText'),`<div class="mode-switch text-tools" role="group" aria-label="${f('documentModes')}"><button type="button" id="text-view-mode">${f('view')}</button><span class="text-tool-pair" role="group" aria-label="${f('textEditing')}"><button type="button" id="text-edit-tool">${f('editText')}</button><button type="button" id="text-add-tool">${f('addText')}</button></span><button type="button" id="text-organize-mode" ${c.canOrganize?'':'disabled'}>${f('organize')}</button></div><div class="text-page-heading"><strong>${f('page')} ${c.pageNumber} / ${c.pageCount}</strong><span id="text-tool-help"></span></div><p class="hint">${f('originalOrientation')}</p><div id="text-font-repair" hidden></div><div class="text-editor-layout"><div class="text-page-scroll"><div class="text-page" style="aspect-ratio:${page.width}/${page.height}"><img id="text-page-image" alt="PDF"><div id="text-regions"></div></div></div><form id="text-editor-form"><fieldset id="text-controls" disabled><label>${f('text')}<textarea id="text-content" rows="5"></textarea></label><label>${f('font')}<select id="text-font">${[...new Map(fonts.map(font => [font.id,font])).values()].map(font => `<option value="${escape(font.id)}">${escape(font.family)}</option>`).join('')}</select></label><label>${f('size')}<input id="text-size" type="number" min="6" max="144" step="0.5"></label><div class="text-style-checks">${(['bold','italic','underline'] as const).map(k => `<label><input type="checkbox" id="text-${k}">${f(k)}</label>`).join('')}</div><p id="text-font-note" class="hint"></p><div class="text-geometry">${(['x','y','width','height'] as const).map(k => `<label>${f(k)} (pt)<input id="text-${k}" type="number" step="0.1" min="${k==='width'||k==='height'? 10:0}" max="3000"></label>`).join('')}</div><label>${f('color')}<input id="text-color" type="color"></label><label>${f('align')}<select id="text-align">${(['left','center','right'] as const).map(k => `<option value="${k}">${f(k)}</option>`).join('')}</select></label><div class="dialog-actions"><button type="button" id="text-delete">${f('remove')}</button><button type="submit" class="primary">${f('apply')}</button></div></fieldset></form></div><div class="dialog-actions text-draft-actions"><button type="button" id="text-discard-input">${f('discardInput')}</button><button type="button" id="text-apply-close" class="primary">${f('applyClose')}</button></div>`,true);
  const $=<T extends HTMLElement=HTMLElement>(selector: string) => d.querySelector<T>(selector)!;
  d.classList.add('text-workspace');
  d.dataset.pageId=page.id;
  const image=$<HTMLImageElement>('#text-page-image'); const surface=$('.text-page'); const overlays=$('#text-regions');
  let data: { regions: Region[]; edits: TextEdits; unresolvedFonts:string[] ;}; let live=true; let applying=false; let saving=false; let composing=false; let selectionBaseline="";const nativeIds=new Map<string,string>();const nativeId=(r:Region)=>{const key=JSON.stringify(r.locator);if(!nativeIds.has(key))nativeIds.set(key,crypto.randomUUID());return nativeIds.get(key)!;};
  const read=() => { if(!selection) return null; const b=structuredClone(selection.box); b.text=$<HTMLTextAreaElement>('#text-content').value; for(const k of ['x','y','width','height'] as const) b[k]=Number($<HTMLInputElement>('#text-'+k).value); b.style={ font_family: $<HTMLSelectElement>('#text-font').value,font_size: Number($<HTMLInputElement>('#text-size').value),bold: $<HTMLInputElement>('#text-bold').checked,italic: $<HTMLInputElement>('#text-italic').checked,underline: $<HTMLInputElement>('#text-underline').checked,color: $<HTMLInputElement>('#text-color').value,alignment: $<HTMLSelectElement>('#text-align').value }; return b; };
  const styles=() => {
    const id=$<HTMLSelectElement>('#text-font').value;
    const faces=fonts.filter(font=>font.id===id);
    let unavailable=!faces.length;
    for(const k of ['bold','italic'] as const) {
      const input=$<HTMLInputElement>('#text-'+k);
      const other=k==='bold'?'italic':'bold';
      const available=faces.some(face=>face[k]&&face[other]===$<HTMLInputElement>('#text-'+other).checked);
      input.disabled=!input.checked&&!available;
      if(input.checked&&!available)unavailable=true;
    }
    $('#text-font-note').textContent=unavailable?f('fontUnavailable'):'';
  };
  const selectNow=(item: NonNullable<typeof selection>) => { selection=item; $<HTMLFieldSetElement>('#text-controls').disabled=false; const b=item.box; $<HTMLTextAreaElement>('#text-content').value=b.text; for(const k of ['x','y','width','height'] as const) $<HTMLInputElement>('#text-'+k).value=String(Math.round(b[k]*10)/10); $<HTMLSelectElement>('#text-font').value=b.style.font_family; if(!$<HTMLSelectElement>('#text-font').value) { const option=new Option(b.style.font_family+' ('+f('fontUnavailable')+')',b.style.font_family);$<HTMLSelectElement>('#text-font').add(option);$<HTMLSelectElement>('#text-font').value=b.style.font_family; } $<HTMLInputElement>('#text-size').value=String(b.style.font_size); for(const k of ['bold','italic','underline'] as const) $<HTMLInputElement>('#text-'+k).checked=b.style[k]; $<HTMLInputElement>('#text-color').value=b.style.color; $<HTMLSelectElement>('#text-align').value=b.style.alignment; styles(); selectionBaseline=JSON.stringify(read()); draw(); };
  const select=async(item:NonNullable<typeof selection>)=>{if(applying||selection?.box.id===item.box.id)return;if(await commitDraft()){selectNow(item);$<HTMLTextAreaElement>('#text-content').focus({preventScroll:true});}};
  const put=(box: TextBox,key: string,onSelect: () => void,supported=true,reason?: string|null) => { const button=document.createElement('button'); button.type='button'; button.className='text-region'+(selection?.box.id===key? ' selected':''); button.style.cssText=`left:${box.x/page.width*100}%;top:${box.y/page.height*100}%;width:${box.width/page.width*100}%;height:${box.height/page.height*100}%`; button.ariaLabel=box.text; button.title=reason??box.text; button.disabled=!supported; let dragged=false; button.onclick=e => { e.stopPropagation(); if(dragged) { dragged=false; return; } onSelect(); }; button.onpointerdown=e => { if(selection?.box.id!==key||e.button!==0) return; const rect=button.getBoundingClientRect(); const resizing=e.clientX>rect.right-12&&e.clientY>rect.bottom-12; dragged=false; const start=pagePoint({ x: e.clientX,y: e.clientY },surface.getBoundingClientRect(),page); const initial=read()!; button.setPointerCapture(e.pointerId); button.onpointermove=ev => { const now=pagePoint({ x: ev.clientX,y: ev.clientY },surface.getBoundingClientRect(),page); dragged=true; if(resizing) { const width=Math.max(10,Math.min(page.width-initial.x,initial.width+now.x-start.x)); const height=Math.max(10,Math.min(page.height-initial.y,initial.height+now.y-start.y)); $<HTMLInputElement>('#text-width').value=width.toFixed(1); $<HTMLInputElement>('#text-height').value=height.toFixed(1); button.style.width=width/page.width*100+'%'; button.style.height=height/page.height*100+'%'; return; } const x=Math.max(0,Math.min(page.width-initial.width,initial.x+now.x-start.x)); const y=Math.max(0,Math.min(page.height-initial.height,initial.y+now.y-start.y)); $<HTMLInputElement>('#text-x').value=x.toFixed(1); $<HTMLInputElement>('#text-y').value=y.toFixed(1); button.style.left=x/page.width*100+'%'; button.style.top=y/page.height*100+'%'; }; button.onpointerup=() => { button.onpointermove=null; button.onpointerup=null; selection!.box=read()!; }; }; overlays.append(button); };
  function draw() { overlays.innerHTML=''; for(const r of data.regions) { const edit=data.edits.replacements.find(e => JSON.stringify(e.locator)===JSON.stringify(r.locator)); const b=edit?.replacement??r.text_box??{ id: nativeId(r),text: r.text,x: r.x,y: Math.max(0,r.y),width: Math.min(page.width-r.x,Math.max(30,r.width)),height: Math.min(page.height-r.y,Math.max(r.height,50)),style: r.style }; if(!b.text) continue; put(b,b.id,() => select({ kind: 'native',box: structuredClone(b),locator: r.locator }),r.supported,r.reason); } for(const b of data.edits.boxes) put(b,b.id,() => select({ kind: 'pending',box: structuredClone(b) })); if(selection?.kind==='new') put(selection.box,selection.box.id,() => { }); }
  async function reload() {
    const next=await c.call<typeof data>({op:'inspect_text',pageId:page.id});
    let png:string;
    try {png=await c.call<string>({op:'thumbnail',id:page.id,width:1400});}
    catch(error){c.notice(String(error),true);png=await c.call<string>({op:'thumbnail',id:page.id,width:1400,originalText:true});}
    if(!live)return;
    data=next;image.src=png;draw();
    const repair=$('#text-font-repair');repair.hidden=!data.unresolvedFonts.length;
    if(data.unresolvedFonts.length){
      repair.innerHTML=`<p>${f('fontUnavailable')} ${data.unresolvedFonts.map(escape).join(', ')}</p><label>${f('font')} <select id="text-replacement-font">${[...new Map(fonts.filter(font=>!font.bold&&!font.italic).map(font=>[font.id,font])).values()].map(font=>`<option value="${escape(font.id)}">${escape(font.family)}</option>`).join('')}</select></label><button id="text-repair-fonts">${f('replaceFonts')}</button>`;
      $('#text-repair-fonts').onclick=async()=>{if(applying)return;applying=true;try{if(await c.change({op:'replace_unavailable_fonts',family:$<HTMLSelectElement>('#text-replacement-font').value})){selection=null;$<HTMLFieldSetElement>('#text-controls').disabled=true;await reload();}}finally{applying=false;}};
    }
    if(tool==='edit'&&!data.regions.length&&!data.edits.boxes.length)$('#text-tool-help').textContent=f('unsupported');
  }
  surface.onclick=async e => { if(tool!=='add'||applying||!data) return; const point=pagePoint({ x: e.clientX,y: e.clientY },surface.getBoundingClientRect(),page); if(!await commitDraft())return;const b: TextBox={ id: crypto.randomUUID(),text: '',x: Math.min(point.x,page.width-30),y: Math.min(point.y,page.height-40),width: Math.max(20,Math.min(240,page.width-point.x)),height: Math.max(30,Math.min(100,page.height-point.y)),style: { font_family: getLocale()==='ja'? 'noto-sans-jp':'Helvetica',font_size: 16,bold: false,italic: false,underline: false,color: '#202020',alignment: 'left' } }; selectNow({ kind: 'new',box: b }); $<HTMLTextAreaElement>('#text-content').focus(); };
  function showTool(next: 'edit'|'add') {
    tool=next;
    surface.dataset.tool=tool;
    $('#text-tool-help').textContent=f(tool==='add'?'placeText':'pickText');
    $('.dialog-title h2').textContent=f(tool==='add'?'addText':'editText');
    for(const candidate of ['edit','add']){
      $(`#text-${candidate}-tool`).setAttribute('aria-pressed',String(candidate===tool));
    }
  }
  async function switchTool(next:'edit'|'add'){
    if(tool===next || !data || !await commitDraft())return;
    selection=null;
    $<HTMLFieldSetElement>('#text-controls').disabled=true;
    showTool(next);
    draw();
    if(next==='edit'&&!data.regions.length&&!data.edits.boxes.length)$('#text-tool-help').textContent=f('unsupported');
  }
  $('#text-edit-tool').onclick=()=>void switchTool('edit');
  $('#text-add-tool').onclick=()=>void switchTool('add');
  showTool(tool);
  $<HTMLSelectElement>('#text-font').onchange=styles; for(const k of ['bold','italic']) $<HTMLInputElement>('#text-'+k).onchange=styles;
  const apply=async (remove=false,onlyChanged=false) => { if(applying||composing) return false; if(!selection) return true; const b=read()!;if(onlyChanged&&JSON.stringify(b)===selectionBaseline)return true; if(remove) b.text=''; let request: object; if(selection.kind==='native') request={ op: 'apply_text_edit',pageId: page.id,edit: { locator: selection.locator,replacement: b } }; else if(remove) request={ op: 'delete_text_box',pageId: page.id,boxId: b.id }; else request={ op: 'upsert_text_box',pageId: page.id,box: b }; applying=true; try { if(!await c.change(request)) return false; selection=null;await reload();$<HTMLFieldSetElement>('#text-controls').disabled=true;return true; } finally { applying=false; } };
  const commitDraft=()=>apply(false,true);
  const applyAndClose=async(mode?:'view'|'edit')=>{
    if(!await commitDraft())return;
    if(mode)c.navigate(mode);
    d.close();
  };
  $('#text-view-mode').onclick=()=>void applyAndClose('view');
  $('#text-organize-mode').onclick=()=>void applyAndClose('edit');
  const cancel=(event:Event)=>{
    event.preventDefault();
    if(!composing)void applyAndClose();
  };
  d.addEventListener('cancel',cancel);
  $('#text-apply-close').onclick=()=>void applyAndClose();
  $('#text-discard-input').onclick=()=>{if(!applying&&!composing)d.close();};
  const closeClick=async(e:MouseEvent)=>{if(!(e.target as Element).closest('[data-action=close-dialog]'))return;e.preventDefault();e.stopImmediatePropagation();await applyAndClose();};
  d.addEventListener('click',closeClick,true);
  $<HTMLFormElement>('#text-editor-form').onsubmit=e => { e.preventDefault(); void apply(); }; $('#text-delete').onclick=() => void apply(true);
  $('#text-content').addEventListener('compositionstart',() => { composing=true; }); $('#text-content').addEventListener('compositionend',() => { composing=false; });
  const keyboard=async (e: KeyboardEvent) => {
    if(e.isComposing || composing || e.keyCode===229){
      if(e.key==='Escape')e.stopPropagation();
      return;
    }
    if(e.ctrlKey&&e.key.toLowerCase()==='s') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if(await commitDraft()) {saving=true;d.close();}
    }
  };
  d.addEventListener('keydown',keyboard);
  d.addEventListener('close',()=>{
    live=false;
    d.removeEventListener('keydown',keyboard);
    d.removeEventListener('click',closeClick,true);
    d.removeEventListener('cancel',cancel);
    delete d.dataset.pageId;
    c.onClose(saving);
  },{once:true});
  await reload();
  return {commit:commitDraft};
}

import {createModeStrip,updateModeStrip} from './mode-strip';
import { f } from './feature-text';
import { getLocale } from './i18n/index';
import { mountInlineText } from './inline-text';
import { orientSurface, pageDimensions, pagePoint } from './document';
import { rotationButtons } from './toolbar-icons';
import type {SelectedText} from './reader-selection';
export type TextStyle={ font_family: string; font_size: number; bold: boolean; italic: boolean; underline: boolean; color: string; alignment: string ;};
export type TextBox={ id: string; text: string; x: number; y: number; width: number; height: number; style: TextStyle ;};
type Locator={ object_index: number; fingerprint: string; box_id: string|null ;};
type Region={ locator: Locator; text: string; x: number; y: number; width: number; height: number; style: TextStyle; supported: boolean; reason: string|null; text_box: TextBox|null ;};
export type TextEdits={ boxes: TextBox[]; replacements: { locator: Locator; replacement: TextBox ;}[] ;};
type Font={ id: string; family: string; bold: boolean; italic: boolean ;};
type Context={ print:(draft?:object,currentOnly?:boolean)=>Promise<boolean>; page: { id: string; width: number; height: number; rotation: number ;}; call: <T=any>(request: object) => Promise<T>; change: (request: object) => Promise<boolean>; dialog: (title: string,body: string,wide?: boolean) => HTMLDialogElement; notice: (message: string,error?: boolean) => void; documentName:string; pageNumber:number; pageCount:number; canOrganize:boolean; canRotate:boolean; navigate:(mode:'view'|'edit')=>void; onClose:(save:boolean)=>void; target?:SelectedText; };
type SelectionItem={kind:'new'|'native'|'pending';box:TextBox;locator?:Locator};
const escape=(s: unknown) => String(s??'').replace(/[&<>"']/g,c => ({ '&': '&amp;','<': '&lt;','>': '&gt;','"': '&quot;',"'": '&#39;' }[c]!));
export async function openTextEditor(c: Context) {
  const [fonts]=await Promise.all([c.call<Font[]>({ op: 'available_fonts' })]);
  const page=c.page; let selection:SelectionItem|null=null;
  const readerTargets=new Map<string,SelectionItem|null>();
  const d=c.dialog(c.documentName,`<div class="text-mode-toolbar"><span class="text-page-number">${f('page')} ${c.pageNumber} / ${c.pageCount}</span>${rotationButtons(false,!c.canRotate)}</div><div id="text-font-repair" hidden></div><div class="text-editor-layout"><div class="text-page-scroll"><div class="text-page-frame"><div class="text-page rotation-surface"><img id="text-page-image" alt="PDF"><div id="text-regions"></div><div class="inline-frame" hidden><svg aria-hidden="true" preserveAspectRatio="none"></svg><textarea id="text-content" aria-label="${f('inlineText')}" spellcheck="false"></textarea><span class="inline-resize" aria-hidden="true"></span></div></div></div></div><form id="text-editor-form"><p id="text-tool-help">${f('selectText')}</p><p id="text-layout-note" role="status"></p><fieldset id="text-controls" disabled><label>${f('font')}<select id="text-font">${[...new Map(fonts.map(font => [font.id,font])).values()].map(font => `<option value="${escape(font.id)}">${escape(font.family)}</option>`).join('')}</select></label><label>${f('size')}<input id="text-size" type="number" min="6" max="144" step="0.5"></label><div class="text-style-checks">${(['bold','italic','underline'] as const).map(k => `<label><input type="checkbox" id="text-${k}">${f(k)}</label>`).join('')}</div><p id="text-font-note" class="hint"></p><div class="text-geometry">${(['x','y','width','height'] as const).map(k => `<label>${f(k)} (pt)<input id="text-${k}" type="number" step="0.1" min="${k==='width'||k==='height'? 10:0}" max="3000"></label>`).join('')}</div><label>${f('color')}<input id="text-color" type="color"></label><label>${f('align')}<select id="text-align">${(['left','center','right'] as const).map(k => `<option value="${k}">${f(k)}</option>`).join('')}</select></label><div class="dialog-actions"><button type="button" id="text-delete">${f('remove')}</button><button type="submit" class="primary">${f('apply')}</button></div></fieldset></form></div><div class="dialog-actions text-draft-actions"><button type="button" id="text-discard-input">${f('discardInput')}</button><button type="button" id="text-apply-close" class="primary">${f('applyClose')}</button></div>`,true);
  const $=<T extends HTMLElement=HTMLElement>(selector: string) => d.querySelector<T>(selector)!;
  d.classList.add('text-workspace');
  const modes=createModeStrip('editor');
  updateModeStrip(modes,'text',true,c.canOrganize);
  $('.text-mode-toolbar').prepend(modes);
  const printButton=document.createElement('button');
  printButton.type='button';
  printButton.textContent=f('print');
  const currentPrintButton=document.createElement('button');
  currentPrintButton.type='button';
  currentPrintButton.textContent=f('printCurrent');
  $('.text-mode-toolbar').append(printButton,currentPrintButton);
  d.dataset.pageId=page.id;
  const image=$<HTMLImageElement>('#text-page-image'); const surface=$('.text-page'); const overlays=$('#text-regions');
  let data: { regions: Region[]; edits: TextEdits; unresolvedFonts:string[] ;}; let live=true; let applying=false; let saving=false; let composing=false; let selectionBaseline="";const nativeIds=new Map<string,string>();const nativeId=(r:Region)=>{const key=JSON.stringify(r.locator);if(!nativeIds.has(key))nativeIds.set(key,crypto.randomUUID());return nativeIds.get(key)!;};
  const read=() => { if(!selection) return null; const b=structuredClone(selection.box); b.text=$<HTMLTextAreaElement>('#text-content').value; for(const k of ['x','y','width','height'] as const) b[k]=Number($<HTMLInputElement>('#text-'+k).value); b.style={ font_family: $<HTMLSelectElement>('#text-font').value,font_size: Number($<HTMLInputElement>('#text-size').value),bold: $<HTMLInputElement>('#text-bold').checked,italic: $<HTMLInputElement>('#text-italic').checked,underline: $<HTMLInputElement>('#text-underline').checked,color: $<HTMLInputElement>('#text-color').value,alignment: $<HTMLSelectElement>('#text-align').value }; return b; };
  const input=$<HTMLTextAreaElement>('#text-content'), frame=$('.inline-frame');
  let rotation=page.rotation;
  function updateOrientation() {
    const dimensions=pageDimensions(page.width,page.height,rotation);
    $('.text-page-frame').style.aspectRatio=dimensions.width+'/'+dimensions.height;
    orientSurface(surface,rotation);
  }
  updateOrientation();
  const inline=mountInlineText(surface,page,()=>rotation,read,
    box=>c.call({op:'layout_text_draft',pageId:page.id,box}),
    box=>{for(const k of ['x','y','width','height'] as const)$<HTMLInputElement>('#text-'+k).value=box[k].toFixed(1);});
  d.querySelectorAll<HTMLButtonElement>('[data-rotate]').forEach(button=>button.onclick=async()=>{
    if(!c.canRotate || applying || composing)return;
    applying=true;
    try {
      const delta=Number(button.dataset.rotate);
      if(await c.change({op:'rotate',ids:[page.id],delta}) && live){
        rotation=(rotation+delta+360)%360;
        updateOrientation();
        inline.update();
        if(selection)frame.scrollIntoView({block:'nearest',inline:'nearest'});
      }
    }finally{applying=false;}
  });
  let backgroundGeneration=0, fullImage='', sourceOnly=false;
  async function showBackground(item:NonNullable<typeof selection>){
    const generation=++backgroundGeneration;
    frame.classList.remove('background-pending','background-failed');
    if(item.kind==='new' || (sourceOnly && item.kind==='pending')){image.src=fullImage;return;}
    frame.classList.add('background-pending');
    const target=item.kind==='pending'?{boxId:item.box.id}:{locator:item.locator,replacement:item.box};
    try {
      const url=await c.call<string>({op:'render_text_edit_background',pageId:page.id,target,width:1400,originalText:sourceOnly});
      const prepared=new Image();
      prepared.src=url;
      await prepared.decode();
      if(!live || generation!==backgroundGeneration)return;
      image.src=url;
      frame.classList.remove('background-pending');
    } catch(error) {
      if(!live || generation!==backgroundGeneration)return;
      image.src=fullImage;
      frame.classList.remove('background-pending');
      frame.classList.add('background-failed');
      c.notice(String(error),true);
    }
  }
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
  const selectNow=(item: NonNullable<typeof selection>) => { selection=item; $<HTMLFieldSetElement>('#text-controls').disabled=false; const b=item.box; $<HTMLTextAreaElement>('#text-content').value=b.text; for(const k of ['x','y','width','height'] as const) $<HTMLInputElement>('#text-'+k).value=String(Math.round(b[k]*10)/10); $<HTMLSelectElement>('#text-font').value=b.style.font_family; if(!$<HTMLSelectElement>('#text-font').value) { const option=new Option(b.style.font_family+' ('+f('fontUnavailable')+')',b.style.font_family);$<HTMLSelectElement>('#text-font').add(option);$<HTMLSelectElement>('#text-font').value=b.style.font_family; } $<HTMLInputElement>('#text-size').value=String(b.style.font_size); for(const k of ['bold','italic','underline'] as const) $<HTMLInputElement>('#text-'+k).checked=b.style[k]; $<HTMLInputElement>('#text-color').value=b.style.color; $<HTMLSelectElement>('#text-align').value=b.style.alignment; styles(); selectionBaseline=JSON.stringify(read()); inline.update(); draw(); void showBackground(item); };
  const focusText=()=>input.focus({preventScroll:true});
  async function select(item:NonNullable<typeof selection>,event:MouseEvent){
    if(applying||composing)return;
    if(selection?.box.id!==item.box.id){
      if(!await commitDraft())return;
      selectNow(item);
    }
    focusText();
    if(event.detail>0)inline.placeCaret(event.clientX,event.clientY);
  }
  function put(box:TextBox,key:string,onSelect:(event:MouseEvent)=>void,supported=true,reason?:string|null){
    const button=document.createElement('button');
    button.type='button';
    button.className='text-region'+(selection?.box.id===key?' selected':'');
    Object.assign(button.style,{left:box.x/page.width*100+'%',top:box.y/page.height*100+'%',
      width:box.width/page.width*100+'%',height:box.height/page.height*100+'%'});
    button.ariaLabel=box.text;
    button.title=reason??box.text;
    button.disabled=!supported;
    button.onclick=e=>{e.stopPropagation();onSelect(e);};
    overlays.append(button);
  }
  function draw() {
    overlays.replaceChildren();
    readerTargets.clear();
    let nativeIndex=0;
    function register(key:string,item:SelectionItem){
      readerTargets.set(key,readerTargets.has(key)?null:item);
    }
    for(const region of data.regions){
      const replacement=data.edits.replacements.find(edit=>JSON.stringify(edit.locator)===JSON.stringify(region.locator));
      const existing=replacement?.replacement??region.text_box;
      const box=existing??{
        id:nativeId(region),text:region.text,x:region.x,y:Math.max(0,region.y),
        width:Math.min(page.width-region.x,Math.max(30,region.width)),
        height:Math.min(page.height-region.y,Math.max(region.height,50)),style:region.style,
      };
      const key=existing?'b:'+box.id:'n:'+nativeIndex++;
      if(!box.text)continue;
      const item:SelectionItem={kind:'native',box,locator:region.locator};
      if(region.supported)register(key,item);
      // The editable replacement has room for new lines. Only the printed text
      // should intercept clicks until a replacement exists.
      const hitBox=existing ? box
        : {...box,width:Math.max(1,region.width),height:Math.max(1,region.height)};
      put(hitBox,box.id,e=>select(structuredClone(item),e),region.supported,region.reason);
    }
    for(const box of data.edits.boxes){
      const item:SelectionItem={kind:'pending',box};
      register('b:'+box.id,item);
      put(box,box.id,e=>select(structuredClone(item),e));
    }

  }
  async function reload() {
    const next=await c.call<typeof data>({op:'inspect_text',pageId:page.id});
    let png:string;
    sourceOnly=false;
    try {png=await c.call<string>({op:'thumbnail',id:page.id,width:1400});}
    catch(error){sourceOnly=true;c.notice(String(error),true);png=await c.call<string>({op:'thumbnail',id:page.id,width:1400,originalText:true});}
    if(!live)return;
    data=next;fullImage=png;image.src=png;draw();
    const repair=$('#text-font-repair');repair.hidden=!data.unresolvedFonts.length;
    if(data.unresolvedFonts.length){
      repair.innerHTML=`<p>${f('fontUnavailable')} ${data.unresolvedFonts.map(escape).join(', ')}</p><label>${f('font')} <select id="text-replacement-font">${[...new Map(fonts.filter(font=>!font.bold&&!font.italic).map(font=>[font.id,font])).values()].map(font=>`<option value="${escape(font.id)}">${escape(font.family)}</option>`).join('')}</select></label><button id="text-repair-fonts">${f('replaceFonts')}</button>`;
      $('#text-repair-fonts').onclick=async()=>{if(applying)return;applying=true;try{if(await c.change({op:'replace_unavailable_fonts',family:$<HTMLSelectElement>('#text-replacement-font').value})){clearSelection();await reload();}}finally{applying=false;}};
    }
    const hasText=data.regions.some(region=>region.supported && region.text) || data.edits.boxes.length>0;
    $('#text-tool-help').textContent=f(hasText?'selectText':'unsupported');
  }
  frame.addEventListener('pointerdown',event=>{
    if(event.target!==input || event.button!==0 || applying || composing || inline.coversText(event.clientX,event.clientY))return;
    const other=document.elementsFromPoint(event.clientX,event.clientY).find(el=>
      el instanceof HTMLButtonElement && overlays.contains(el) && el.matches('.text-region:not(.selected):enabled'));
    if(!other)return;
    event.preventDefault();
    event.stopImmediatePropagation();
    other.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1,clientX:event.clientX,clientY:event.clientY}));
  },true);
  surface.onclick=async event=>{
    if(!data || applying || composing || (event.target as Element).closest('.text-region,.inline-frame'))return;
    const point=pagePoint({x:event.clientX,y:event.clientY},surface.getBoundingClientRect(),page,rotation);
    if(!await commitDraft() || !live)return;
    const x=Math.max(0,Math.min(point.x,page.width-30));
    const y=Math.max(0,Math.min(point.y,page.height-40));
    const box:TextBox={
      id:crypto.randomUUID(),text:'',x,y,
      width:Math.min(240,page.width-x),height:Math.min(100,page.height-y),
      style:{font_family:getLocale()==='ja'?'noto-sans-jp':'Helvetica',font_size:16,
        bold:false,italic:false,underline:false,color:'#202020',alignment:'left'},
    };
    selectNow({kind:'new',box});
    focusText();
  };
  $<HTMLSelectElement>('#text-font').onchange=styles; for(const k of ['bold','italic']) $<HTMLInputElement>('#text-'+k).onchange=styles;
  $('#text-editor-form').addEventListener('input',inline.update);
  $('#text-editor-form').addEventListener('change',inline.update);
  function clearSelection(){
    selection=null;
    backgroundGeneration++;
    inline.update();
    if(fullImage)image.src=fullImage;
    $<HTMLFieldSetElement>('#text-controls').disabled=true;
  }
  const applySelection=async(remove:boolean,onlyChanged:boolean)=>{
    if(applying||composing)return false;
    if(!selection)return true;
    const box=read()!;
    if(selection.kind==='new' && (remove||!box.text)){
      clearSelection();
      draw();
      return true;
    }
    if(onlyChanged&&JSON.stringify(box)===selectionBaseline)return true;
    if(remove)box.text='';
    let request:object;
    if(selection.kind==='native')request={op:'apply_text_edit',pageId:page.id,edit:{locator:selection.locator,replacement:box}};
    else if(remove)request={op:'delete_text_box',pageId:page.id,boxId:box.id};
    else request={op:'upsert_text_box',pageId:page.id,box};
    applying=true;
    input.readOnly=true;
    const controls=$<HTMLFieldSetElement>('#text-controls');
    controls.disabled=true;
    try {
      if(!await c.change(request))return false;
      clearSelection();
      await reload();
      return true;
    }finally{
      input.readOnly=false;
      controls.disabled=!selection;
      applying=false;
    }
  };
  async function printDraft(currentOnly=false){
    if(composing || applying || saving){focusText();return;}
    const box=read();
    let draft:object|undefined;
    if(selection && box && JSON.stringify(box)!==selectionBaseline && !(selection.kind==='new' && !box.text)){
      if(!$<HTMLFormElement>('#text-editor-form').reportValidity()){return;}
      draft=selection.kind==='native'
        ?{op:'apply_text_edit',pageId:page.id,edit:{locator:selection.locator,replacement:box}}
        :{op:'upsert_text_box',pageId:page.id,box};
    }
    if(!await c.print(draft,currentOnly))focusText();
  }
  currentPrintButton.onclick=()=>void printDraft(true);
  printButton.onclick=()=>void printDraft();
  let pendingApply:Promise<boolean>|undefined;
  function apply(remove=false,onlyChanged=false){
    // Closing or switching modes while Apply is refreshing the preview should
    // finish the same edit before leaving the editor.
    if(!pendingApply)pendingApply=applySelection(remove,onlyChanged).finally(()=>{pendingApply=undefined;});
    return pendingApply;
  }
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
    if(e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase()==='p'){
      e.preventDefault();e.stopPropagation();
      if(e.isComposing || e.keyCode===229){focusText();return;}
      await printDraft();
      return;
    }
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
    inline.dispose();
    d.removeEventListener('keydown',keyboard);
    d.removeEventListener('click',closeClick,true);
    d.removeEventListener('cancel',cancel);
    delete d.dataset.pageId;
    c.onClose(saving);
  },{once:true});
  await reload();
  if(live && c.target){
    const target=c.target;
    const item=readerTargets.get(target.source);
    const value=item?.box.text.replace(/\r\n?/g,'\n')??'';
    // Reader line breaks can be generated during layout. Map the object's
    // UTF-16 offsets back to the textarea, retaining its explicit newlines.
    const offsets:number[]=[];
    for(let i=0;i<value.length;i++)if(value[i]!=='\n')offsets.push(i);
    if(item && value.replace(/\n/g,'')===target.objectText && target.start<target.end &&
        target.start>=0 && target.end<=offsets.length){
      selectNow(structuredClone(item));
      frame.scrollIntoView({block:'nearest',inline:'nearest'});
      focusText();
      input.setSelectionRange(offsets[target.start],offsets[target.end-1]+1);
    }else{
      c.notice(f('selectionUnavailable'),true);
      d.close();
    }
  }
  return {commit:commitDraft};
}

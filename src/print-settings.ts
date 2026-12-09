import {getLocale} from './i18n/index';

export type PrintSetup = {
  token:string; printers:string[]; defaultPrinter:string|null;
  document:string; pageCount:number; currentPage:number|null;
};
type DriverOptions = {orientation:number|null; copies:number|null};
type Choice = {printer:string; scope:string; ranges:string; options:DriverOptions};
type Call = <T>(request:object)=>Promise<T>;

const ja = {title:'印刷',printer:'プリンター',choose:'プリンターを選択',none:'使用できるプリンターがありません。',
  add:'プリンターの追加…',preferences:'プリンターの詳細設定…',orientation:'印刷の向き',portrait:'縦',landscape:'横',copies:'部数',pages:'ページ',
  all:'すべてのページ',current:'現在のページ',range:'ページを指定',numbers:'ページ範囲',invalid:'ページ範囲を 1, 3-5 の形式で入力してください。',
  cancel:'キャンセル',print:'印刷'};
const en:Record<keyof typeof ja,string> = {title:'Print',printer:'Printer',choose:'Select a printer',none:'No printers are available.',
  add:'Add a printer…',preferences:'Printer preferences…',orientation:'Orientation',portrait:'Portrait',landscape:'Landscape',copies:'Copies',pages:'Pages',
  all:'All pages',current:'Current page',range:'Page range',numbers:'Pages to print',invalid:'Enter a valid page range, such as 1, 3-5.',
  cancel:'Cancel',print:'Print'};

export function choosePrintSettings(setup:PrintSetup,currentOnly:boolean,call:Call):Promise<Choice|null> {
  const l=getLocale()==='ja'?ja:en;
  const dialog=document.createElement('dialog');
  dialog.id='print-settings';
  dialog.setAttribute('aria-labelledby','print-title');
  dialog.innerHTML=`<form><div class="dialog-title"><h2 id="print-title">${l.title}</h2><span class="print-document"></span></div>
    <label>${l.printer}<select id="print-printer" required autofocus></select></label>
    <div class="print-printer-tools"><button id="print-preferences" type="button" disabled>${l.preferences}</button><button id="print-add" type="button">${l.add}</button></div>
    <div class="print-driver-fields">
      <label hidden>${l.orientation}<select id="print-orientation"><option value="1">${l.portrait}</option><option value="2">${l.landscape}</option></select></label>
      <label hidden>${l.copies}<input id="print-copies" type="number" min="1" max="9999" step="1"></label>
    </div>
    <label>${l.pages}<select id="print-scope"><option value="all">${l.all} (1–${setup.pageCount})</option>
      <option value="current" ${setup.currentPage===null?'disabled':''}>${l.current}${setup.currentPage===null?'':' ('+setup.currentPage+')'}</option>
      <option value="range">${l.range}</option></select></label>
    <label hidden>${l.numbers}<input id="print-ranges" placeholder="1, 3-5" autocomplete="off"></label>
    <p class="print-error" role="status"></p><div class="dialog-actions"><button type="button" id="print-cancel">${l.cancel}</button>
      <button type="submit" id="print-submit" class="primary" disabled>${l.print}</button></div></form>`;
  const find=<T extends HTMLElement>(selector:string)=>dialog.querySelector<T>(selector)!;
  const printer=find<HTMLSelectElement>('#print-printer'), scope=find<HTMLSelectElement>('#print-scope');
  const orientation=find<HTMLSelectElement>('#print-orientation'), copies=find<HTMLInputElement>('#print-copies');
  const ranges=find<HTMLInputElement>('#print-ranges'), submit=find<HTMLButtonElement>('#print-submit');
  const preferences=find<HTMLButtonElement>('#print-preferences'), error=find('.print-error');
  find('.print-document').textContent=setup.document;
  function setPrinters(names:string[],preferred:string|null){
    printer.replaceChildren(new Option(l.choose,''));
    for(const name of names)printer.add(new Option(name,name));
    printer.value=preferred??'';
    if(printer.selectedIndex<0)printer.selectedIndex=0;
  }
  setPrinters(setup.printers,setup.defaultPrinter);
  scope.value=currentOnly && setup.currentPage!==null?'current':'all';
  const field=(element:HTMLInputElement|HTMLSelectElement,show:boolean)=>{
    element.closest('label')!.hidden=!show;
    element.disabled=!show;
  };
  const setScope=()=>{
    const custom=scope.value==='range';
    field(ranges,custom);ranges.required=custom;ranges.setCustomValidity('');
  };
  scope.onchange=()=>{setScope();if(scope.value==='range')ranges.focus();};
  ranges.oninput=()=>ranges.setCustomValidity('');
  setScope();
  const options=():DriverOptions=>({orientation:orientation.disabled?null:Number(orientation.value),
    copies:copies.disabled?null:copies.valueAsNumber});
  let generation=0;
  async function loadDriver(prompt=false) {
    const request=++generation;
    const name=printer.value;
    const input=prompt?options():{};
    const wasReady=!submit.disabled;
    error.textContent=printer.options.length>1?'':l.none;
    submit.disabled=true;preferences.disabled=true;
    if(!prompt){field(orientation,false);field(copies,false);}
    if(!name)return;
    try {
      const result=await call<DriverOptions|null>({op:prompt?'printer_preferences':'printer_options',token:setup.token,printer:name,options:input});
      if(request!==generation || !dialog.open)return;
      if(result){
        field(orientation,result.orientation!==null);
        orientation.value=String(result.orientation);
        field(copies,result.copies!==null);
        copies.value=String(result.copies??1);
      }
      submit.disabled=false;
    }catch(e){if(dialog.open && request===generation){error.textContent=String(e);submit.disabled=!(prompt && wasReady);}}
    finally{if(dialog.open && request===generation)preferences.disabled=false;}
  }
  let refreshOnFocus=false;
  const refresh=async()=>{
    if(!refreshOnFocus || !dialog.open)return;
    refreshOnFocus=false;
    try{
      const list=await call<Pick<PrintSetup,'printers'|'defaultPrinter'>>({op:'refresh_printers',token:setup.token});
      if(!dialog.open)return;
      const selected=printer.value;
      setPrinters(list.printers,list.printers.includes(selected)?selected:list.defaultPrinter);
      if(printer.value!==selected || !selected)await loadDriver();
    }catch(e){if(dialog.open)error.textContent=String(e);}
  };
  find('#print-add').onclick=async()=>{
    refreshOnFocus=true;
    try{await call({op:'open_printer_settings',token:setup.token});}
    catch(e){refreshOnFocus=false;error.textContent=String(e);}
  };
  window.addEventListener('focus',refresh);
  printer.onchange=()=>void loadDriver();
  preferences.onclick=()=>{if(copies.reportValidity())void loadDriver(true);};
  let choice:Choice|null=null;
  find<HTMLFormElement>('form').onsubmit=e=>{
    e.preventDefault();
    if(submit.disabled)return;
    const value=ranges.value.normalize('NFKC').replaceAll('、',',').replace(/[–−]/g,'-').trim();
    if(scope.value==='range' && !value.split(',').every(part=>{
      const m=/^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(part);
      return m && Number(m[1])>=1 && Number(m[1])<=Number(m[2]??m[1]) && Number(m[2]??m[1])<=setup.pageCount;
    })){
      ranges.setCustomValidity(l.invalid);ranges.reportValidity();return;
    }
    choice={printer:printer.value,scope:scope.value,ranges:value,options:options()};
    dialog.close();
  };
  find('#print-cancel').onclick=()=>dialog.close();
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='p')e.preventDefault();
  };
  return new Promise(resolve=>{
    dialog.onclose=()=>{generation++;window.removeEventListener('focus',refresh);dialog.remove();resolve(choice);};
    document.querySelector('.app-shell')!.append(dialog);
    dialog.showModal();
    void loadDriver();
  });
}

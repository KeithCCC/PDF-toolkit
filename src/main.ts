import {createModeStrip,updateModeStrip,dismissModeGuide} from './mode-strip';
import {toolbarIcon} from './toolbar-icons';
import {f} from './feature-text';
import {closeContextMenu,contextKey,openContextMenu} from './context-menu';
import {choosePrintSettings,type PrintSetup} from './print-settings';
import {r} from './reader-labels';
import {readingHistory,recentLabel,renderRecent,type RecentList,type BookMark} from './recent';
import {retryBusy} from './ipc';
import {resolveFileChanges,resolveAllFileChanges,type FileResolution} from './file-workflow';
import {mountViewer,type ReaderSearchState} from './viewer';
import type {SelectedText} from './reader-selection';
import {openTextEditor,type TextEdits} from './text-editor';
import {rotateFraction,type DocumentState,type ViewerPosition} from './document';
import { t } from "./i18n/index.ts";
import { getLocale } from './i18n/index.ts';
import { clearRecovery } from './recovery';
import { initializeSettings, applyPreferences, preferences, settingsInfo, settingsMarkup, s, type Preferences, type SettingsInfo } from './settings';
import "./style.css";
import { startMergeInbox } from './merge';
import { decorationFields, readDecorationFields, defaultDecorations } from "./decorations";
import { outputFields, bindOutputFields, readOutputFields, outputSummary, type PdfSettings, type ExportResult } from "./output";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {open as nativeOpen,save as nativeSave,confirm as nativeConfirm,type OpenDialogOptions,type OpenDialogReturn} from "@tauri-apps/plugin-dialog";
type Comment = {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  font_size: number;
  color: string;
  background: string;
};
type Page = {
  id: string;
  source: string;
  index: number;
  width: number;
  height: number;
  rotation: number;
  comments: Comment[];
  text_edits?: TextEdits;
};
type Group = { id: string; name: string; pages: Page[]; pdf_settings: PdfSettings };
type FileTab={id:string;name:string;dirty:boolean;mode:'view'|'edit';path:string|null};
type Snapshot = {
  activeTab:string;tabs:FileTab[];workspaceDirty:boolean;
  recent?:BookMark|null;historyError?:string;
  project: { groups: Group[] };
  names: Record<string, string>;
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
  recoveryError?: string;
  document:DocumentState;dirtyGroups:string[];projectDirty:boolean;protected:boolean;signed:boolean;
};
const emptyDocument:DocumentState={mode:'view',active_group:'',capabilities:{view:true,copy_text:true,assemble:true,annotate:true,modify_text:true},outputs:{},project_path:null};
let reader: ReturnType<typeof mountViewer> | null = null;
let readerNavigation=localStorage.getItem('koharu-reader-navigation')==='true';
let focusReading=false;let noticeTimer=0;
const readerSessions = new Map<string, {position: ViewerPosition; search: ReaderSearchState}>();
const readerKey = (group = activeGroup) => JSON.stringify([state.activeTab, group]);
let drainingOpens=false;
let nativeDialogDepth=0,documentWorkflowDepth=0;
const droppedFiles:string[]=[];
async function nativeDialog<T>(fn:()=>Promise<T>):Promise<T>{nativeDialogDepth++;try{return await fn();}finally{nativeDialogDepth--;queueMicrotask(()=>void drainActivations());}}
function open<T extends OpenDialogOptions>(options?:T):Promise<OpenDialogReturn<T>>{return nativeDialog(()=>nativeOpen(options));}
const save:typeof nativeSave=(...args)=>nativeDialog(()=>nativeSave(...args));
const confirm:typeof nativeConfirm=(...args)=>nativeDialog(()=>nativeConfirm(...args));
async function documentWorkflow<T>(fn:()=>Promise<T>):Promise<T>{documentWorkflowDepth++;try{return await fn();}finally{documentWorkflowDepth--;queueMicrotask(()=>void drainActivations());}}

let textPage: Page | null = null;
let pendingTextCommit:(()=>Promise<boolean>)|null=null;
let state: Snapshot = {
  activeTab:"",tabs:[],workspaceDirty:false,
  project: { groups: [] },
  names: {},
  canUndo: false,
  canRedo: false,
  dirty: false,document:emptyDocument,dirtyGroups:[],projectDirty:false,protected:false,signed:false,
};
let selected = new Set<string>(),
  anchor = "",
  activeGroup = "",
  size = 160,
  version = 0,
  busy = false;
let office = { word: false, excel: false };
const cache = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();
const call = <T = any>(request: object): Promise<T> => {
  const work = queue.then(() => retryBusy(()=>invoke<T>("dispatch", { request: {...request, locale:getLocale()} }))).catch((error:unknown)=>{
    if(error && typeof error==='object' && 'message' in error)throw new Error(String(error.message));
    throw error;
  });
  if (!('op' in request && request.op==='print_document')) queue = work.catch(() => {});
  return work;
};
const historyStore=readingHistory(call,error=>toast(String(error),true));
const flushReading=()=>{reader?.rememberPosition();return historyStore.flush();};
const esc = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const $ = <T extends Element = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const allPages = () => state.project.groups.flatMap((g) => g.pages);
const pageById = (id: string) => allPages().find((p) => p.id === id)!;
const icon = (name: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${({ file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h6"/>', plus: '<path d="M12 5v14M5 12h14"/>', save: '<path d="M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-8h8v8"/>', undo: '<path d="M8 5 3 10l5 5M3 10h11a6 6 0 0 1 6 6"/>', redo: '<path d="m16 5 5 5-5 5M21 10H10a6 6 0 0 0-6 6"/>', left: '<path d="m7 3-4 4 4 4M3 7h10a8 8 0 1 1-7 12"/>', right: '<path d="m17 3 4 4-4 4M21 7H11a8 8 0 1 0 7 12"/>', trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>', export: '<path d="M12 16V3m-4 4 4-4 4 4M5 13v8h14v-8"/>', copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>', split: '<path d="M12 3v6M12 9l-7 7m7-7 7 7M5 12v4h4m6 0h4v-4"/>', comment: '<path d="M3 4h18v13H8l-5 4zM7 8h10M7 12h7"/>' } as Record<string, string>)[name] ?? ""}</svg>`;
function btn(action: string, label: string, ico?: string, disabled = false) {
  return `<button data-action="${action}" ${disabled ? "disabled" : ""}>${ico ? icon(ico) : ""}<span>${label}</span></button>`;
}
function toast(message: string, error = false) {
  clearTimeout(noticeTimer);
  const notice=$<HTMLElement>('#notice');
  const dismiss=document.createElement('button');dismiss.type='button';dismiss.textContent='×';dismiss.ariaLabel=r('dismiss');dismiss.onclick=()=>{notice.dataset.visible='false';};
  notice.replaceChildren(document.createTextNode(message),dismiss);notice.dataset.visible='true';notice.setAttribute('role',error?'alert':'status');
  if(!error)noticeTimer=window.setTimeout(()=>{notice.dataset.visible='false';},5000);
  $("#notice").classList.toggle("error", error);
  const d = $<HTMLDialogElement>("#dialog");
  if (d?.open && error) {
    let n = d.querySelector<HTMLElement>(".dialog-error");
    if (!n) {
      n = document.createElement("p");
      n.className = "dialog-error";
      n.setAttribute("role", "alert");
      const modeBar=d.querySelector('.text-mode-toolbar');
      if(modeBar)modeBar.after(n);else d.prepend(n);
    }
    n.textContent = message;
  }
}
function shell() {
  document.querySelector("#app")!.innerHTML =
    t("ui000", { p0: localStorage.getItem("theme") ?? "light", p1: btn("open-project", t("ui001")), p2: btn("save-project", t("ui002"), "save"), p3: btn("help", t("ui003")), p4: btn("import", t("ui004"), "plus"), p5: btn("office", t("ui005"), "file"), p6: btn("merge-inbox", t("ui006"), "file", true), p7: btn("export", t("ui007"), "export"), p8: btn("cancel", t("ui008")) });
  document.querySelector('.primary-toolbar')!.insertAdjacentHTML('afterbegin',`${btn('open-pdf',f('open'),'file')}${btn('save-pdf',f('save'),'save')}${btn('save-pdf-as',f('saveAs'))}${btn('print-pdf',f('print'))}${btn('print-current',f('printCurrent'))}<div class="separator"></div>${btn('open-pending',f('pending'))}`);
  document.querySelector('.menus')!.insertAdjacentHTML('beforeend',btn('settings',s('settings')));
  compactToolbar();
  document.querySelector('header')!.insertAdjacentHTML('afterbegin',`<nav id="document-tabs" class="file-tabs" role="tablist" aria-label="${r('files')}"></nav>`);
  $('#document-tabs').addEventListener('keydown',event=>{const e=event as KeyboardEvent;if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const index=state.tabs.findIndex(t=>t.id===state.activeTab);const next=e.key==='Home'?0:e.key==='End'?state.tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+state.tabs.length)%state.tabs.length;e.preventDefault();const id=state.tabs[next]?.id;if(id)void selectFileTab(id,true);});
  $("#theme").addEventListener("change", async (e) => {
    let t = (e.target as HTMLSelectElement).value;
    const next = {...preferences,theme:t as Preferences['theme']};
    try { if(isTauri())await call({op:'save_settings',settings:next}); applyPreferences(next); }
    catch(error) { (e.target as HTMLSelectElement).value=preferences.theme;toast(String(error),true);return; }
    $(".app-shell").setAttribute("data-theme", t);
    localStorage.setItem("theme", t);
  });
  $<HTMLSelectElement>("#theme").value =
    localStorage.getItem("theme") ?? "light";
  $("#size").addEventListener("input", (e) => {
    size = Number((e.target as HTMLInputElement).value);
    render();
  });
  document.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLElement>("[data-action]");
    if(b?.closest('#app-menu'))$<HTMLDetailsElement>('#app-menu').open=false;
    if (b && !b.hasAttribute("disabled"))
      void action(b.dataset.action!, b).catch((err) =>
        toast(String(err), true),
      );
  });
  document.addEventListener('keydown',dismissModeGuide,true);
  document.addEventListener('pointerdown',event=>{const menu=$<HTMLDetailsElement>('#app-menu');if(menu.open&&!menu.contains(event.target as Node))menu.open=false;});
  document.addEventListener("keydown", (e) => {
    const dialogOpen = $<HTMLDialogElement>('#dialog').open;
    if(e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase()==='p'){
      e.preventDefault();
      if(!dialogOpen && !textPage && !e.isComposing && !busy)void printActiveDocument();
      return;
    }
    if(textPage && !dialogOpen)return;
    if (reader && !dialogOpen && !e.isComposing) {
      if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        reader.showSearch();
        return;
      }
      if (!e.ctrlKey && !e.altKey && e.key === 'F3') {
        e.preventDefault();
        reader.findMatch(e.shiftKey ? -1 : 1);
        return;
      }
      if (e.key === 'Escape' && reader.closeSearch()) {
        e.preventDefault();
        return;
      }
    }
    if(!documentWorkflowDepth&&!nativeDialogDepth&&!$<HTMLDialogElement>('#dialog').open&&e.ctrlKey&&e.key==='Tab'&&state.tabs.length>1){e.preventDefault();const index=state.tabs.findIndex(t=>t.id===state.activeTab);void selectFileTab(state.tabs[(index+(e.shiftKey?-1:1)+state.tabs.length)%state.tabs.length].id,true);return;}
    if(!documentWorkflowDepth&&!nativeDialogDepth&&!$<HTMLDialogElement>('#dialog').open&&e.ctrlKey&&e.key.toLowerCase()==='w'&&state.tabs.length){e.preventDefault();void closeFileTab(state.activeTab);return;}
    if(e.key==='Escape'&&!$<HTMLDialogElement>('#dialog').open){
      const menu=$<HTMLDetailsElement>('#app-menu');if(menu.open){menu.open=false;menu.querySelector<HTMLElement>('summary')!.focus();e.preventDefault();return;}
      if(focusReading){setFocusReading(false);e.preventDefault();return;}
    }
    if(e.ctrlKey && e.key.toLowerCase()==='s' && !$<HTMLDialogElement>('#dialog').open){e.preventDefault();void savePdf(e.shiftKey);return;}
    if(e.ctrlKey && e.key.toLowerCase()==='o' && !$<HTMLDialogElement>('#dialog').open){e.preventDefault();void choosePdf();return;}
    if(state.document.mode==='view' && e.ctrlKey && ['z','y'].includes(e.key.toLowerCase()) &&
      !(e.target as Element).closest('input,textarea,select,dialog') && !textPage){
      const redo=e.shiftKey || e.key.toLowerCase()==='y';
      if(redo?state.canRedo:state.canUndo){e.preventDefault();void changeReaderAnnotation({op:redo?'redo':'undo'});}
      return;
    }
    if(state.document.mode==='view'||textPage)return;
    if (
      (e.target as Element).matches("input,textarea,select") ||
      $<HTMLDialogElement>("#dialog").open
    )
      return;
    if (e.ctrlKey && e.key === "a") {
      e.preventDefault();
      selected = new Set(allPages().map((p) => p.id));
      selection();
    }
    if (e.ctrlKey && e.key === "z") {
      e.preventDefault();
      void change({ op: e.shiftKey ? "redo" : "undo" });
    }
    if (!e.isComposing && e.key === "Delete" && selected.size && state.document.capabilities.assemble) void change({ op: "delete", ids: [...selected] });
  });
}
function compactToolbar() {
  const toolbar=$('.primary-toolbar');
  const take=(name:string)=>document.querySelector<HTMLElement>(`[data-action="${name}"]`)!;
  const open=take('open-pdf'),save=take('save-pdf');
  const commands=['print-pdf','print-current','save-pdf-as','open-pending','open-project','save-project','import','office','merge-inbox','export','help','settings'].map(take);
  const theme=$<HTMLSelectElement>('#theme');
  toolbar.innerHTML=`
    <div class="reader-file-actions"></div><output id="pdf-save-status" role="status"></output>
    <span id="reader-file-name" class="reader-file-name"></span>
    <div class="reader-tools">
      <button type="button" id="toggle-reader-nav" data-action="reader-nav" aria-controls="reader-navigation" aria-label="${r('navigation')}" title="${r('navigation')}">${toolbarIcon('navigation')}<span>${r('navigation')}</span></button>
      <div id="reader-controls-host"></div>
      <div id="reader-pager-host"></div>
      <button type="button" id="focus-reading" data-action="focus-reading" title="${r('focus')}" aria-label="${r('focus')}">${toolbarIcon('focus')}<span>${r('focus')}</span></button>
      <details id="app-menu">
        <summary aria-label="${r('more')}" title="${r('more')}">${toolbarIcon('more')}</summary>
        <div class="app-menu-body">
          <label id="document-switch">${r('documents')}<select id="reader-document"></select></label>
          <div id="app-menu-reader"></div>
          <div id="app-menu-commands"></div>
          <label id="reader-theme-label">${r('theme')}</label>
        </div>
      </details>
    </div>`;
  toolbar.prepend(createModeStrip('toolbar'));
  const fileActions=$('.reader-file-actions'),saveStatus=$('#pdf-save-status');
  const pageList=$('#toggle-reader-nav'),pager=$('#reader-pager-host'),focus=$('#focus-reading');
  const controls=$('#reader-controls-host'),menu=$<HTMLDetailsElement>('#app-menu'),overflow=$('#app-menu-reader');
  fileActions.append(open,save);
  const narrow=window.matchMedia('(max-width: 899px)');
  function arrangeControls() {
    const focused=document.activeElement;
    if(narrow.matches)overflow.append(fileActions,pageList,pager,focus);
    else {
      saveStatus.before(fileActions);
      controls.before(pageList);
      controls.after(pager,focus);
    }
    if(focused instanceof HTMLElement && [fileActions,pageList,pager,focus].some(el=>el.contains(focused))) {
      if(narrow.matches&&!menu.open)menu.querySelector('summary')!.focus();
      else focused.focus({preventScroll:true});
    }
  }
  arrangeControls();
  narrow.addEventListener('change',arrangeControls);
  $('#app-menu-commands').append(...commands);
  $('#app-menu-commands').insertAdjacentHTML('afterbegin',btn('recent',recentLabel('title')));
  $('#app-menu-commands').insertAdjacentHTML('beforeend',btn('default-viewer',r('defaultViewer')));
  $('#reader-theme-label').append(theme);
  const exit=document.createElement('button');exit.id='exit-reading';exit.dataset.action='exit-reading';exit.textContent=r('exit');$('.app-shell').append(exit);
  $<HTMLSelectElement>('#reader-document').onchange=async event=>{const id=(event.target as HTMLSelectElement).value;state=await call<Snapshot>({op:'active_document',groupId:id});activeGroup=id;selected.clear();render();};
}
async function selectFileTab(id:string,focus=false) {
  if(busy||textPage||$<HTMLDialogElement>('#dialog').open)return false;
  await flushReading();
  try {state=await work(f('loading'),()=>call<Snapshot>({op:'switch_tab',tabId:id}));activeGroup=state.document.active_group;selected.clear();render();if(focus)document.querySelector<HTMLElement>(`.file-tab-select[data-id="${id}"]`)?.focus();return true;}catch(error){toast(String(error),true);return false;}
}
async function closeFileTab(id:string) {
  if(busy||documentWorkflowDepth||nativeDialogDepth||$<HTMLDialogElement>('#dialog').open)return;
  return documentWorkflow(async()=>{
    const tab=state.tabs.find(tab=>tab.id===id);if(!tab)return;
    const previous=state.activeTab;
    let decision:FileResolution='saved';
    if(tab.dirty){if(!await selectFileTab(id))return;decision=await resolveUnsaved(id);if(decision==='cancel'){if(previous!==id)await selectFileTab(previous);return;}}
    await flushReading();
    try {state=await work(f('loading'),()=>call<Snapshot>({op:'close_tab',tabId:id,discard:decision==='discard'}));activeGroup=state.document.active_group;selected.clear();render();
      historyStore.forgetTab(id);
      for(const key of readerSessions.keys()){
        if(JSON.parse(key)[0]===id)readerSessions.delete(key);
      }
    }catch(error){toast(String(error),true);}
  });
}
async function resolveAllFileTabs() {
 return documentWorkflow(async()=>{
  try {
    state=await call<Snapshot>({op:'state'});const previous=state.activeTab;
    const result=await resolveAllFileChanges(state.tabs.filter(tab=>tab.dirty).map(tab=>tab.id),async id=>{if(!await selectFileTab(id))return 'cancel';return resolveUnsaved(id);},async id=>{state=await call<Snapshot>({op:'close_tab',tabId:id,discard:true});activeGroup=state.document.active_group;render();});
    if(!result&&previous!==state.activeTab)await selectFileTab(previous);
    return result;
  }catch(error){toast(String(error),true);return false;}
 });
}
function renderFileTabs() {
  const strip=$('#document-tabs');strip.setAttribute('aria-label',r('files'));strip.hidden=!state.tabs.length;
  strip.innerHTML=state.tabs.map(tab=>`<div class="file-tab ${tab.id===state.activeTab?'active':''}" role="presentation"><button class="file-tab-select" role="tab" data-action="switch-file-tab" data-id="${tab.id}" aria-selected="${tab.id===state.activeTab}" tabindex="${tab.id===state.activeTab?0:-1}" title="${esc(tab.path??tab.name)}">${esc(tab.name)}${tab.dirty?'<span aria-label="'+f('unsaved')+'"> •</span>':''}</button><button class="file-tab-close" data-action="close-file-tab" data-id="${tab.id}" tabindex="${tab.id===state.activeTab?0:-1}" aria-label="${r('closeTab')}: ${esc(tab.name)}" title="${r('closeTab')}">×</button></div>`).join('');
  strip.querySelector<HTMLElement>('.file-tab.active')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function setFocusReading(enabled:boolean) {
  if(enabled&&(state.document.mode!=='view'||!allPages().length))return;
  const change=()=>{focusReading=enabled;$('.app-shell').setAttribute('data-focus',String(enabled));$<HTMLDetailsElement>('#app-menu').open=false;};
  if(reader)reader.refreshLayout(change);else change();
  const trigger=$('#focus-reading');
  const collapsedMenu=trigger.closest('details:not([open])');
  (enabled?$('#exit-reading'):collapsedMenu?.querySelector('summary')??trigger).focus();
}
function selection() {
  const group=state.project.groups.find(g=>g.id===activeGroup);
  $<HTMLButtonElement>('[data-action=print-current]').disabled=!group?.pages.length || (state.document.mode==='edit' && !group.pages.some(p=>p.id===anchor && selected.has(p.id)));
  $('#pdf-save-status').textContent=state.dirtyGroups.includes(activeGroup)?f('pdfUnsaved'):'';
  document.querySelectorAll<HTMLElement>(".page-card").forEach((el) => {
    const active=selected.has(el.dataset.id!);
    el.classList.toggle("selected", active);
    el.setAttribute("aria-selected", String(active));
    const trigger=el.nextElementSibling;
    if(trigger instanceof HTMLButtonElement && trigger.classList.contains('page-menu-trigger'))trigger.tabIndex=active?0:-1;
  });
  const targets=state.project.groups.flatMap(group=>{
    const pages=group.pages.flatMap((page,index)=>selected.has(page.id)?[index+1]:[]);
    return pages.length?[group.name+' '+pages.join(', ')]:[];
  }).join(' / ');
  $("#edit-toolbar").innerHTML =
    `${btn("insert-pages",f("insertPages"),"plus",!state.document.capabilities.assemble)}${btn("undo", t("ui009"), "undo", !state.canUndo)}${btn("redo", t("ui010"), "redo", !state.canRedo)}${btn("rotate-left",t("ui011"),"left",!selected.size || !state.document.capabilities.assemble)}${btn("rotate-right",t("ui012"),"right",!selected.size || !state.document.capabilities.assemble)}<output class="selection-summary" aria-live="polite" title="${esc(targets)}">${f('selectedPages')} (${selected.size})${targets ? ` · ${esc(targets)}` : ''}</output><div class="spacer"></div>${btn("range", t("ui016"))}`;
  $("#status").textContent =
    t("ui017", { p0: state.project.groups.length, p1: allPages().length, p2: selected.size, p3: state.dirty ? t("ui018") : "" });
}
async function runPageCommand(id:string,card:HTMLElement) {
  const tab=state.activeTab;
  await action(id,card);
  if(card.isConnected || tab!==state.activeTab || state.document.mode!=='edit' || textPage || $<HTMLDialogElement>('#dialog').open)return;
  const siblings=[...document.querySelectorAll<HTMLElement>('.page-card')].filter(el=>el.dataset.group===card.dataset.group);
  const next=siblings.find(el=>el.dataset.id===card.dataset.id) ?? siblings[Math.min(Number(card.dataset.index),siblings.length-1)];
  (next??document.querySelector<HTMLElement>('[data-action="insert-pages"]'))?.focus({preventScroll:true});
  next?.scrollIntoView({block:'nearest'});
}

function pageCommands(card:HTMLElement,compact:boolean) {
  const group=state.project.groups.find(g=>g.id===card.dataset.group)!;
  const selectedHere=group.pages.filter(p=>selected.has(p.id));
  const canMove=selectedHere.length>0 && selectedHere.length===selected.size;
  const command=(id:string,label:string,disabled=false)=>({
    id,label,disabled,run:()=>void runPageCommand(id,card).catch(error=>toast(String(error),true))
  });
  const {assemble,annotate}=state.document.capabilities;
  const comments=!compact && annotate ? [command('page-comments',f('pageComments'),selected.size!==1)] : [];
  if(!assemble)return comments;
  const commands=[
    command('move-earlier',f('moveEarlier'),!canMove || selectedHere[0]===group.pages[0]),
    command('move-later',f('moveLater'),!canMove || selectedHere.at(-1)===group.pages.at(-1)),
  ];
  if(!compact)commands.push(command('rotate-left',t('ui011')),command('rotate-right',t('ui012')),
    command('transfer',t('ui013')),command('extract',t('ui014')));
  commands.push(...comments,command('delete',t('ui015')));
  return commands;
}

function paper(p: Page, width: number) {
  const rot = p.rotation % 180 !== 0;
  const scale = width / (rot ? p.height : p.width);
  const w = p.width * scale,
    h = p.height * scale;
  const ow = rot ? h : w,
    oh = rot ? w : h;
  return t("ui019", { p0: ow, p1: oh, p2: w, p3: h, p4: (ow - w) / 2, p5: (oh - h) / 2, p6: p.rotation, p7: p.id, p8: p.index + 1, p9: p.comments.map((c) => `<img class="annotation" data-comment="${esc(c.id)}" data-cpage="${p.id}" style="left:${c.x * scale}px;top:${c.y * scale}px;width:${c.width * scale}px;height:${c.height * scale}px" alt="${esc(c.text)}" draggable="false">`).join("") });
}
let observer: IntersectionObserver | undefined;
let dragFinishedAt = 0;
// Native file drops stay enabled in Tauri. Internal drags use pointer events,
// avoiding competition between Windows OLE file drops and HTML drag-and-drop.
function bindInternalDragging() {
  document
    .querySelectorAll<HTMLElement>(".page-card,.group-header")
    .forEach((el) => {
      el.draggable = false;
      el.addEventListener("pointerdown", (start) => {
        if (
          start.button !== 0 ||
          busy ||
          (start.target as Element).closest("input,button")
        )
          return;
        el.setPointerCapture(start.pointerId);
        let moved = false,
          destination: HTMLElement | null = null;
        const move = (event: PointerEvent) => {
          if (
            !moved &&
            Math.hypot(
              event.clientX - start.clientX,
              event.clientY - start.clientY,
            ) < 6
          )
            return;
          if (!moved) {
            moved = true;
            if (el.dataset.id && !selected.has(el.dataset.id)) {
              selected = new Set([el.dataset.id]);
              selection();
            }
          }
          destination?.classList.remove("drop-before");
          destination =
            document
              .elementFromPoint(event.clientX, event.clientY)
              ?.closest<HTMLElement>(".page-card,.end-drop,.group-header") ??
            null;
          destination?.classList.add("drop-before");
          const bounds = $("#main").getBoundingClientRect();
          if (event.clientY > bounds.bottom - 40) $("#main").scrollTop += 16;
          if (event.clientY < bounds.top + 40) $("#main").scrollTop -= 16;
        };
        const finish = (event: PointerEvent) => {
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", finish);
          el.removeEventListener("pointercancel", finish);
          destination?.classList.remove("drop-before");
          if (!moved) return;
          dragFinishedAt = Date.now();
          if (event.type === "pointercancel" || !destination) return;
          const target =
            destination.dataset.group ??
            destination.dataset.target ??
            destination.dataset.dragGroup!;
          const group = state.project.groups.find((g) => g.id === target);
          if (!group) return;
          if (el.dataset.dragGroup) {
            if (el.dataset.dragGroup !== target)
              void change({
                op: "merge",
                source: el.dataset.dragGroup,
                target,
              });
          } else
            void change({
              op: "transfer",
              ids: [...selected],
              target,
              at: destination.dataset.index
                ? Number(destination.dataset.index)
                : group.pages.length,
              copy: event.ctrlKey,
            });
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", finish);
        el.addEventListener("pointercancel", finish);
      });
    });
}
function render() {
  closeContextMenu();
  reader?.dispose();reader=null;
  version++;
  const current = version;
  renderFileTabs();
  observer?.disconnect();
  selected = new Set([...selected].filter((id) => pageById(id)));
  if (!state.project.groups.some((g) => g.id === activeGroup))
    activeGroup = state.project.groups[0]?.id ?? "";
  if(state.document.mode!=='view')focusReading=false;
  $('.app-shell').setAttribute('data-mode',state.document.mode);$('.app-shell').setAttribute('data-focus',String(focusReading));
  const group=state.project.groups.find(g=>g.id===activeGroup);
  $('#reader-file-name').textContent=group?.name??'Koharu PDF';$('#reader-file-name').setAttribute('title',group?.name??'Koharu PDF');
  const nav=$<HTMLButtonElement>('#toggle-reader-nav');nav.setAttribute('aria-expanded',String(readerNavigation));nav.disabled=!group?.pages.length;
  $<HTMLButtonElement>('#focus-reading').disabled=!group?.pages.length;
  $('#document-switch').hidden=state.project.groups.length<2;
  $<HTMLSelectElement>('#reader-document').innerHTML=state.project.groups.map(g=>`<option value="${esc(g.id)}" ${g.id===activeGroup?'selected':''}>${esc(g.name)}</option>`).join('');
  $('.app-shell').dataset.workspace=textPage?'text':state.document.mode==='view'?'view':'organize';
  $('.brand span').textContent=f(textPage?'textMode':state.document.mode==='view'?'readingMode':'pagesMode');
  for(const [key,label] of Object.entries({'open-pdf':f('open'),'save-pdf':f('save'),'save-pdf-as':f('saveAs'),'print-pdf':f('print'),'print-current':f('printCurrent'),export:f('advanced')}))document.querySelectorAll<HTMLElement>(`[data-action="${key}"] span`).forEach(el=>{el.textContent=label;if(key==='open-pdf'||key==='save-pdf'){el.parentElement!.setAttribute('aria-label',label);el.parentElement!.setAttribute('title',label);}});
  for(const action of ['save-pdf','save-pdf-as','print-pdf'])$<HTMLButtonElement>(`[data-action="${action}"]`).disabled=!allPages().length;
  const canOrganize=state.document.capabilities.assemble || state.document.capabilities.annotate || !allPages().length;
  updateModeStrip($('.primary-toolbar .mode-strip'),textPage?'text':state.document.mode==='view'?'reading':'pages',
    !!group?.pages.length && state.document.capabilities.modify_text,canOrganize);
  if(textPage){
    $('#main').replaceChildren();
    selection();
    return;
  }
  if(state.document.mode==='view') {
    $('#sidebar').innerHTML=state.project.groups.map(g=>`<button data-action="group" data-id="${esc(g.id)}" class="${g.id===activeGroup?'active':''}">${esc(g.name)} <small>${g.pages.length}</small></button>`).join('');
    const group=state.project.groups.find(g=>g.id===activeGroup);
    if(!group?.pages.length)$('#main').innerHTML=`<div class="reader-empty">${icon('file')}<h1>Koharu PDF</h1><p>${f('read')}</p>${btn('open-pdf',f('open'),'file')}${btn('recent',recentLabel('title'))}</div>`;
    else {
      const key = readerKey();
      let session = readerSessions.get(key);
      if (!session) {
        session = {position: {page: 0, zoom: 1, fit: 'width'}, search: {query: '', open: false}};
        readerSessions.set(key, session);
      }
      const tabId = state.activeTab;
      reader = mountViewer($('#main'), {
        pages: group.pages,
        positionChanged:state.dirtyGroups.includes(group.id)?undefined:position=>historyStore.observe(key,position),
        openWeb:(pageId,linkId)=>void call({op:'open_web_link',tabId,groupId:group.id,pageId,linkId}).catch(error=>toast(String(error),true)),
        highlights: state.document.capabilities.annotate ? {
          add: selections=>void changeReaderAnnotation({op:'add_highlights',group:group.id,selections:selections.map(s=>({page:group.pages[s.index].id,quads:s.quads}))}),
          change:(index,id,color)=>void changeReaderAnnotation({op:'change_highlight',page:group.pages[index].id,id,color}),
        } : undefined,
        canCopy: state.document.capabilities.copy_text,
        editSelection: state.document.capabilities.modify_text
          ? (index,target)=>void editPageText(group.pages[index],undefined,target)
          : undefined,
        position: session.position,
        search: session.search,
        revision: JSON.stringify(group.pages.map(p=>[p.id,p.rotation,p.text_edits])),
        renderPage: (index, width) => call({op: 'render_document_page', tabId, groupId: group.id, pageId: group.pages[index].id, index, width}),
        pageContent: index => call({op: 'reader_page_content', tabId, groupId: group.id, index}),
        outline: () => call({op: 'document_outline', tabId, groupId: group.id}),
        searchPages: (query, start, end) => call({op: 'search_document_pages', groupId: group.id, query, start, end}),
        controlsHost: $('#reader-controls-host'),
        pagerHost: $('#reader-pager-host'),
        navigationVisible: readerNavigation,
        onError: error => toast(String(error), true),
      });
    }
    selection();return;
  }
  $("#sidebar").innerHTML =
    t("ui020", { p0: state.project.groups.length, p1: state.project.groups.map((g, i) => t("ui021", { p0: g.id === activeGroup ? "active" : "", p1: g.id, p2: icon("file"), p3: esc(g.name), p4: g.pages.length, p5: i + 1 })).join("") });
  $("#main").innerHTML =
    !allPages().length && !state.project.groups.length
      ? t("ui022", { p0: icon("file"), p1: btn("import", t("ui004"), "plus") })
      : state.project.groups
          .map(
            (g, gi) =>
              t("ui023", { p0: g.id, p1: g.id, p2: g.id, p3: String(gi + 1).padStart(2, "0"), p4: g.id, p5: esc(g.name), p6: g.pages.length, p7: g.id, p8: icon("export"), p9: g.id, p10: icon("trash"), p11: g.id, p12: g.pages.map((p, i) => t("ui024", { p0: g.id, p1: i, p2: i === 0 ? "disabled" : "", p3: esc(g.name), p4: i + 1, p5: p.id, p6: g.id, p7: i, p8: paper(p, size), p9: i + 1, p10: esc(state.names[p.source] ?? t("ui025")), p11: p.index + 1, p12: p.comments.length ? t("ui026") + p.comments.length : "" })).join(""), p13: g.id, p14: g.pages.length ? t("ui027") : t("ui028") }),
          )
          .join("");
  selection();
  document
    .querySelectorAll<HTMLInputElement>("[data-group-name]")
    .forEach((el) =>
      el.addEventListener(
        "change",
        () =>
          void change({
            op: "rename",
            id: el.dataset.groupName,
            name: el.value,
          }),
      ),
    );
  document.querySelectorAll<HTMLElement>(".page-card").forEach((el) => {
    const selectCard = (card: HTMLElement, shift: boolean, ctrl: boolean) => {
      const id = card.dataset.id!;
      activeGroup = card.dataset.group!;
      if (shift) {
        const ids = allPages().map(page => page.id);
        if (!ids.includes(anchor)) anchor = el.dataset.id!;
        const start = ids.indexOf(anchor), end = ids.indexOf(id);
        const range = ids.slice(Math.min(start, end), Math.max(start, end) + 1);
        selected = new Set(ctrl ? [...selected, ...range] : range);
      } else {
        anchor = id;
        if (!ctrl) selected = new Set([id]);
        else if (selected.has(id)) selected.delete(id);
        else selected.add(id);
      }
      selection();
    };
    const menuTrigger=document.createElement('button');
    menuTrigger.type='button';
    menuTrigger.className='page-menu-trigger';
    menuTrigger.tabIndex=selected.has(el.dataset.id!)?0:-1;
    menuTrigger.textContent='⋯';
    menuTrigger.ariaLabel=`${el.ariaLabel} · ${f('pageActions')}`;
    menuTrigger.title=menuTrigger.ariaLabel;
    menuTrigger.setAttribute('aria-haspopup','menu');
    menuTrigger.setAttribute('aria-expanded','false');
    el.setAttribute('aria-keyshortcuts','Enter Shift+F10');
    el.after(menuTrigger);
    const showPageMenu=(compact:boolean,focus:boolean,at=menuTrigger.getBoundingClientRect(),returnFocus=el)=>{
      if(busy || (compact && !state.document.capabilities.assemble) || menuTrigger.hidden)return;
      if(!selected.has(el.dataset.id!))selectCard(el,false,false);
      activeGroup=el.dataset.group!;
      openContextMenu({trigger:menuTrigger,returnFocus,label:`${f('selectedPages')} (${selected.size})`,anchor:at,commands:pageCommands(el,compact),compact,focus});
    };
    menuTrigger.hidden=!state.document.capabilities.assemble && !state.document.capabilities.annotate;
    menuTrigger.onclick=()=>showPageMenu(false,true,menuTrigger.getBoundingClientRect(),menuTrigger);
    el.oncontextmenu=e=>{
      if(menuTrigger.hidden)return;
      e.preventDefault();
      showPageMenu(false,true,e.button===2?new DOMRect(e.clientX,e.clientY,0,0):undefined);
    };
    el.addEventListener("click", e => {
      if(e.detail>1 || Date.now()-dragFinishedAt<300)return;
      selectCard(el,e.shiftKey,e.ctrlKey);
      if(selected.has(el.dataset.id!))showPageMenu(true,false);
    });
    el.addEventListener("dblclick", e => {
      if(e.button===0 && Date.now()-dragFinishedAt>=300)void action('read-page',el);
    });
    el.addEventListener("keydown", e => {
      if(contextKey(e)){e.preventDefault();showPageMenu(false,true);return;}
      if(e.key==='Enter'){
        e.preventDefault();
        if(!e.repeat)void action('read-page',el);
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        selectCard(el,e.shiftKey,e.ctrlKey);
      }
      const cards = [...document.querySelectorAll<HTMLElement>('.page-card')];
      const index = cards.indexOf(el);
      const direction = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 :
        e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (direction || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? cards.length-1 :
          Math.max(0,Math.min(cards.length-1,index+direction));
        cards[next].focus();
        if (!e.ctrlKey || e.shiftKey) selectCard(cards[next],e.shiftKey,e.ctrlKey);
      }
    });
    el.addEventListener("dragstart", (e) => {
      if (!selected.has(el.dataset.id!)) {
        selected = new Set([el.dataset.id!]);
        selection();
      }
      e.dataTransfer?.setData(
        "application/pdf-toolkit",
        JSON.stringify({ ids: [...selected] }),
      );
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "copyMove";
    });
    el.addEventListener("dragover", (e) => {
      e.preventDefault();
      el.classList.add("drop-before");
    });
    el.addEventListener("dragleave", () => el.classList.remove("drop-before"));
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove("drop-before");
      const data = e.dataTransfer?.getData("application/pdf-toolkit");
      if (data) {
        const obj = JSON.parse(data);
        void change(
          obj.group
            ? { op: "merge", source: obj.group, target: el.dataset.group }
            : {
                op: "transfer",
                ids: obj.ids,
                target: el.dataset.group,
                at: Number(el.dataset.index),
                copy: e.ctrlKey,
              },
        );
      }
    });
  });
  document.querySelectorAll<HTMLElement>("[data-drag-group]").forEach((el) =>
    el.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData(
        "application/pdf-toolkit",
        JSON.stringify({ group: el.dataset.dragGroup }),
      );
    }),
  );
  document
    .querySelectorAll<HTMLElement>(".end-drop,.group-header")
    .forEach((el) => {
      el.addEventListener("dragover", (e) => e.preventDefault());
      el.addEventListener("drop", (e) => {
        e.preventDefault();
        const data = e.dataTransfer?.getData("application/pdf-toolkit");
        if (!data) return;
        const obj = JSON.parse(data),
          gid = el.dataset.target ?? el.dataset.dragGroup!,
          g = state.project.groups.find((g) => g.id === gid)!;
        void change(
          obj.group
            ? { op: "merge", source: obj.group, target: gid }
            : {
                op: "transfer",
                ids: obj.ids,
                target: gid,
                at: g.pages.length,
                copy: e.ctrlKey,
              },
        );
      });
    });
  bindInternalDragging();
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          observer?.unobserve(entry.target);
          void loadPaper(entry.target as HTMLElement, current);
        }
    },
    { root: $("#main"), rootMargin: "150px" },
  );
  document
    .querySelectorAll<HTMLElement>(".page-card")
    .forEach((el) => observer!.observe(el));
}
async function loadPaper(root: HTMLElement, generation?: number) {
  if (cache.size > 160) {
    for (const key of [...cache.keys()].slice(0, 80)) cache.delete(key);
  }
  for (const el of root.querySelectorAll<HTMLImageElement>(".page-image")) {
    const p = pageById(el.dataset.page!);
    if (!p) continue;
    const width = root.classList.contains("preview-paper") ? 1400 : 400,
      key = JSON.stringify([state.activeTab,p.source,p.index,width,p.text_edits]);
    try {
      if (!cache.has(key))
        cache.set(
          key,
          await call<string>({ op: "thumbnail", id: p.id, width }),
        );
      if (generation !== undefined && generation !== version) return;
      el.src = cache.get(key)!;
    } catch (err) {
      toast(String(err), true);
    }
  }
  for (const el of root.querySelectorAll<HTMLImageElement>(".annotation")) {
    const c = pageById(el.dataset.cpage!)?.comments.find(
      (c) => c.id === el.dataset.comment,
    );
    if (!c) continue;
    const key = JSON.stringify(c);
    if (!cache.has(key))
      cache.set(key, await call<string>({ op: "comment_image", comment: c }));
    el.src = cache.get(key)!;
  }
}
async function work<T>(message: string, fn: () => Promise<T>): Promise<T> {
  if(busy) throw Error(t("ui029"));
  const busyElement = $('#busy');
  const originalParent = busyElement.parentElement!;
  const activeDialog = $<HTMLDialogElement>('#dialog');
  if(activeDialog.open) activeDialog.append(busyElement);
  busy = true;
  $("#busy").hidden = false;
  $("#busy-message").textContent = message;
  try {
    return await fn();
  } finally {
    busy = false;
    $("#busy").hidden = true;
    originalParent.append(busyElement);
    queueMicrotask(()=>void drainActivations());
  }
}
async function change(req: object) {
  try {
    const operation = req as {op?:string;source?:string;target?:string};
    if(operation.op==='merge') {
      const source=state.project.groups.find(g=>g.id===operation.source);
      const target=state.project.groups.find(g=>g.id===operation.target);
      if(source && target && JSON.stringify(source.pdf_settings)!==JSON.stringify(target.pdf_settings)) {
        const d=target.pdf_settings.decorations ?? defaultDecorations();
        const message=t("ui030", { p0: target.name, p1: d.numbering.enabled ? t("ui031", { p0: d.numbering.start }) : t("ui032"), p2: d.watermark.enabled ? d.watermark.text : t("ui032"), p3: target.pdf_settings.mode, p4: target.pdf_settings.protect ? t("ui033") : t("ui032") });
        if(!await confirm(message,{title:t("ui034"),kind:'warning'})) return false;
      }
    }
    state = await work(t("ui035"), () => call<Snapshot>(req));
    render();
    toast(
      state.recoveryError
        ? t("ui036") +
            state.recoveryError
        : preferences.autosave ? t("ui037") : s('disabled'),
      !!state.recoveryError,
    );
    return true;
  } catch (err) {
    toast(String(err), true);
    return false;
  }
}
function closeDialog() {
  const d = $<HTMLDialogElement>("#dialog");
  if (d.open) d.close();
  d.innerHTML = "";
}
function dialog(title: string, body: string, wide = false) {
  const previousFocus = document.activeElement as HTMLElement|null;
  closeDialog();
  const d = $<HTMLDialogElement>("#dialog");
  const theme = getComputedStyle($(".app-shell"));
  for (const key of [
    "bar-bg",
    "text",
    "muted",
    "strong-border",
    "border",
    "active-bg",
    "pane-bg",
    "toolbar-bg",
    "accent",
    "focus-ring",
  ])
    d.style.setProperty("--" + key, theme.getPropertyValue("--" + key));
  d.style.colorScheme = theme.colorScheme;
  d.className = wide ? "wide" : "";
  d.innerHTML = t("ui038", { p0: esc(title), p1: body });
  d.showModal();
  d.oncancel=(event)=>{if(busy)event.preventDefault();};
  d.addEventListener('close',()=>{if(previousFocus?.isConnected)previousFocus.focus();queueMicrotask(()=>void drainActivations());},{once:true});
  return d;
}
function askText(
  title: string,
  label: string,
  value = "",
  password = false,
): Promise<string | null> {
  return new Promise((resolve) => {
    const d = dialog(
      title,
      t("ui039", { p0: esc(label), p1: password ? "password" : "text", p2: esc(value) }),
    );
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      closeDialog();
      resolve(v);
    };
    $("#text-form").addEventListener("submit", (e) => {
      e.preventDefault();
      finish($<HTMLInputElement>("#text-value").value);
    });
    $("#text-cancel").onclick = () => finish(null);
    d.addEventListener("close", () => finish(null), { once: true });
  });
}
async function importPaths(paths: string[], insert?: {groupId:string; at:number}) {
  if(state.document.mode!=='edit' && !await switchMode('edit'))return;
  for (const path of paths) {
    if (!path.toLowerCase().endsWith(".pdf")) {
      toast(
        t("ui040"),
        true,
      );
      continue;
    }
    const request={op:'import',path,...(insert && {target:insert.groupId,at:insert.at})};
    const previousCount=allPages().length;
    try {
      state = await work(t("ui041"), () => call(request));
    } catch (err) {
      const password = await askText(
        t("ui042"),
        t("ui043", { p0: String(err) }),
        "",
        true,
      );
      if (password !== null) {
        try {
          state = await work(t("ui041"), () =>
            call({...request,password}),
          );
        } catch (e) {
          toast(String(e), true);
        }
      }
    }
    if(insert)insert.at+=allPages().length-previousCount;
    render();
  }
}
function rememberPageForReading(page:Page,fromTop=false) {
  const group=state.project.groups.find(g=>g.id===activeGroup);
  const index=group?.pages.findIndex(p=>p.id===page.id)??-1;
  if(index<0)return;
  const key=readerKey(), session=readerSessions.get(key);
  if(!session)readerSessions.set(key,{position:{page:index,zoom:1,fit:'width'},search:{query:'',open:false}});
  else if(fromTop || session.position.page!==index){
    session.position.page=index;
    delete session.position.anchor;
  }
}
async function changeReaderAnnotation(request:object){
  if(busy || state.document.mode!=='view')return;
  if(state.signed && !await confirm(f('signed'),{title:f('editPdf'),kind:'warning'}))return;
  reader?.rememberPosition();
  const groupId=activeGroup;
  try {
    await work(f('highlight'),async()=>{
      await call({op:'set_mode',mode:'edit',groupId});
      try { await call(request); }
      finally {state=await call<Snapshot>({op:'set_mode',mode:'view',groupId});}
    });
    if(state.recoveryError)toast(state.recoveryError,true);
  }catch(error){toast(String(error),true);}
  render();
  reader?.focus();
}
async function switchMode(mode:'view'|'edit') {
  if(busy)return false;
  if(state.document.mode===mode)return true;
  if(mode==='edit' && state.signed && !await confirm(f('signed'),{title:f('editPdf'),kind:'warning'}))return false;

  reader?.rememberPosition();
  const position=readerSessions.get(readerKey())?.position;
  const group=state.project.groups.find(group=>group.id===activeGroup);
  const readingPage=mode==='edit'?group?.pages[position?.page??0]:undefined;
  try {
    state=await work(f('loading'),()=>
      call<Snapshot>({op:'set_mode',mode,groupId:activeGroup || undefined})
    );
    if(readingPage){
      selected=new Set([readingPage.id]);
      anchor=readingPage.id;
    }
    render();
    if(mode==='edit' && position?.viewRotations?.size){
      // The reader captured its last anchor at disposal, in the temporary orientation.
      const saved=position.anchor;
      if(saved?.pageId){
        const point=rotateFraction({x:saved.fx,y:saved.fy},-(position.viewRotations.get(saved.pageId)??0));
        saved.fx=point.x;
        saved.fy=point.y;
      }
      position.viewRotations.clear();
    }
    if(mode==='view')reader?.focus();
    if(readingPage)requestAnimationFrame(()=>{
      document.querySelector<HTMLElement>(`.page-card[data-id="${readingPage.id}"]`)?.scrollIntoView({block:'center'});
    });
    return true;
  }catch(error){
    toast(String(error),true);
    return false;
  }
}
async function choosePdf() {
  if(busy)return;
  const paths=await open({multiple:true,filters:[{name:'PDF',extensions:['pdf']}]});
  if(paths)for(const path of Array.isArray(paths)?paths:[paths])await openPdf(path);
}
async function showRecent(){
  const list=isTauri()?await call<RecentList>({op:'recent_list'}):{enabled:true,entries:[]};
  const d=dialog(recentLabel('title'),'<div class="recent-list"></div><p class="recent-error" role="status"></p>');
  const error=(e:unknown)=>{d.querySelector('.recent-error')!.textContent=String(e);};
  renderRecent(d.querySelector('.recent-list')!,list,async id=>{
    try{const path=await call<string>({op:'recent_path',id});closeDialog();await openPdf(path);}catch(e){error(e);}
  },async id=>{
    try{await call({op:'recent_remove',id});await showRecent();}catch(e){error(e);}
  });
  if(list.entries.length){
    const clear=document.createElement('button');clear.textContent=recentLabel('clear');d.querySelector('.recent-list')!.after(clear);
    clear.onclick=async()=>{if(await confirm(recentLabel('confirm'))){await call({op:'recent_clear'});await showRecent();}};
  }
}
async function openPdf(path:string) {
  await flushReading();
  let password:string|undefined;
  for(let attempt=0;attempt<2;attempt++) {
    try {state=await work(f('loading'),()=>call<Snapshot>({op:'open_document',path,password,discard:true}));cache.clear();selected.clear();activeGroup=state.document.active_group;
      const key=readerKey();historyStore.bind(key,state.recent);
      if(!readerSessions.has(key) && state.recent?.position)readerSessions.set(key,{position:state.recent.position,search:{query:'',open:false}});
      render();toast(state.historyError??path,!!state.historyError);return true;}
    catch(error){if(attempt===1){toast(String(error),true);return false;}const input=await askText(f('open'),`${String(error)}\n${f('password')}`,'',true);if(input===null)return false;password=input;}
  }
  return false;
}
let printPending=false;
async function printPdf(tabId:string,groupId:string,currentPageId?:string,draft?:object,currentOnly=false):Promise<boolean>{
  if(printPending)return false;
  printPending=true;
  let setup:PrintSetup|undefined;
  try {
    const choice=await nativeDialog(async()=>{
      setup=await call<PrintSetup>({op:'begin_print',tabId,groupId,currentPageId,draft});
      return choosePrintSettings(setup,currentOnly,call);
    });
    if(!choice || !setup)return true;
    const result=await call<{status:string}>({op:'print_document',token:setup.token,...choice});
    if(result.status==='submitted')toast(f('printSubmitted'));
    return true;
  }catch(error){toast(String(error),true);return false;}
  finally{
    if(setup)await call({op:'end_print',token:setup.token}).catch(error=>toast(String(error),true));
    printPending=false;
  }
}
async function printActiveDocument(currentOnly=false){
  const group=state.project.groups.find(g=>g.id===activeGroup);
  if(!group?.pages.length)return;
  reader?.rememberPosition();
  const current=state.document.mode==='view'
    ?group.pages[readerSessions.get(readerKey())?.position.page??0]?.id
    :group.pages.find(p=>p.id===anchor && selected.has(p.id))?.id;
  if(!currentOnly || current)await printPdf(state.activeTab,group.id,current,undefined,currentOnly);
}
async function savePdf(saveAs=false,groupId=activeGroup,tabId=state.activeTab):Promise<boolean>{return documentWorkflow(()=>savePdfImpl(saveAs,groupId,tabId));}
async function savePdfImpl(saveAs:boolean,groupId:string,tabId:string):Promise<boolean> {
  if(busy || !groupId)return false;
  try {
    let result=await work(f('saving'),()=>call<any>({op:'prepare_document_save',groupId,saveAs,tabId}));
    if(result.needsPassword){const password=await askText(f('save'),f('password'),'',true);if(password===null)return false;result=await work(f('saving'),()=>call<any>({op:'prepare_document_save',groupId,saveAs,tabId,password}));}
    if(result.requiresAdvanced){if(state.activeTab!==tabId&&!await selectFileTab(tabId))return false;toast(result.message,true);await exportDialog([groupId]);return false;}
    if(result.unchanged){toast(f('saved'));return true;}
    let path:string|null=null;
    if(result.needsPath){path=await save({defaultPath:result.destination??result.defaultName,filters:[{name:'PDF',extensions:['pdf']}]});if(!path)return false;}
    let acknowledgeUnmet=false;
    if(result.report?.met_target===false){acknowledgeUnmet=await confirm(`${f('target')}\n${(result.report.final_bytes/1_000_000).toFixed(3)} MB`,{title:f('save'),kind:'warning'});if(!acknowledgeUnmet)return false;}
    await flushReading();
    const saved=await work(f('saving'),()=>call<{snapshot:Snapshot;path:string;recent?:BookMark;historyError?:string}>({op:'commit_document_save',token:result.token,tabId:result.tabId,...(path?{path,overwrite:true}:{}),acknowledgeUnmet}));
    state=saved.snapshot;historyStore.bind(JSON.stringify([tabId,groupId]),saved.recent);render();if(saved.historyError)toast(saved.historyError,true);else toast(`${f('saved')} ${saved.path}`);return true;
  }catch(error){toast(String(error),true);return false;}
}
async function saveWorkspace(saveAs=false,tabId=state.activeTab){return documentWorkflow(()=>saveWorkspaceImpl(saveAs,tabId));}
async function saveWorkspaceImpl(saveAs:boolean,tabId:string) {
  const target=(await call<{fileState:Snapshot}>({op:'tab_state',tabId})).fileState;
  const path=(!saveAs&&target.document.project_path)||await save({defaultPath:target.document.project_path??t('ui087'),filters:[{name:t('ui088'),extensions:['pdftk']}]});
  if(!path)return false;
  try{state=await work(t('ui089'),()=>call<Snapshot>({op:'save_project',path,tabId}));render();toast(t('ui090'));return true;}catch(error){toast(String(error),true);return false;}
}
async function resolveUnsaved(tabId=state.activeTab):Promise<FileResolution> {
 return documentWorkflow(()=>resolveFileChanges<Snapshot>(tabId,{
  read:async id=>(await call<{fileState:Snapshot}>({op:'tab_state',tabId:id})).fileState,
  ask:async target=>new Promise<'save'|'discard'|'cancel'>(resolve=>{
    const groups=target.project.groups.filter(g=>target.dirtyGroups.includes(g.id));
    const d=dialog(f('unsaved'),`<p>${f('unsavedNote')}</p><ul>${groups.map(g=>`<li>${esc(g.name)}</li>`).join('')}${target.projectDirty?`<li>${f('project')}</li>`:''}</ul><div class="dialog-actions"><button id="unsaved-cancel">${f('cancel')}</button><button id="unsaved-discard">${f('discard')}</button><button id="unsaved-save" class="primary">${f('saveAll')}</button></div>`);
    let settled=false;const finish=(choice:'save'|'discard'|'cancel')=>{if(settled)return;settled=true;closeDialog();resolve(choice);};
    $('#unsaved-save').onclick=()=>finish('save');$('#unsaved-discard').onclick=()=>finish('discard');$('#unsaved-cancel').onclick=()=>finish('cancel');d.addEventListener('close',()=>finish('cancel'),{once:true});
  }),
  savePdf:(id,gid)=>savePdf(false,gid,id),saveProject:id=>saveWorkspace(false,id)
 }));
}
async function drainActivations() {
  if(drainingOpens||busy||textPage||nativeDialogDepth||documentWorkflowDepth||$<HTMLDialogElement>('#dialog').open)return;
  drainingOpens=true;
  try {
    for(;;){while(droppedFiles.length){if(!await openPdf(droppedFiles.shift()!))break;}const queue=await call<{requests:{id:number;paths:string[]}[];errors:string[]}>({op:'pending_activations'});
      if(queue.errors.length)toast(queue.errors.at(-1)!,true);
      const button=$<HTMLButtonElement>('[data-action="open-pending"]');button.hidden=!queue.requests.length;
      const request=queue.requests[0];if(!request)break;
      let completed=true;for(const path of request.paths){if(!await openPdf(path)){completed=false;break;}}
      if(!completed)break;
      await call({op:'complete_activation',id:request.id});
    }
  }catch(error){toast(String(error),true);}finally{
    drainingOpens=false;
    // A file can arrive while the last native activation lookup is in flight.
    if(droppedFiles.length)queueMicrotask(()=>void drainActivations());
  }
}
async function exportDialog(groups: string[] = []) {
  if (!allPages().length) return;
  await call({op:"discard_export"});
  const chosen = state.project.groups.filter(g=>!groups.length || groups.includes(g.id));
  const defaults: PdfSettings = {...(chosen[0]?.pdf_settings ?? {mode:"off",target_mb:"10",protect:false}), protect:chosen.some(g=>g.pdf_settings?.protect)};
  const decorationDefaults = defaults.decorations ?? defaultDecorations();
  const decorationSelection = [...selected];
  dialog(
    t("ui044"),
    t("ui045", { p0: groups.length ? t("ui046") : t("ui047"), p1: state.project.groups
      .filter((g) => g.pages.length)
      .map(
        (g) =>
          t("ui048", { p0: g.id, p1: !groups.length || groups.includes(g.id) ? "checked" : "", p2: esc(g.name), p3: g.pages.length }),
      )
      .join(
        "",
      ), p2: decorationFields(decorationDefaults, decorationSelection), p3: outputFields(defaults) }),
  );
  bindOutputFields();
  document.querySelectorAll('#decoration-fields input, #decoration-fields select').forEach(el=>el.addEventListener('change',()=>{$<HTMLInputElement>('#apply-decorations').checked=true;}));
  document.querySelectorAll<HTMLInputElement>('input[name="export-group"]').forEach(box=>box.addEventListener('change',()=>{
    if(box.checked && state.project.groups.find(g=>g.id===box.value)?.pdf_settings.protect) {
      const protect=$<HTMLInputElement>('#protect-pdf');
      protect.checked=true;
      protect.dispatchEvent(new Event('change'));
    }
  }));
  $("#prepare-export").onclick = async () => {
    const format = $<HTMLSelectElement>("#format").value,
      quality = $<HTMLSelectElement>("#quality").value;
    groups = [
      ...document.querySelectorAll<HTMLInputElement>(
        'input[name="export-group"]:checked',
      ),
    ].map((el) => el.value);
    if (!groups.length) {
      toast(t("ui049"), true);
      return;
    }
    let password: string | undefined;
    const applyDecorations = $<HTMLInputElement>('#apply-decorations').checked;
    let decorations;
    try { decorations = readDecorationFields(decorationDefaults, decorationSelection); }
    catch(err) { toast(String(err),true); return; }
    let settings: PdfSettings | undefined;
    if(format === 'pdf') {
      try {
        const input = readOutputFields();
        settings = {...input.settings,decorations};
        password = input.password;
      } catch(err) { toast(String(err),true); return; }
    }
    const fromViewer=state.document.mode==='view';
    const result=await documentWorkflow(async()=>{
      try {
        if(fromViewer && !await switchMode('edit'))return;
        if(settings && !await change({op:'set_output_settings',groups,settings,preserveDecorations:!applyDecorations}))return;
        if(!settings && applyDecorations && !await change({op:'set_decorations',groups,settings:decorations}))return;
        closeDialog();
        return await work(t("ui050"), () =>
          call<ExportResult>({op:"prepare_export",format,quality,groups,password}),
        );
      } catch(err) {
        toast(String(err),true);
        return;
      } finally {
        password=undefined;
        if(fromViewer && state.document.mode==='edit')await switchMode('view');
      }
    });
    if(!result)return;
    try {
      const unmet = result.reports.some(r=>r.met_target===false);
      const confirmDialog = dialog(
        t("ui051"),
        t("ui052", { p0: result.names.map(esc).join(" / "), p1: format==='pdf'?t("ui053", { p0: result.names.map((name,i)=>`<option value="${i}">${esc(name)}</option>`).join(''), p1: result.pageCounts[0] }):`<div class="export-previews">${result.previews.map((src,i)=>t("ui054", { p0: src, p1: i+1 })).join('')}</div>`, p2: unmet?t("ui055"):'', p3: unmet?'disabled':'' }),
        true,
      );
      confirmDialog.addEventListener('close',()=>{void call({op:'discard_export'});},{once:true});
      $('#retry-export').onclick=()=>{void exportDialog(groups);};
      if(unmet) $('#acknowledge-unmet').onchange=()=>{$<HTMLButtonElement>('#finish-export').disabled=!$<HTMLInputElement>('#acknowledge-unmet').checked;};
      if(format==='pdf') {
        let generation=0;
        const updateComparison=async()=>{
          const revision=++generation;
          const group=Number($<HTMLSelectElement>('#compare-group').value);
          const page=$<HTMLInputElement>('#compare-page');
          page.max=String(result.pageCounts[group]);
          page.value=String(Math.min(result.pageCounts[group],Math.max(1,Math.trunc(Number(page.value)||1))));
          $('#output-summary').innerHTML=outputSummary(result.reports[group]);
          const width=Number($<HTMLSelectElement>('#compare-width').value);
          try {
            const images=await call<{before:string;after:string}>({op:'output_preview',token:result.token,group,index:Number(page.value)-1,width});
            if(revision!==generation || !confirmDialog.open || !document.getElementById('compare-before')) return;
            for(const side of ['before','after'] as const) {
              const img=$<HTMLImageElement>(`#compare-${side}`); img.src=images[side]; img.style.width=`${width/2}px`;
            }
          } catch(err) {if(confirmDialog.open) toast(String(err),true);}
        };
        for(const id of ['compare-group','compare-page','compare-width']) $(`#${id}`).addEventListener('change',()=>void updateComparison());
        await updateComparison();
      }
      $("#finish-export").onclick = async () => {
        try {
          const path = await open({
            directory: true,
            multiple: false,
            title: t("ui056"),
          });
          if (!path) {if(fromViewer)closeDialog();return;}
          const conflicts = await call<string[]>({
            op: "export_conflicts",
            path,
          });
          if (
            conflicts.length &&
            !(await confirm(
              t("ui057", { p0: conflicts.join("\n") }),
              { title: t("ui058"), kind: "warning" },
            ))
          )
            return;
          await work(t("ui059"), () =>
            call({
              op: "finish_export",
              path,
              overwrite: conflicts.length > 0,
              token: result.token,
              acknowledgeUnmet: !unmet || $<HTMLInputElement>('#acknowledge-unmet').checked,
            }),
          );
          closeDialog();
          state = await call<Snapshot>({ op: "state" });
          render();
          toast(t("ui060", { p0: path }));
        } catch (err) {
          toast(String(err), true);
        }
      };
    } catch (err) {
      toast(String(err), true);
    }
  };
}
async function editPageText(page: Page, back?: () => void, target?:SelectedText) {
  if(textPage || !state.document.capabilities.modify_text)return;
  const origin=state.document.mode;
  const group=state.project.groups.find(g=>g.pages.some(p=>p.id===page.id));
  if(!group)return;
  const index=group.pages.findIndex(p=>p.id===page.id);
  activeGroup=group.id;
  textPage=page;
  let destination=origin;
  let returnToPreview=!!back;
  let finished=false;
  async function leaveEditor(save=false) {
    if(finished)return;
    finished=true;
    pendingTextCommit=null;
    textPage=null;
    if(destination==='view')rememberPageForReading(page);
    if(state.document.mode===destination)render();
    else if(!await switchMode(destination))render();
    if(destination==='edit'){
      const card=document.querySelector<HTMLElement>('.page-card.selected');
      card?.focus({preventScroll:true});
      card?.scrollIntoView({block:'nearest'});
    }
    if(save)await savePdf(false);
    else if(returnToPreview)back?.();
    queueMicrotask(()=>void drainActivations());
  }
  try {
    if(!await switchMode('edit')){textPage=null;queueMicrotask(()=>void drainActivations());return;}
    selected=new Set([page.id]);
    anchor=page.id;
    if(origin==='edit')render();
    const printTab=state.activeTab;
    const editor=await openTextEditor({
      print:(draft,currentOnly)=>printPdf(printTab,group.id,page.id,draft,currentOnly),
      target,
      page,documentName:state.tabs.find(tab=>tab.id===state.activeTab)?.name ?? group.name,pageNumber:index+1,pageCount:group.pages.length,
      canRotate:state.document.capabilities.assemble,
      canOrganize:state.document.capabilities.assemble || state.document.capabilities.annotate,
      call,change,dialog,notice:toast,
      navigate(mode){destination=mode;returnToPreview=false;},
      onClose:save=>{void leaveEditor(save).catch(error=>toast(String(error),true));},
    });
    if(!finished)pendingTextCommit=async()=>{
      if(!await editor.commit())return false;
      returnToPreview=false;
      const d=$<HTMLDialogElement>('#dialog');
      const closed=new Promise<void>(resolve=>d.addEventListener('close',()=>resolve(),{once:true}));
      d.close();
      await Promise.all([closed,leaveEditor()]);
      return true;
    };
  }catch(error){
    closeDialog();
    await leaveEditor();
    throw error;
  }
}
async function preview(id: string) {
  const p = pageById(id);
  if (!p) return;
  const width = Math.min(660, p.rotation % 180 ? p.height : p.width);
  dialog(
    t("ui061", { p0: p.index + 1 }),
    t("ui062", { p0: paper(p, width), p1: p.comments.map((c, i) => `<option value="${c.id}">${i + 1}. ${esc(c.text.slice(0, 24))}</option>`).join(""), p2: [
      ["x", t("ui063"), 30],
      ["y", t("ui064"), 40],
      ["width", t("ui065"), Math.min(180, p.width - 30)],
      ["height", t("ui066"), 70],
      ["font_size", t("ui067"), 14],
    ]
      .map(
        ([k, label, value]) =>
          `<label>${label} (pt)<input id="c-${k}" type="number" min="${k === "font_size" ? 6 : 0}" value="${value}" step="1"></label>`,
      )
      .join(
        "",
      ) }),
    true,
  );
  const previewDialog=$<HTMLDialogElement>('#dialog');
  if(state.document.capabilities.modify_text){
    const tools=document.createElement('div');
    tools.className='dialog-actions';
    tools.innerHTML=btn('preview-edit-text',f('editText'));
    tools.querySelector('button')!.onclick=async()=>{
      const closed=new Promise<void>(resolve=>previewDialog.addEventListener('close',()=>resolve(),{once:true}));
      closeDialog();
      await closed;
      try {await editPageText(p,()=>void preview(id));}
      catch(error){toast(String(error),true);await preview(id);}
    };
    previewDialog.querySelector('.dialog-title')!.after(tools);
  }
  void loadPaper($(".preview-paper"));
  const choose = (cid: string) => {
    const c = p.comments.find((c) => c.id === cid);
    $<HTMLSelectElement>("#comment-select").value = cid;
    if (c) {
      $<HTMLTextAreaElement>("#comment-text").value = c.text;
      for (const k of [
        "x",
        "y",
        "width",
        "height",
        "font_size",
        "color",
        "background",
      ] as const)
        $<HTMLInputElement>(`#c-${k}`).value = String(c[k]);
    }
  };
  $("#comment-select").addEventListener("change", () =>
    choose($<HTMLSelectElement>("#comment-select").value),
  );
  $("#comment-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const c: Comment = {
      id: $<HTMLSelectElement>("#comment-select").value,
      text: $<HTMLTextAreaElement>("#comment-text").value,
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      font_size: 14,
      color: $<HTMLInputElement>("#c-color").value,
      background: $<HTMLInputElement>("#c-background").value,
    };
    for (const k of ["x", "y", "width", "height", "font_size"] as const)
      c[k] = Number($<HTMLInputElement>(`#c-${k}`).value);
    if (await change({ op: "comment", page: id, comment: c }))
      await preview(id);
  });
  $("#delete-comment").onclick = async () => {
    const cid = $<HTMLSelectElement>("#comment-select").value;
    if (cid) {
      await change({ op: "delete_comment", page: id, id: cid });
      await preview(id);
    }
  };
  document
    .querySelectorAll<HTMLElement>(".preview-paper .annotation")
    .forEach((el) => {
      el.style.cursor = "move";
      el.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        const c = p.comments.find((c) => c.id === el.dataset.comment)!;
        choose(c.id);
        const startX = ev.clientX,
          startY = ev.clientY,
          scale = width / (p.rotation % 180 ? p.height : p.width);
        el.setPointerCapture(ev.pointerId);
        let nx = c.x,
          ny = c.y;
        const move = (e: PointerEvent) => {
          const dx = (e.clientX - startX) / scale,
            dy = (e.clientY - startY) / scale;
          const angle = (-p.rotation * Math.PI) / 180;
          nx = Math.min(
            p.width - c.width,
            Math.max(0, c.x + dx * Math.cos(angle) - dy * Math.sin(angle)),
          );
          ny = Math.min(
            p.height - c.height,
            Math.max(0, c.y + dx * Math.sin(angle) + dy * Math.cos(angle)),
          );
          el.style.left = `${nx * scale}px`;
          el.style.top = `${ny * scale}px`;
        };
        el.onpointermove = move;
        el.onpointerup = async () => {
          el.onpointermove = null;
          el.onpointerup = null;
          if (
            await change({
              op: "comment",
              page: id,
              comment: { ...c, x: nx, y: ny },
            })
          )
            await preview(id);
        };
      });
    });
}
async function officeImport() {
  const extensions = [
    ...(office.word ? ["docx"] : []),
    ...(office.excel ? ["xlsx"] : []),
  ];
  if (!extensions.length) {
    toast(t("ui068"), true);
    return;
  }
  const path = await open({
    multiple: false,
    filters: [{ name: "Office", extensions }],
  });
  if (!path) return;
  let sheets: string[] = [];
  if (path.toLowerCase().endsWith(".xlsx")) {
    const list = await work(t("ui069"), () =>
      call<{ name: string; visible: boolean }[]>({ op: "sheets", path }),
    );
    const selectedSheets = await new Promise<string[] | null>((resolve) => {
      const d = dialog(
        t("ui070"),
        t("ui071", { p0: list.map((s, i) => `<label class="check"><input type="checkbox" name="sheet" value="${i}" ${s.visible ? "checked" : "disabled"}>${esc(s.name)}${s.visible ? "" : t("ui072")}</label>`).join("") }),
      );
      let done = false;
      $("#sheets-form").onsubmit = (e) => {
        e.preventDefault();
        const names = [
          ...d.querySelectorAll<HTMLInputElement>("input:checked"),
        ].map((e) => list[Number(e.value)].name);
        if (!names.length) return;
        done = true;
        closeDialog();
        resolve(names);
      };
      d.addEventListener(
        "close",
        () => {
          if (!done) resolve(null);
        },
        { once: true },
      );
    });
    if (!selectedSheets) return;
    sheets = selectedSheets;
  }
  const result = await work(t("ui073"), () =>
    call<{ preview: string; pages: number }>({
      op: "prepare_office",
      path,
      sheets,
    }),
  );
  const d=dialog(
    t("ui074"),
    t("ui075", { p0: result.pages, p1: result.preview, p2: result.pages }),
    true,
  );
  $("#office-page").addEventListener("change", async (e) => {
    $<HTMLImageElement>("#office-preview-image").src = await call({
      op: "office_preview",
      index: Number((e.target as HTMLInputElement).value) - 1,
    });
  });
  let accepted=false;
  d.addEventListener('close',()=>{
    if(!accepted)void call({op:'discard_office'}).catch(error=>toast(String(error),true));
  },{once:true});
  $("#accept-office").onclick = async () => {
    const fromViewer=state.document.mode==='view';
    if(!await switchMode("edit"))return;
    accepted=true;
    closeDialog();
    if(!await change({ op: "accept_office" }) && fromViewer)await switchMode('view');
  };
}
async function action(name: string, el: HTMLElement) {
  if(textPage && !el.closest("#dialog"))return;
  if((documentWorkflowDepth||nativeDialogDepth)&&!['cancel','close-dialog'].includes(name))return;
  if(name==='settings') {
    if(busy)return;
    if(isTauri()) await initializeSettings(call,true);
    const recent=isTauri()?await call<RecentList>({op:'recent_list'}):{enabled:true,entries:[]};
    const d=dialog(s('settings'),settingsMarkup());
    d.querySelector('#settings-form .dialog-actions')!.insertAdjacentHTML('beforebegin',`<label class="check"><input type="checkbox" id="settings-recent" ${recent.enabled?'checked':''}>${recentLabel('record')}</label><p class="hint">${recentLabel('note')}</p><button type="button" id="manage-history">${recentLabel('title')}</button>`);
    d.querySelector<HTMLButtonElement>('#manage-history')!.onclick=()=>void showRecent();
    $<HTMLSelectElement>('#settings-language').value=preferences.language;
    $<HTMLSelectElement>('#settings-theme').value=preferences.theme;
    $('#settings-form').addEventListener('submit',async event=>{
      event.preventDefault();
      const next:Preferences={language:$<HTMLSelectElement>('#settings-language').value as Preferences['language'],theme:$<HTMLSelectElement>('#settings-theme').value as Preferences['theme'],autosave:$<HTMLInputElement>('#settings-autosave').checked,shell_enabled:$<HTMLInputElement>('#settings-shell').checked};
      try {
        if(isTauri())await call({op:'save_settings',settings:next});
        const enabled=$<HTMLInputElement>('#settings-recent').checked;
        if(isTauri() && recent.enabled!==enabled)await call({op:'recent_enabled',enabled});
        applyPreferences(next);closeDialog();refreshLanguage();
      }catch(error){toast(String(error),true);}
    });
    $('#clear-recovery').onclick=async()=>{
      if(!await confirm(s('clearConfirm'),{title:s('confirmDelete'),kind:'warning'}))return;
      try {await clearRecovery(call,()=>initializeSettings(call,true));closeDialog();toast(s('cleared'));}catch(error){$<HTMLInputElement>('#settings-autosave').checked=preferences.autosave;toast(String(error),true);}
    };
    $('#show-licenses').onclick=async()=>{
      try {$('#license-text').textContent=await call<string>({op:'licenses'});}catch(error){toast(String(error),true);}
    };
    const migrate=d.querySelector<HTMLButtonElement>('#migrate-recovery');
    if(migrate)migrate.onclick=async()=>{try{await call({op:'migrate_recovery'});closeDialog();toast(s('migrated'));}catch(error){toast(String(error),true);}};
    return;
  }
  if (name === "cancel") {
    await invoke("cancel");
    $("#busy-message").textContent =
      t("ui076");
    return;
  }
  if (busy) return;
  switch (name) {
    case 'switch-file-tab':await selectFileTab(el.dataset.id!);break;
    case 'close-file-tab':await closeFileTab(el.dataset.id!);break;
    case 'reader-nav':readerNavigation=!readerNavigation;localStorage.setItem('koharu-reader-navigation',String(readerNavigation));reader?.setNavigationVisible(readerNavigation);$('#toggle-reader-nav').setAttribute('aria-expanded',String(readerNavigation));break;
    case 'focus-reading':setFocusReading(true);break;
    case 'exit-reading':setFocusReading(false);break;
    case 'default-viewer':await call({op:'open_default_apps'});toast(r('defaultOpened'));break;
    case 'recent':await showRecent();break;
    case 'open-pdf': await choosePdf(); break;
    case 'save-pdf': await savePdf(false); break;
    case 'print-current': await printActiveDocument(true); break;
    case 'print-pdf': await printActiveDocument(); break;
    case 'save-pdf-as': await savePdf(true); break;
    case 'page-comments': if(state.document.capabilities.annotate)await preview(el.dataset.id!); break;
    case 'read-page': {
      activeGroup=el.dataset.group!;
      rememberPageForReading(pageById(el.dataset.id!),true);
      await switchMode('view');
      break;
    }
    case 'view-mode': {
      if(state.document.mode==='edit' && selected.size===1)rememberPageForReading(pageById([...selected][0]));
      await switchMode('view');
      break;
    }
    case 'organize-pages': await switchMode('edit'); break;
    case 'open-pending': await drainActivations(); break;
    case 'edit-text': {
      const group=state.project.groups.find(g=>g.id===activeGroup);
      reader?.rememberPosition();
      const page=state.document.mode==='view'
        ? group?.pages[readerSessions.get(readerKey())?.position.page??0]
        : group?.pages.find(p=>p.id===anchor && selected.has(p.id)) ?? group?.pages.find(p=>selected.has(p.id)) ?? group?.pages[0];
      if(page)await editPageText(page);
      break;
    }
    case "insert-pages":
    case "import": {
      const group=state.project.groups.find(g=>g.id===activeGroup);
      const lastSelected=group?.pages.reduce((at,p,i)=>selected.has(p.id)?i:at,-1)??-1;
      const insert=name==="insert-pages" && group ? {groupId:group.id,at:lastSelected<0?group.pages.length:lastSelected+1} : undefined;
      const paths = await open({
        multiple: true,
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      if (paths) await importPaths(paths,insert);
      break;
    }
    case "sample":
      if(!await switchMode("edit"))break;
      await change({ op: "sample" });
      break;
    case "undo":
    case "redo":
      await change({ op: name });
      break;
    case 'move-earlier':
    case 'move-later': {
      const group=state.project.groups.find(g=>g.id===activeGroup);
      if(!group || !selected.size)break;
      const indexes=group.pages.flatMap((p,i)=>selected.has(p.id)?[i]:[]);
      if(indexes.length!==selected.size)break;
      const at=name==='move-earlier'?indexes[0]-1:indexes[indexes.length-1]+2;
      if(at>=0 && at<=group.pages.length)await change({op:'transfer',ids:[...selected],target:group.id,at,copy:false});
      break;
    }
    case "rotate-left":
    case "rotate-right":
      await change({
        op: "rotate",
        ids: [...selected],
        delta: name === "rotate-left" ? -90 : 90,
      });
      break;
    case "delete":
      await change({ op: "delete", ids: [...selected] });
      break;
    case "group":
      activeGroup = el.dataset.id!;
      state=await call({op:'active_document',groupId:activeGroup});
      if(state.document.mode==='view')render();else {selection();$(`#group-${activeGroup}`).scrollIntoView({ behavior: "smooth" });}
      break;
    case "group-export":
      await exportDialog([el.dataset.id!]);
      break;
    case "export":
      await exportDialog();
      break;
    case "split":
      await change({
        op: "split",
        group: el.dataset.group,
        at: Number(el.dataset.at),
      });
      break;
    case "remove-group":
      if (
        await confirm(
          t("ui077"),
          { title: t("ui078") },
        )
      )
        await change({ op: "remove_group", id: el.dataset.id });
      break;
    case "close-dialog":
      closeDialog();
      break;
    case "extract":
      dialog(
        t("ui079"),
        t("ui080", { p0: selected.size }),
      );
      for (const copy of [false, true])
        $(`#extract-${copy ? "copy" : "move"}`).onclick = async () => {
          closeDialog();
          await change({ op: "extract", ids: [...selected], copy });
        };
      break;
    case "transfer":
      dialog(
        t("ui081"),
        t("ui082", { p0: state.project.groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("") }),
      );
      for (const copy of [false, true])
        $(`#transfer-${copy ? "copy" : "move"}`).onclick = async () => {
          const target = $<HTMLSelectElement>("#transfer-target").value,
            at = state.project.groups.find((g) => g.id === target)!.pages
              .length;
          closeDialog();
          await change({
            op: "transfer",
            ids: [...selected],
            target,
            at,
            copy,
          });
        };
      break;
    case "range": {
      const g = state.project.groups.find((g) => g.id === activeGroup);
      if (!g) return;
      const value = await askText(t("ui083"), t("ui084", { p0: g.name }));
      if (value) {
        const ids = new Set<string>();
        for (const segment of value.split(",")) {
          const match = segment.trim().match(/^(\d+)(?:-(\d+))?$/);
          if (!match) throw Error(t("ui085"));
          const a = Number(match[1]),
            b = Number(match[2] ?? a);
          if (a < 1 || b < a || b > g.pages.length)
            throw Error(t("ui086"));
          for (let n = a; n <= b; n++) ids.add(g.pages[n - 1].id);
        }
        selected = ids;
        selection();
      }
      break;
    }
    case "save-project": {await saveWorkspace(true);break;}
    case "open-project": {
      const path = await open({
        multiple: false,
        filters: [{ name: t("ui088"), extensions: ["pdftk"] }],
      });
      if (path) {
        cache.clear();
        await change({ op: "open_project", path });
      }
      break;
    }
    case "office":
      await officeImport();
      break;
    case "help":
      dialog(
        t("ui092"),
        t("ui093", { p0: office.word ? t("ui094") : t("ui095"), p1: office.excel ? t("ui094") : t("ui095") }),
      );
      break;
  }
}
function refreshLanguage() {
  document.querySelectorAll('[data-action="recent"] span').forEach(el=>el.textContent=recentLabel('title'));
  $('.primary-toolbar .mode-strip').replaceWith(createModeStrip('toolbar'));
  const translated=document.createElement('template');translated.innerHTML=t('ui000',Object.fromEntries(Array.from({length:9},(_,i)=>['p'+i,''])));
  document.querySelector('footer > span:nth-child(2)')!.textContent=translated.content.querySelector('footer > span:nth-child(2)')!.textContent;
  document.querySelector('footer label')!.firstChild!.textContent=translated.content.querySelector('footer label')!.firstChild!.textContent;
  const labels:Record<string,string>={'open-project':t('ui001'),'save-project':t('ui002'),help:t('ui003'),settings:s('settings'),import:t('ui004'),office:t('ui005'),export:t('ui007'),cancel:t('ui008')};
  for(const [action,label] of Object.entries(labels))document.querySelectorAll<HTMLElement>(`[data-action="${action}"] span`).forEach(el=>{el.textContent=label;});
  const theme=$<HTMLSelectElement>('#theme');theme.setAttribute('aria-label',s('theme'));
  for(const option of theme.options)option.textContent=s(option.value as 'light'|'dark'|'system');
  theme.value=preferences.theme;$('.app-shell').setAttribute('data-theme',preferences.theme);
  for(const [selector,key] of [['#toggle-reader-nav','navigation'],['#focus-reading','focus'],['#app-menu summary','more']] as const){$(selector).setAttribute('aria-label',r(key));$(selector).setAttribute('title',r(key));}
  $('#toggle-reader-nav span').textContent=r('navigation');$('#focus-reading span').textContent=r('focus');
  $('#document-switch').firstChild!.textContent=r('documents');$('#reader-theme-label').firstChild!.textContent=r('theme');
  $('#exit-reading').textContent=r('exit');document.querySelectorAll<HTMLElement>('[data-action="default-viewer"] span').forEach(el=>el.textContent=r('defaultViewer'));
  render();toast(preferences.autosave?s('settingsSaved'):s('disabled'));
}
try { await initializeSettings(call,isTauri()); } catch(error) { console.error('Settings unavailable'); }
shell();
render();
if(settingsInfo?.warning)toast(s('settingsError'),true);
if (isTauri()) {
  state=await call({op:'state'});
  await getCurrentWindow().onDragDropEvent((e) => {
    if(e.payload.type==='drop'){droppedFiles.push(...e.payload.paths);void drainActivations();}
  });
  render();
  startMergeInbox({dialog,close:closeDialog,work,call,change:async request=>{if(state.document.mode==='view'&&!await switchMode('edit'))return false;return change(request);},notice:toast,busy:()=>busy});
  await listen('activation-available',()=>{void drainActivations();});
  await listen<{ message: string; percent: number }>("job-progress", (e) => {
    $("#busy-message").textContent = e.payload.message;
    $<HTMLProgressElement>("#progress").value = e.payload.percent;
  });
  await listen<string>("recovery-warning", (e) =>
    toast(t("ui096", { p0: e.payload }), true),
  );
  await getCurrentWindow().onCloseRequested(async (e) => {
    if (busy||documentWorkflowDepth||nativeDialogDepth||(textPage&&!pendingTextCommit)) {
      e.preventDefault();
      toast(t("ui097"), true);
      return;
    }
    e.preventDefault();
    await flushReading();
    if(pendingTextCommit && !await pendingTextCommit())return;
    if(!state.workspaceDirty || await resolveAllFileTabs())await getCurrentWindow().destroy();

  });
  try {
    office = await call({ op: "detect" });
    const button = document.querySelector<HTMLButtonElement>(
      '[data-action="office"]',
    )!;
    button.disabled = !office.word && !office.excel;
    button.title = `Word ${office.word ? t("ui094") : t("ui095")} / Excel ${office.excel ? t("ui094") : t("ui095")}`;
    if (await call<boolean>({ op: "recovery_exists" })) {
      dialog(
        t("ui101"),
        t("ui102"),
      );
      $("#recover-project").onclick = async () => {
        if (await change({ op: "recover" })) {closeDialog();void drainActivations();}
      };
      $("#discard-recovery").onclick = async () => {
        await call({ op: "discard_recovery" });
        closeDialog();void drainActivations();
      };
    } else {await drainActivations();}
  } catch (err) {
    toast(String(err), true);
  }
} else {
  toast(
    t("ui103"),
  );
}

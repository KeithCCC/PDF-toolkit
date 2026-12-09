import {contextKey,openContextMenu} from './context-menu';
import {f} from './feature-text';

import {manageHighlight,selectionHighlights,type HighlightActions} from './reader-highlights';

export type SelectedText={source:string;objectText:string;start:number;end:number};
type Point={x:number;y:number};
const layerAt=(node:Node)=>(node instanceof Element?node:node.parentElement)?.closest<HTMLElement>('.reader-page-content');

function editTarget(range:Range,layer:HTMLElement):SelectedText|undefined {
  if(layerAt(range.endContainer)!==layer)return;
  let source:string|undefined, start=0,end=0;
  const textBySource=new Map<string,string>();
  // PDFium may insert whitespace between glyphs and line breaks for wrapped
  // boxes. Only characters owned by the selected PDF object define offsets.
  for(const child of layer.childNodes){
    const textNode=child instanceof Text?child:child.firstChild;
    if(!(textNode instanceof Text))continue;
    const value=textNode.data;
    const key=child instanceof HTMLElement?child.dataset.textSource:undefined;
    const previous=key?textBySource.get(key)??'':'';
    if(key)textBySource.set(key,previous+value);
    if(!range.intersectsNode(textNode))continue;
    const from=textNode===range.startContainer?range.startOffset:0;
    const to=textNode===range.endContainer?range.endOffset:value.length;
    if(from===to)continue;
    if(!key){
      if(child instanceof Text && !value.trim())continue;
      return;
    }
    if(source && source!==key)return;
    if(!source)start=previous.length+from;
    source=key;
    end=previous.length+to;
  }
  return source?{source,objectText:textBySource.get(source)!,start,end}:undefined;
}

function plainText(range:Range) {
  const fragment=range.cloneContents();
  fragment.querySelectorAll('figcaption,button').forEach(el=>el.remove());
  return fragment.textContent??'';
}

export function bindReaderSelection(scroll:HTMLElement,canCopy:boolean,
  edit:((index:number,target:SelectedText)=>void)|undefined,onError:(error:unknown)=>void, highlights?:HighlightActions) {
  const listeners=new AbortController();
  const options={signal:listeners.signal};
  let displayed:Range|undefined;
  let dismiss:(()=>void)|undefined;
  function selectionRange(){
    const selection=window.getSelection();
    if(!canCopy || !selection?.rangeCount || selection.isCollapsed)return;
    const range=selection.getRangeAt(0);
    if([range.startContainer,range.endContainer].every(node=>scroll.contains(node) && layerAt(node)))return range;
  }

  function show(focus:boolean,at?:Point){
    const range=selectionRange();
    if(!range)return false;
    const text=plainText(range);
    if(!text.trim())return false;
    const selected=range.cloneRange();
    const rects=range.getClientRects();
    const anchor=at?new DOMRect(at.x,at.y,0,0):rects[rects.length-1]??range.getBoundingClientRect();
    const commands=[{id:'copy-text',label:f('copyText'),run:()=>{
      const selection=window.getSelection();
      if(selection && scroll.contains(selected.commonAncestorContainer)){
        selection.removeAllRanges();
        selection.addRange(selected);
        if(document.execCommand('copy'))return;
      }
      if(navigator.clipboard)void navigator.clipboard.writeText(text).catch(onError);
      else onError(f('copyFailed'));
    }}];
    const layer=layerAt(range.startContainer)!;
    if(highlights){
      const selections=selectionHighlights(scroll,selected);
      if(selections.length)commands.push({id:'highlight-selection',label:f('highlight'),run:()=>highlights.add(selections)});
    }
    const target=edit && editTarget(range,layer);
    const index=Number(layer.closest<HTMLElement>('.reader-paper')?.dataset.readerPage);
    if(edit && target && Number.isInteger(index))commands.push({
      id:'edit-selection',label:f('editSelection'),run:()=>edit(index,target),
    });
    dismiss=openContextMenu({trigger:scroll,label:f('textActions'),anchor,commands,compact:true,focus});
    displayed=selected;
    return true;
  }

  if(highlights)scroll.addEventListener('click',event=>manageHighlight(scroll,event,highlights),options);
  scroll.addEventListener('pointerup',e=>{
    if(e.button===0)show(false,{x:e.clientX,y:e.clientY});
  },options);
  scroll.addEventListener('contextmenu',e=>{
    const range=selectionRange();
    if(!range)return;
    const keyboard=e.button!==2;
    if(!keyboard && !Array.from(range.getClientRects()).some(b=>
      e.clientX>=b.left && e.clientX<=b.right && e.clientY>=b.top && e.clientY<=b.bottom))return;
    if(show(true,keyboard?undefined:{x:e.clientX,y:e.clientY}))e.preventDefault();
  },options);
  scroll.addEventListener('keydown',e=>{
    if(contextKey(e) && show(true)){e.preventDefault();e.stopPropagation();}
  },options);
  scroll.addEventListener('keyup',e=>{
    if(e.shiftKey && e.key.startsWith('Arrow'))show(false);
  },options);
  document.addEventListener('selectionchange',()=>{
    if(!displayed)return;
    const range=selectionRange();
    if(!range || range.compareBoundaryPoints(Range.START_TO_START,displayed) ||
        range.compareBoundaryPoints(Range.END_TO_END,displayed)){
      dismiss?.();displayed=undefined;
    }
  },options);
  scroll.addEventListener('copy',e=>{
    if(!canCopy){e.preventDefault();return;}
    const selection=window.getSelection();
    if(!selection?.rangeCount || selection.isCollapsed || !e.clipboardData)return;
    e.clipboardData.setData('text/plain',plainText(selection.getRangeAt(0)));e.preventDefault();
  },options);
  return ()=>{listeners.abort();dismiss?.();};
}

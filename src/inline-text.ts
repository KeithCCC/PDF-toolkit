/// <reference lib="es2022.intl" />
import {localFraction} from './document';
import type { TextBox } from './text-editor';

type TextLine = {text:string; start:number; x:number; baseline:number; advances:number[]};
type PageSize = {width:number; height:number};
type Geometry = Pick<TextBox,'x'|'y'|'width'|'height'>;

const ns = 'http://www.w3.org/2000/svg';
function svgElement<K extends keyof SVGElementTagNameMap>(tag:K, attributes:Record<string,string|number>) {
  const node = document.createElementNS(ns, tag);
  for (const [key,value] of Object.entries(attributes)) node.setAttribute(key,String(value));
  return node;
}

function fontFamily(family:string) {
  switch(family) {
    case 'noto-sans-jp': return '"Koharu Noto", sans-serif';
    case 'Helvetica': return 'Arial, sans-serif';
    case 'Times': return '"Times New Roman", serif';
    case 'Courier': return '"Courier New", monospace';
    default: return JSON.stringify(family);
  }
}

// Keep the native editing control alive across repaint, property changes and IME composition.
export function mountInlineText(
  surface:HTMLElement, page:PageSize, rotation:()=>number, read:()=>TextBox|null,
  layout:(box:TextBox)=>Promise<TextLine[]>, setGeometry:(geometry:Geometry)=>void,
) {
  const frame = surface.querySelector<HTMLElement>('.inline-frame')!;
  const input = frame.querySelector('textarea')!;
  const proof = frame.querySelector('svg')!;
  const ruler = document.createElement('canvas').getContext('2d')!;
  const error = document.querySelector<HTMLElement>('#text-layout-note')!;
  let timer = 0, version = 0, waiting = false, composing = false, disposed = false;
  let requested = '', lines:TextLine[] = [];
  let current:TextBox|null = null;
  let caretRow:{index:number;offset:number}|null=null;
  let initialClick:{x:number;y:number;offset:number}|null = null;
  const listeners = new AbortController();
  const options = {signal:listeners.signal};

  function paint() {
    const b = current;
    const projected = !!b && lines.length > 0 && !composing;
    frame.classList.toggle('projected',projected);
    proof.replaceChildren();
    if(!projected || !b)return;
    const focused = document.activeElement === input;
    const start = input.selectionStart, end = input.selectionEnd;
    for(const [index,line] of lines.entries()){
      const chars = [...line.text];
      let offset = line.start;
      const stops = [offset, ...chars.map(ch => offset += ch.length)];
      const x = line.advances.map(a=>line.x + a);
      const lo = stops.findIndex(s=>s>=start), hi = stops.findIndex(s=>s>=end);
      if(focused && end>start && end>line.start && start<offset){
        const left = lo<0?0:lo, right = hi<0?chars.length:hi;
        proof.append(svgElement('rect',{x:x[left],y:line.baseline-b.style.font_size,
          width:x[right]-x[left],height:b.style.font_size*1.35,fill:'#408afa',opacity:.38}));
      }
      const text = svgElement('text',{x:x.slice(0,-1).join(' ') || line.x,y:line.baseline,fill:b.style.color});
      text.textContent = line.text;
      proof.append(text);
      if(b.style.underline && chars.length){
        const y = line.baseline + b.style.font_size*.12;
        proof.append(svgElement('line',{x1:line.x,x2:x[chars.length],y1:y,y2:y,stroke:b.style.color,
          'stroke-width':Math.max(.5,b.style.font_size/18)}));
      }
      const caretOnRow=caretRow?.offset===start?caretRow.index===index:lines[index+1]?.start!==start;
      if(focused && start===end && lo>=0 && stops[lo]===start && caretOnRow){
        const caret = svgElement('line',{x1:x[lo],x2:x[lo],y1:line.baseline-b.style.font_size,y2:line.baseline+1,
          stroke:b.style.color,'vector-effect':'non-scaling-stroke'});
        caret.classList.add('inline-caret');
        proof.append(caret);
      }
    }
  }

  async function measure() {
    if(waiting || composing || disposed || !current || !requested)return;
    waiting = true;
    const stamp = version, box = current;
    try {
      const next = await layout(box);
      if(stamp === version && !disposed && !composing){
        lines = next;
        if(initialClick && input.selectionStart===initialClick.offset && input.selectionEnd===initialClick.offset){
          const offset=hit(initialClick,lines);
          input.setSelectionRange(offset,offset);
        }
        initialClick=null;
        error.textContent = '';
        paint();
      }
    } catch(e) {
      if(stamp === version && !disposed)error.textContent = e instanceof Error ? e.message : String(e);
    } finally {
      waiting = false;
      if(stamp !== version && !disposed && !composing && current && requested)schedule();
    }
  }
  function schedule() {
    clearTimeout(timer);
    timer = window.setTimeout(()=>void measure(),60);
  }
  function update() {
    const b = read();
    current = b;
    frame.hidden = !b;
    if(!b){
      initialClick=null; caretRow=null; version++; requested=''; lines=[]; clearTimeout(timer); error.textContent=''; paint(); return;
    }
    const scale = surface.clientWidth/page.width, s = b.style;
    frame.style.left = b.x/page.width*100+'%';
    frame.style.top = b.y/page.height*100+'%';
    frame.style.width = Math.max(0,b.width)/page.width*100+'%';
    frame.style.height = Math.max(0,b.height)/page.height*100+'%';
    const family = fontFamily(s.font_family);
    const weight = s.bold?'bold':'normal', style = s.italic?'italic':'normal';
    const pixels = s.font_size*scale;
    Object.assign(input.style,{fontFamily:family,fontWeight:weight,fontStyle:style,fontSize:pixels+'px',
      color:s.color,caretColor:s.color,textAlign:s.alignment,textDecoration:s.underline?'underline':'none'});
    // Match the PDF's first baseline (one em below the box top) during native typing.
    ruler.font = style+' '+weight+' '+pixels+'px '+family;
    const m = ruler.measureText('M');
    const first = (pixels*1.35 - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent)/2 + m.fontBoundingBoxAscent;
    input.style.top = (pixels-first)+'px';
    proof.setAttribute('viewBox',[0,0,Math.max(.1,b.width),Math.max(.1,b.height)].join(' '));
    proof.style.fontFamily=family; proof.style.fontWeight=weight; proof.style.fontStyle=style;
    proof.style.fontSize=s.font_size+'px';
    const key = JSON.stringify([b.id,b.text,b.x,b.y,b.width,b.height,s]);
    if(requested !== key){
      initialClick=null; caretRow=null; version++; requested=key; lines=[]; error.textContent=''; paint();
      if(!composing && b.text)schedule();
    }
  }
  const observer = new ResizeObserver(update);
  observer.observe(surface);
  document.fonts.addEventListener('loadingdone',update,options);
  input.addEventListener('input',update,options);
  input.addEventListener('compositionstart',()=>{composing=true;version++;lines=[];paint();},options);
  input.addEventListener('compositionend',()=>{composing=false;requested='';update();},options);
  input.addEventListener('focus',paint,options);
  input.addEventListener('blur',paint,options);
  document.addEventListener('selectionchange',()=>{if(document.activeElement===input && lines.length)paint();},options);

  function framePoint(x:number,y:number) {
    const p=localFraction({x,y},frame.getBoundingClientRect(),rotation());
    return {x:p.x*current!.width,y:p.y*current!.height};
  }
  function hit(point:{x:number;y:number},visual:TextLine[]) {
    const b=current!;
    const row=Math.max(0,Math.min(visual.length-1,Math.floor(point.y/(b.style.font_size*1.35))));
    const line=visual[row], pos=point.x-line.x;
    let offset=line.start, i=0;
    for(const ch of line.text){
      if(pos < (line.advances[i]+line.advances[i+1])/2)break;
      offset+=ch.length; i++;
    }
    caretRow={index:row,offset};
    return offset;
  }
  function estimateLines(b:TextBox) {
    const style=getComputedStyle(input), scale=surface.clientWidth/page.width;
    ruler.font=style.fontStyle+' '+style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
    const estimated:TextLine[]=[];
    let offset=0;
    const row=():TextLine=>({text:'',start:offset,x:0,baseline:0,advances:[0]});
    let line=row();
    function finish(){
      const space=b.width-line.advances[line.advances.length-1];
      line.x=b.style.alignment==='center'?space/2:b.style.alignment==='right'?space:0;
      estimated.push(line);
    }
    const widths=new Map<string,number>();
    for(const ch of b.text){
      if(ch==='\n'){finish();offset++;line=row();continue;}
      const width=widths.get(ch)??ruler.measureText(ch).width/scale;
      widths.set(ch,width);
      if(line.text && line.advances[line.advances.length-1]+width>b.width){finish();line=row();}
      line.text+=ch;line.advances.push(line.advances[line.advances.length-1]+width);
      offset+=ch.length;
    }
    finish();
    return estimated;
  }
  function coversText(x:number,y:number) {
    if(!current)return false;
    const {x:px,y:py}=framePoint(x,y);
    return (lines.length?lines:estimateLines(current)).some(line=>line.text &&
      py>=line.baseline-current!.style.font_size && py<line.baseline+current!.style.font_size*.35 &&
      px>=line.x && px<=line.x+line.advances[line.advances.length-1]);
  }
  function placeCaret(x:number,y:number) {
    if(!current)return;
    const point=framePoint(x,y);
    const pos=hit(point,lines.length?lines:estimateLines(current));
    input.setSelectionRange(pos,pos);
    initialClick=lines.length?null:{...point,offset:pos};
  }
  function selectRange(anchor:number,end:number) {
    input.setSelectionRange(Math.min(anchor,end),Math.max(anchor,end),end<anchor?'backward':'forward');
    paint();
  }
  const words = new Intl.Segmenter(undefined,{granularity:'word'});
  let lastPress={time:-Infinity,x:0,y:0,count:0};
  let verticalX:number|null=null;
  input.addEventListener('pointerdown',e=>{
    if(!lines.length || composing || e.button!==0 || !e.isPrimary)return;
    const visual=lines;
    e.preventDefault(); initialClick=null; verticalX=null;
    const point=hit(framePoint(e.clientX,e.clientY),visual);
    const anchor=e.shiftKey?(input.selectionDirection==='backward'?input.selectionEnd:input.selectionStart):point;
    input.focus({preventScroll:true});
    const repeat=e.timeStamp-lastPress.time<450 && Math.hypot(e.clientX-lastPress.x,e.clientY-lastPress.y)<4;
    lastPress={time:e.timeStamp,x:e.clientX,y:e.clientY,count:repeat?lastPress.count%3+1:1};
    if(lastPress.count===2){
      const word=words.segment(input.value).containing(Math.min(point,Math.max(0,input.value.length-1)));
      if(word)selectRange(word.index,word.index+word.segment.length);
    }else if(lastPress.count===3){
      const line=[...visual].reverse().find(l=>l.start<=point)!;
      selectRange(line.start,line.start+line.text.length);
    }else selectRange(anchor,point);
    input.setPointerCapture(e.pointerId);
    input.onpointermove=ev=>{
      if(ev.buttons && (ev.clientX!==e.clientX || ev.clientY!==e.clientY))
        selectRange(anchor,hit(framePoint(ev.clientX,ev.clientY),visual));
    };
    input.onlostpointercapture=()=>{input.onpointermove=null;};
  },options);
  input.addEventListener('keydown',e=>{
    const vertical=e.key==='ArrowDown' || e.key==='ArrowUp';
    if(!vertical)verticalX=null;
    if(!vertical && e.key!=='Home' && e.key!=='End')caretRow=null;
    if(!lines.length || composing || e.isComposing || e.keyCode===229 || e.ctrlKey || e.altKey || e.metaKey ||
       !(vertical || e.key==='Home' || e.key==='End'))return;
    const backward=input.selectionDirection==='backward';
    const head=backward?input.selectionStart:input.selectionEnd;
    const row=caretRow?.offset===head?caretRow.index:lines.findIndex((l,i)=>head>=l.start && (!lines[i+1] || head<lines[i+1].start));
    if(row<0)return;
    const line=lines[row];
    let destinationRow=row;
    let dest=e.key==='Home'?line.start:line.start+line.text.length;
    if(vertical){
      const index=[...input.value.slice(line.start,head)].length;
      verticalX??=line.x+line.advances[Math.min(index,line.advances.length-1)];
      const nextRow=row+(e.key==='ArrowDown'?1:-1);
      const next=lines[nextRow];
      if(next)destinationRow=nextRow;
      if(!next)dest=e.key==='ArrowDown'?input.value.length:0;
      else{
        dest=next.start;
        for(const [i,ch] of [...next.text].entries()){
          if(verticalX<next.x+(next.advances[i]+next.advances[i+1])/2)break;
          dest+=ch.length;
        }
      }
    }
    e.preventDefault(); initialClick=null; caretRow={index:destinationRow,offset:dest};
    selectRange(e.shiftKey?(backward?input.selectionEnd:input.selectionStart):dest,dest);
  },options);

  frame.addEventListener('pointerdown',e=>{
    if(e.target===input || e.button!==0 || !current || composing || input.readOnly)return;
    e.preventDefault();
    const handle=e.target as HTMLElement, resize=handle.classList.contains('inline-resize');
    const b=current, r=surface.getBoundingClientRect();
    const start=localFraction({x:e.clientX,y:e.clientY},r,rotation());
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove=ev=>{
      const point=localFraction({x:ev.clientX,y:ev.clientY},r,rotation());
      const dx=(point.x-start.x)*page.width, dy=(point.y-start.y)*page.height;
      setGeometry(resize?{...b,width:Math.max(10,Math.min(page.width-b.x,b.width+dx)),height:Math.max(10,Math.min(page.height-b.y,b.height+dy))}
        :{...b,x:Math.max(0,Math.min(page.width-b.width,b.x+dx)),y:Math.max(0,Math.min(page.height-b.height,b.y+dy))});
      update();
    };
    handle.onlostpointercapture=()=>{handle.onpointermove=null;};
  },options);
  return {update,placeCaret,coversText,dispose(){disposed=true;version++;clearTimeout(timer);observer.disconnect();listeners.abort();}};
}

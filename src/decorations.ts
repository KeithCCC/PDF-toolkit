import { t } from "./i18n/index.ts";
export type Decorations = {
  numbering: { enabled:boolean; start:number; skip_first:boolean; page_ids:string[]|null; format:string; position:string; margin:number; size:number; color:string };
  watermark: { enabled:boolean; text:string; page_ids:string[]|null; position:string; size:number; color:string; transparency:number; angle:number };
};
export const defaultDecorations = ():Decorations => ({numbering:{enabled:false,start:1,skip_first:false,page_ids:null,format:'plain',position:'bottom_center',margin:24,size:12,color:'#202020'},watermark:{enabled:false,text:t("ui121"),page_ids:null,position:'center',size:48,color:'#808080',transparency:70,angle:45}});
const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const positions=()=>[['top_left',t("ui122")],['top_center',t("ui123")],['top_right',t("ui124")],['bottom_left',t("ui125")],['bottom_center',t("ui126")],['bottom_right',t("ui127")]];
const select=(id:string,value:string,options:string[][])=>`<select id="${id}">${options.map(([v,l])=>`<option value="${v}" ${v===value?'selected':''}>${l}</option>`).join('')}</select>`;
export function decorationFields(settings:Decorations, selectedIds:string[]) {
  const n=settings.numbering,w=settings.watermark;
  const range=(id:string,ids:string[]|null)=>t("ui128", { p0: select(id,ids===null?'all':'custom',[['all',t("ui129")],['custom',t("ui130")],['selected',t("ui131", { p0: selectedIds.length })]]) });
  return t("ui132", { p0: n.enabled?'checked':'', p1: n.start, p2: select('number-format',n.format,[['plain','1'],['fraction','1 / 12'],['page_of','Page 1 of 12']]), p3: select('number-position',n.position,positions()), p4: n.margin, p5: n.size, p6: esc(n.color), p7: n.skip_first?'checked':'', p8: range('number-range',n.page_ids), p9: w.enabled?'checked':'', p10: esc(w.text), p11: select('watermark-position',w.position,[['center',t("ui133")],...positions()]), p12: w.size, p13: esc(w.color), p14: w.transparency, p15: w.angle, p16: range('watermark-range',w.page_ids) });
}
export function readDecorationFields(previous:Decorations,selectedIds:string[]):Decorations {
  const input=(id:string)=>document.getElementById(id) as HTMLInputElement;
  const number=(id:string)=>{const field=input(id);if(!field.checkValidity() || !field.value.trim() || !Number.isFinite(Number(field.value)))throw Error(t("ui134"));return Number(field.value)};
  const range=(id:string,old:string[]|null)=>{
    const value=input(id).value;
    if(value==='selected' && !selectedIds.length)throw Error(t("ui135"));
    return value==='all'?null:value==='selected'?[...selectedIds]:old;
  };
  return {numbering:{enabled:input('number-enabled').checked,start:number('number-start'),skip_first:input('number-skip').checked,page_ids:range('number-range',previous.numbering.page_ids),format:input('number-format').value,position:input('number-position').value,margin:number('number-margin'),size:number('number-size'),color:input('number-color').value},watermark:{enabled:input('watermark-enabled').checked,text:input('watermark-text').value,page_ids:range('watermark-range',previous.watermark.page_ids),position:input('watermark-position').value,size:number('watermark-size'),color:input('watermark-color').value,transparency:number('watermark-transparency'),angle:number('watermark-angle')}};
}

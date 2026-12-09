import {rotateFraction,type ViewerPosition} from './document';
import {getLocale} from './i18n/index';

const ja={
  title:'最近開いたPDF', empty:'履歴はありません。', remove:'履歴から削除', clear:'履歴をすべて消去',
  record:'このPCに最近開いたPDFと読書位置を記録する', off:'記録はオフです。', note:'記録をオフにすると、保存済みの履歴も消去されます。',
  confirm:'保存済みの読書位置と履歴をすべて消去しますか？',
};
const en: Record<keyof typeof ja,string>={
  title:'Recent PDFs',empty:'No recent PDFs.',remove:'Remove from history',clear:'Clear all history',
  record:'Remember recent PDFs and reading positions on this PC',off:'History is off.',note:'Turning history off also clears saved history.',
  confirm:'Clear all recent PDFs and their saved reading positions?',
};
export const recentLabel=(key:keyof typeof ja)=>(getLocale()==='ja'?ja:en)[key];
export type BookMark={id:string;position:ViewerPosition|null};
export type RecentList={enabled:boolean;entries:{id:string;path:string}[]};
type Call=(request:object)=>Promise<unknown>;

export function readingHistory(call:Call, onError:(error:unknown)=>void){
  const marks=new Map<string,string>();
  const pending=new Map<string,object>();
  let timer:ReturnType<typeof setTimeout>|undefined;
  let writes=Promise.resolve();
  const flush=()=>{
    clearTimeout(timer);timer=undefined;
    const batch=[...pending.values()];pending.clear();
    writes=writes.then(async()=>{for(const request of batch)await call(request).catch(onError);});
    return writes;
  };
  return {
    bind(key:string,mark:BookMark|null|undefined){if(mark)marks.set(key,mark.id);else marks.delete(key);},
    forgetTab(tabId:string){for(const key of marks.keys())if(JSON.parse(key)[0]===tabId){marks.delete(key);pending.delete(key);}},
    observe(key:string,position:ViewerPosition){
      const id=marks.get(key);
      if(!id)return;
      const [tabId,groupId]=JSON.parse(key);
      const a=position.anchor;
      const point=a&&rotateFraction({x:a.fx,y:a.fy},-(position.viewRotations?.get(a.pageId??'')??0));
      const anchor=a&&point?{index:a.index,fx:point.x,fy:point.y}:null;
      pending.set(key,{op:'recent_position',id,tabId,groupId,position:{page:position.page,fit:position.fit,zoom:position.zoom,anchor}});
      if(timer===undefined)timer=setTimeout(flush,850);
    },
    flush,
  };
}

export function renderRecent(host:HTMLElement,list:RecentList,open:(id:string)=>void,remove:(id:string)=>void){
  host.replaceChildren();
  if(!list.entries.length){const p=document.createElement('p');p.textContent=recentLabel(list.enabled?'empty':'off');host.append(p);return;}
  for(const entry of list.entries){
    const row=document.createElement('div');row.className='recent-row';
    const button=document.createElement('button');button.type='button';
    const path=entry.path.replace(/^\\\\\?\\UNC\\/i,'\\\\').replace(/^\\\\\?\\/,'');
    const name=document.createElement('strong');name.textContent=path.split(/[\\/]/).pop()??path;
    const detail=document.createElement('small');detail.textContent=path;
    button.append(name,detail);button.title=path;button.onclick=()=>open(entry.id);
    const forget=document.createElement('button');forget.type='button';forget.textContent=recentLabel('remove');forget.onclick=()=>remove(entry.id);
    row.append(button,forget);host.append(row);
  }
}

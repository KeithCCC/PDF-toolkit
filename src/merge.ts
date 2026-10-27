import { t } from "./i18n/index.ts";
import { invoke } from '@tauri-apps/api/core';
type Request={id:string;paths:string[]};
type Row={path:string;pages:number|null;error:string|null};
type Host={dialog:(title:string,body:string,wide?:boolean)=>HTMLDialogElement;close:()=>void;work:<T>(message:string,fn:()=>Promise<T>)=>Promise<T>;call:<T>(request:object)=>Promise<T>;change:(request:object)=>Promise<boolean>;notice:(message:string,error?:boolean)=>void;busy:()=>boolean};
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function startMergeInbox(host:Host) {
  const button=document.querySelector<HTMLButtonElement>('[data-action="merge-inbox"]')!;
  let requests:Request[]=[];let polling=false;
  const poll=async()=>{
    if(polling)return;polling=true;
    try {
      const inbox=await invoke<{requests:Request[];errors:string[]}>('merge_inbox');requests=inbox.requests;
      button.textContent=t("ui136", { p0: requests.length });button.disabled=!requests.length;
      for(const error of inbox.errors)host.notice(error,true);
    }catch(error){button.title=String(error);}finally{polling=false;}
  };
  button.onclick=()=>{
    if(host.busy() || !requests.length)return;
    const request=requests[0];let order=[...request.paths];let rows:Row[]=[];
    const passwords:Record<string,string>={};const included=new Set(order);
    const d=host.dialog(t("ui137"),t("ui138", { p0: requests.length }),true);
    d.addEventListener('close',()=>{for(const key of Object.keys(passwords))delete passwords[key];},{once:true});
    const render=()=>{
      const container=d.querySelector<HTMLElement>('#merge-files')!;
      container.innerHTML=order.map((path,index)=>{
        const row=rows.find(r=>r.path===path);
        return t("ui139", { p0: index, p1: index, p2: included.has(path)?'checked':'', p3: index+1, p4: esc(path), p5: row?row.error?t("ui140", { p0: esc(row.error) }):t("ui141", { p0: row.pages }):t("ui142"), p6: index, p7: index, p8: index+1, p9: index, p10: index===0?'disabled':'', p11: index+1, p12: index, p13: index===order.length-1?'disabled':'', p14: index+1 });
      }).join('');
      const ready=()=>{(d.querySelector('#merge-accept') as HTMLButtonElement).disabled=included.size<2 || [...included].some(path=>!rows.some(r=>r.path===path && !r.error));};
      container.querySelectorAll<HTMLInputElement>('[data-password]').forEach(input=>{
        const path=order[Number(input.dataset.password)];input.value=passwords[path]??'';
        input.oninput=()=>{passwords[path]=input.value;rows=rows.filter(r=>r.path!==path);ready();};
      });
      container.querySelectorAll<HTMLInputElement>('[data-include]').forEach(input=>input.onchange=()=>{const path=order[Number(input.dataset.include)];input.checked?included.add(path):included.delete(path);ready();});
      const move=(from:number,to:number)=>{const [path]=order.splice(from,1);order.splice(to,0,path);render();};
      container.querySelectorAll<HTMLButtonElement>('[data-up]').forEach(b=>b.onclick=()=>move(Number(b.dataset.up),Number(b.dataset.up)-1));
      container.querySelectorAll<HTMLButtonElement>('[data-down]').forEach(b=>b.onclick=()=>move(Number(b.dataset.down),Number(b.dataset.down)+1));
      container.querySelectorAll<HTMLButtonElement>('[data-drag]').forEach(handle=>{
        handle.onpointerdown=event=>{event.preventDefault();handle.setPointerCapture(event.pointerId);};
        handle.onpointerup=event=>{
          const target=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-index]');
          if(target && container.contains(target)) move(Number(handle.dataset.drag),Number(target.dataset.index));
        };
      });ready();
    };
    d.querySelector<HTMLButtonElement>('#merge-inspect')!.onclick=async()=>{
      try {rows=await host.work(t("ui143"),()=>host.call<Row[]>({op:'merge_inspect',id:request.id,passwords}));if(d.open)render();}catch(error){host.notice(String(error),true);}
    };
    d.querySelector<HTMLButtonElement>('#merge-accept')!.onclick=async()=>{
      if(await host.change({op:'merge_accept',id:request.id,paths:order.filter(p=>included.has(p)),passwords,allowExcluded:included.size!==order.length})){host.close();await poll();}
    };
    d.querySelector<HTMLButtonElement>('#merge-dismiss')!.onclick=async()=>{try{await host.call({op:'merge_dismiss',id:request.id});host.close();await poll();}catch(error){host.notice(String(error),true);}};
    render();
  };
  void poll();window.setInterval(()=>void poll(),2000);
}

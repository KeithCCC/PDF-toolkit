// Run only against the separately identified .verification debug application.
import {mkdirSync,writeFileSync,statSync,copyFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root='C:/Development/projects/PDF-toolkit/output/verification/merge';
mkdirSync(root,{recursive:true});
let pages=[];
for(let attempt=0;attempt<100;attempt++) {
  try { pages=await(await fetch('http://127.0.0.1:9223/json/list')).json(); if(pages.some(p=>p.type==='page'))break; } catch {}
  await new Promise(r=>setTimeout(r,100));
}
const target=pages.find(p=>p.type==='page');
const ws=new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
let id=0; const pending=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data); if(pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}};
const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const run=async request=>{for(let n=0;n<200;n++){try{return await evaluate(`window.__TAURI_INTERNALS__.invoke('dispatch',{request:${JSON.stringify(request)}})`);}catch(e){if(!String(e).includes('別の処理が実行中'))throw e;await new Promise(r=>setTimeout(r,100));}}throw Error('IPC busy timeout');};
const assert=(c,m)=>{if(!c)throw Error(m);};
const waitFor=async expression=>{for(let n=0;n<400;n++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timeout '+expression);};
const {randomUUID}=await import('node:crypto');
const {spawn}=await import('node:child_process');
const {join}=await import('node:path');
const {existsSync}=await import('node:fs');
const spool=join(process.env.LOCALAPPDATA,'PDFToolkit','merge-requests');mkdirSync(spool,{recursive:true});
const exe='C:/Development/projects/PDF-toolkit/target/debug/pdf-toolkit.exe';
const launch=id=>new Promise((resolve,reject)=>{const child=spawn(exe,['--merge-request',id],{windowsHide:true,stdio:'ignore'});child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(Error('Secondary launch '+code)));});
const inbox=()=>evaluate("window.__TAURI_INTERNALS__.invoke('merge_inbox')");
const sendRequest=async paths=>{const id=randomUUID();writeFileSync(join(spool,id+'.json'),JSON.stringify({id,paths}));await launch(id);return id;};
try {
  assert(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')")==='lab.dailyai.pdf-toolkit.verification','test identity');
  await evaluate('document.querySelector("#dialog").close()');
  const paths=Array.from({length:100},(_,i)=>root+'/選択 '+(i+1)+'.pdf');
  const id=await sendRequest(paths);
  await waitFor('!document.querySelector("[data-action=merge-inbox]").disabled');
  // Select only this test's request without changing project data.
  let queue=await inbox();for(const r of queue.requests)if(r.id!==id && r.paths.every(p=>p.includes('output') && p.includes('verification')))await run({op:'merge_dismiss',id:r.id});
  await new Promise(r=>setTimeout(r,2100));
  await evaluate('document.querySelector("[data-action=merge-inbox]").click()');
  await waitFor('!!document.querySelector("#merge-inspect")');
  const accessible=await evaluate(`(()=>{document.querySelector('#merge-inspect').click();document.querySelector('#merge-inspect').click();return !document.querySelector('#busy').hidden && document.querySelector('#busy').closest('dialog')?.open && !!document.querySelector('#busy [data-action=cancel]');})()`);
  assert(accessible,'Progress and cancel are in active modal; duplicate invocation keeps busy');
  await evaluate('document.querySelector("#busy [data-action=cancel]").click()');
  await waitFor('document.querySelector("#busy").hidden');
  assert((await inbox()).requests.some(r=>r.id===id),'Cancelled inspection remains pending');
  await run({op:'merge_dismiss',id});
  await evaluate('document.querySelector("#dialog").close()');
  let state=await run({op:'state'});for(const g of state.project.groups)await run({op:'remove_group',id:g.id});
  state=await run({op:'sample'});state=await run({op:'sample'});
  const [a,b]=state.project.groups;
  await run({op:'rename',id:b.id,name:'Second'});
  await run({op:'set_decorations',groups:[a.id],settings:{numbering:{enabled:true,page_ids:[a.pages[0].id]}}});
  await run({op:'set_decorations',groups:[b.id],settings:{watermark:{enabled:true,text:'別の設定',page_ids:[b.pages[1].id]}}});
  state=await run({op:'state'});const before=state.project.groups.map(g=>g.pdf_settings.decorations);
  state=await run({op:'set_output_settings',groups:[a.id,b.id],settings:{mode:'off',protect:false},preserveDecorations:true});
  assert(JSON.stringify(before)===JSON.stringify(state.project.groups.map(g=>g.pdf_settings.decorations)),'Mixed group decorations retained');
  console.log('PASS: modal cancellation accessible, duplicate UI action guarded, mixed-group decoration settings retained');
}finally {ws.close();}

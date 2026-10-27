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
  await waitFor('!!window.__TAURI_INTERNALS__ && document.querySelector("#busy").hidden');
  assert(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')")==='lab.dailyai.pdf-toolkit.verification','test identity');
  await evaluate('document.querySelector("#dialog").close()');
  const initial=await run({op:'state'});
  const source='C:/Development/projects/PDF-toolkit/output/verification/decorations.pdf';
  const first=root+'/日本語 file2.pdf', second=root+'/日本語 file10.pdf', missing=root+'/missing.pdf';
  copyFileSync(source,first);copyFileSync(source,second);
  const id=await sendRequest([second,first]);await launch(id);
  let q=await inbox();assert(q.requests.filter(r=>r.id===id).length===1,'Duplicate delivery');
  assert(q.requests.find(r=>r.id===id).paths[0]===first,'Natural order');
  const bad=await sendRequest([first,missing]);
  q=await inbox();assert(q.requests.some(r=>r.id===id)&&q.requests.some(r=>r.id===bad),'Separate requests');
  const rows=await run({op:'merge_inspect',id:bad});assert(rows.some(r=>r.error),'Per-file missing error');
  let rejected=false;try{await run({op:'merge_accept',id:bad,paths:[first,missing]});}catch{rejected=true;}
  assert(rejected,'Missing input rejects whole merge');
  assert(JSON.stringify((await run({op:'state'})).project)===JSON.stringify(initial.project),'Existing work unchanged after failed merge');
  const merged=await run({op:'merge_accept',id,paths:[second,first]});
  assert(merged.project.groups.length===initial.project.groups.length+1,'One new group');
  assert(JSON.stringify(merged.project.groups.slice(0,-1))===JSON.stringify(initial.project.groups),'Existing groups preserved');
  assert(merged.project.groups.at(-1).pages.length===4,'All pages imported');
  assert(merged.project.groups.at(-1).pages[0].source_path===second,'User order retained');
  assert(!existsSync(join(spool,id+'.json')),'Consumed spool removed');
  await run({op:'merge_dismiss',id:bad});
  const paths=[];for(let n=1;n<=100;n++){const path=root+'/選択 '+n+'.pdf';copyFileSync(source,path);paths.push(path);}
  const hundred=await sendRequest(paths);
  const many=await run({op:'merge_accept',id:hundred,paths});
  assert(many.project.groups.at(-1).pages.length===200,'100 files without truncation');
  console.log('PASS: running instance, duplicate/separate requests, failure atomicity, existing work, user order, 100 files / 200 pages');
}finally {ws.close();}

// Run only against the separately identified .verification debug application.
import {mkdirSync,writeFileSync,statSync,copyFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root='C:/Development/projects/PDF-toolkit/output/verification/decorations';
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
try {
  await waitFor('!!window.__TAURI_INTERNALS__ && document.querySelector("#busy").hidden');
  assert(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')")==='lab.dailyai.pdf-toolkit.verification','test identity');
  await evaluate('document.querySelector("#dialog").close()');
  let state=await run({op:'state'});
  for(const g of state.project.groups)await run({op:'remove_group',id:g.id});
  state=await run({op:'sample'}); const group=state.project.groups[0];
  const decorations={numbering:{enabled:true,start:3,skip_first:false,format:'fraction',position:'bottom_center'},watermark:{enabled:true,text:'検証・社外秘',angle:45,transparency:70}};
  await run({op:'set_decorations',groups:[group.id],settings:decorations});
  state=await run({op:'undo'}); assert(!state.project.groups[0].pdf_settings.decorations.numbering.enabled,'Undo decorations');
  state=await run({op:'redo'}); assert(state.project.groups[0].pdf_settings.decorations.numbering.start===3,'Redo decorations');
  await run({op:'save_project',path:root+'/decorations.pdftk'});
  await run({op:'open_project',path:root+'/decorations.pdftk'});
  for(const format of ['pdf','docx','xlsx']) {
    const result=await run({op:'prepare_export',format,groups:[group.id],quality:'standard'});
    await run({op:'finish_export',token:result.token,path:root,overwrite:true});
    assert(statSync(root+'/'+result.names[0]).size>0,'Saved '+format);
    if(format==='pdf') assert(statSync(root+'/'+result.names[0]).size===result.reports[0].final_bytes,'Exact final bytes');
  }
  state=await run({op:'state'});
  await run({op:'set_output_settings',groups:[group.id],settings:{...state.project.groups[0].pdf_settings,protect:true,mode:'target',target_mb:'10'}});
  const protectedResult=await run({op:'prepare_export',format:'pdf',groups:[group.id],password:'test-decoration-password'});
  await run({op:'finish_export',token:protectedResult.token,path:root,overwrite:true});
  copyFileSync(root+'/'+protectedResult.names[0],root+'/protected-decorations.pdf');
  assert(protectedResult.reports[0].protected && protectedResult.reports[0].met_target,'Decorations plus encryption and target');
  await send('Page.reload');
  console.log('PASS: decoration Undo/Redo, save/reopen, PDF/DOCX/XLSX, protected exact-byte target output');
} finally {ws.close();}

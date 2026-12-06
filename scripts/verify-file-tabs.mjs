// UI acceptance against the dedicated preview and a synthetic 100-page input only.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {writeFileSync,readFileSync} from 'node:fs';
import path from 'node:path';
const output=path.resolve('output/verification/reader');
const tabs=await(await fetch('http://127.0.0.1:9235/json/list')).json();
const ws=new WebSocket(tabs.find(p=>p.type==='page').webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
let id=0;const pending=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}};
const send=(method,params={})=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});ws.send(JSON.stringify({id:next,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const wait=async expression=>{for(let i=0;i<200;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timeout '+expression);};
const run=async request=>{for(let i=0;i<100;i++){const result=await evaluate(`window.__TAURI_INTERNALS__.invoke('dispatch',{request:${JSON.stringify(request)}}).catch(error=>({error}))`);if(!result?.error)return result;if(result.error.code!=='busy')throw Error(JSON.stringify(result.error));await new Promise(r=>setTimeout(r,100));}throw Error('Backend stayed busy');};
const click=async selector=>{await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);await evaluate('new Promise(requestAnimationFrame)');};
const anchor=()=>evaluate(`(()=>{const s=document.querySelector('.reader-scroll'),v=s.getBoundingClientRect(),x=v.left+s.clientWidth*.55,y=v.top+s.clientHeight*.4;const p=[...s.querySelectorAll('.reader-paper')].find(p=>{const r=p.getBoundingClientRect();return y>=r.top&&y<r.bottom})??s.querySelector('.reader-paper');const r=p.getBoundingClientRect();return {index:Number(p.dataset.readerPage),x,y,fx:(x-r.left)/r.width,fy:(y-r.top)/r.height,dpr:devicePixelRatio}})()`);
async function snapshot(){return run({op:'state'});}
async function select(id){await click(`.file-tab-select[data-id="${id}"]`);await wait(`window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).then(s=>s.activeTab===${JSON.stringify(id)}).catch(()=>false)`);}
try {
 assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),'lab.dailyai.pdf-toolkit.reader.verification');
 if(process.argv.includes('--recover')) {
  const expected=JSON.parse(readFileSync(path.join(output,'tab-recovery-expected.json'),'utf8'));
  await wait("document.querySelector('#dialog').open && document.querySelector('#recover-project')");await click('#recover-project');await wait("document.querySelectorAll('.file-tab-select').length===2 && !document.querySelector('#dialog').open");
  for(const [id,rotation] of [[expected.aid,180],[expected.bid,90]]){await select(id);const state=await snapshot();assert.equal(state.project.groups[0].pages[0].rotation,rotation);assert.equal(state.dirty,true);}
  await select(expected.aid);await click(`.file-tab-close[data-id="${expected.aid}"]`);await wait("document.querySelector('#unsaved-discard') && document.querySelector('#dialog').open");await click('#unsaved-discard');await wait("document.querySelectorAll('.file-tab-select').length===1");assert.equal(await run({op:'recovery_exists'}),true);
  await click(`.file-tab-close[data-id="${expected.bid}"]`);await wait("document.querySelector('#unsaved-discard') && document.querySelector('#dialog').open");await click('#unsaved-discard');await wait("document.querySelectorAll('.file-tab-select').length===0");assert.equal(await run({op:'recovery_exists'}),false);
  const report={passed:true,checks:['all dirty file tabs restored after process restart','per-file rotations retained','discarding one recovery retains the other','last tab closes to welcome']};writeFileSync(path.join(output,'file-tab-recovery-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }else {
  for(const tab of (await snapshot()).tabs??[])await run({op:'close_tab',tabId:tab.id,discard:true});await run({op:'discard_recovery'});
  const a=path.join(output,'日本語 reader input.pdf'),b=path.join(output,'100-page-reader.pdf');const originalB=readFileSync(b);
  await run({op:'open_document',path:a,discard:true});const first=await snapshot();const aid=first.activeTab;
  await run({op:'open_document',path:b,discard:true});const second=await snapshot();const bid=second.activeTab;assert.equal(second.tabs?.length??0,2,'Each opened PDF must remain in a separate tab');
  await evaluate('window.__readerReloadMarker=true');await send('Page.reload');await wait("window.__readerReloadMarker!==true && document.querySelectorAll('.file-tab-select').length===2");
  await select(aid);await wait("document.querySelectorAll('.reader-paper').length===2");await click('[data-action=organize-pages]');await wait("document.querySelector('.app-shell').dataset.mode==='edit'");await click('.page-card');await click('.page-card.selected + .page-menu-trigger');await click('[data-command=rotate-right]');await wait("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).then(s=>s.dirty).catch(()=>false)");
  assert.equal((await snapshot()).canUndo,true);await select(bid);assert.equal((await snapshot()).canUndo,false);assert.equal((await snapshot()).dirty,false);assert.equal(await run({op:'recovery_exists'}),true);
  await evaluate("document.querySelector('#reader-page').value='50';document.querySelector('#reader-page').dispatchEvent(new Event('change'))");await wait("document.querySelector('#reader-page').value==='50'");
  await click(`.file-tab-close[data-id="${aid}"]`);await wait("document.querySelector('#unsaved-cancel') && document.querySelector('#dialog').open");await click('#unsaved-cancel');await wait("!document.querySelector('#dialog').open");assert.equal((await snapshot()).tabs.length,2);
  await select(aid);assert.equal((await snapshot()).project.groups[0].pages[0].rotation,90);assert.equal((await snapshot()).canUndo,true);await click('[data-action=save-pdf]');await wait("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).then(s=>!s.dirty).catch(()=>false)");assert.deepEqual(readFileSync(b),originalB);assert.equal(await run({op:'recovery_exists'}),false);
  await select(bid);await wait("document.querySelector('#reader-page')?.value==='50'");await run({op:'open_document',path:a});const duplicate=await snapshot();assert.equal(duplicate.tabs.length,2);assert.equal(duplicate.activeTab,aid);await select(bid);await run({op:'save_project',tabId:aid,path:path.join(output,'origin-A.pdftk')});assert.equal((await snapshot()).activeTab,bid);assert.equal((await snapshot()).document.project_path,null);assert.equal((await run({op:'tab_state',tabId:aid})).fileState.project.groups[0].pages[0].rotation,90);await select(aid);
  await click('.page-card');await click('.page-card.selected + .page-menu-trigger');await click('[data-command=rotate-right]');await wait("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).then(s=>s.dirty).catch(()=>false)");await select(bid);
  await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:event|emit_to',{target:{kind:'Window',label:'main'},event:'tauri://close-requested',payload:null})");await wait("document.querySelector('#unsaved-cancel') && document.querySelector('#dialog').open");await click('#unsaved-cancel');await wait("!document.querySelector('#dialog').open");assert.equal((await snapshot()).tabs.length,2);
  await run({op:'set_mode',mode:'edit'});const state=await snapshot();await run({op:'rotate',ids:[state.project.groups[0].pages[0].id],delta:90});
  await select(aid);await select(bid);await click('[data-action=view-mode]');await wait("document.querySelector('.app-shell').dataset.mode==='view' && document.querySelector('.reader-paper img')?.naturalWidth>0");const image=await send('Page.captureScreenshot',{format:'png'});writeFileSync(path.join(output,'file-tabs.png'),Buffer.from(image.data,'base64'));
  const expected={aid,bid};writeFileSync(path.join(output,'tab-recovery-expected.json'),JSON.stringify(expected));const report={passed:true,checks:['separate opened PDF tabs','per-file edits and undo retained','inactive dirty close Cancel keeps both','saving A leaves B untouched','reading position restored on switch','duplicate path selects existing tab','project save remains tied to originating tab','window close sees inactive dirty files and Cancel keeps them','two dirty recovery files prepared']};writeFileSync(path.join(output,'file-tab-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }
}finally{ws.close();}

// UI acceptance against the dedicated preview and a synthetic 100-page input only.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {writeFileSync,readFileSync,existsSync,readdirSync} from 'node:fs';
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
 for(const tab of (await snapshot()).tabs??[])await run({op:'close_tab',tabId:tab.id,discard:true});await run({op:'discard_recovery'});
 for(const file of ['日本語 reader input.pdf','100-page-reader.pdf']){await run({op:'open_document',path:path.join(output,file)});await run({op:'set_mode',mode:'edit'});const state=await snapshot();await run({op:'rotate',ids:[state.project.groups[0].pages[0].id],delta:90});}
 await send('Page.reload');await wait("document.querySelectorAll('.file-tab-select').length===2 && document.querySelector('.page-card')");const info=await run({op:'settings'});
 if (await run({op:'recovery_exists'})) {
  await wait("document.querySelector('#recover-project') && document.querySelector('#dialog').open");
  await click('#dialog [data-action=close-dialog]');
  await wait("!document.querySelector('#dialog').open");
 }
 const closed=new Promise(resolve=>ws.addEventListener('close',resolve,{once:true}));
 await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:event|emit_to',{target:{kind:'Window',label:'main'},event:'tauri://close-requested',payload:null})");await wait("document.querySelector('#unsaved-discard') && document.querySelector('#dialog').open");
 await click('#unsaved-discard');await wait("document.querySelector('#unsaved-discard') && document.querySelector('#dialog').open");
 // Closing the final confirmation destroys the window; don't await a CDP reply after it.
 void evaluate("document.querySelector('#unsaved-discard').click()").catch(()=>{});
 await Promise.race([closed,new Promise((_,reject)=>setTimeout(()=>reject(Error('Window did not close')),10000))]);
 const folder=path.join(path.dirname(info.recoveryPath),'recovery-tabs');assert.equal(existsSync(info.recoveryPath),false);assert.equal(existsSync(folder)?readdirSync(folder).filter(n=>n.endsWith('.pdftk')).length:0,0);
 const report={passed:true,discardedAllDirtyTabs:true,recoveryCleared:true};writeFileSync(path.join(output,'window-close-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{ws.close();}

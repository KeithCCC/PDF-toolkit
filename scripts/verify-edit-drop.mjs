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
try{
 assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),'lab.dailyai.pdf-toolkit.reader.verification');
 for(const tab of (await run({op:'state'})).tabs??[])await run({op:'close_tab',tabId:tab.id,discard:true});await run({op:'discard_recovery'});
 await run({op:'open_document',path:path.join(output,'日本語 reader input.pdf'),discard:true});await evaluate('window.__dropReload=true');await send('Page.reload');await wait("window.__dropReload!==true && document.querySelector('.file-tab-select')");
 await click('[data-action=organize-pages]');await wait("document.querySelector('.app-shell').dataset.mode==='edit'");const before=await run({op:'state'});
 await evaluate(`window.__TAURI_INTERNALS__.invoke('plugin:event|emit_to',{target:{kind:'Window',label:'main'},event:'tauri://drag-drop',payload:{paths:[${JSON.stringify(path.join(output,'100-page-reader.pdf'))}],position:{x:300,y:300}}})`);
 await wait("document.querySelectorAll('.file-tab-select').length===2");
 const after=await run({op:'state'});assert.equal(after.tabs.length,2,'A file dropped while editing must open its own tab');
 await run({op:'switch_tab',tabId:before.activeTab});assert.deepEqual((await run({op:'state'})).project,before.project);console.log(JSON.stringify({passed:true,editDropOpenedNewTab:true}));
}finally{ws.close();}

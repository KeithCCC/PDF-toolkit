// UI acceptance against the dedicated preview and a synthetic 100-page input only.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
const suite=process.env.KOHARU_TEST_SUITE==='reader'?'reader':'viewer';
const output=path.resolve('output/verification/'+suite);
const tabs=await(await fetch(`http://127.0.0.1:${suite==='reader'?9235:9225}/json/list`)).json();
const ws=new WebSocket(tabs.find(p=>p.type==='page').webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
let id=0;const pending=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}};
const send=(method,params={})=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});ws.send(JSON.stringify({id:next,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const wait=async expression=>{for(let i=0;i<200;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timeout '+expression);};
const stateSnapshot=async()=>{for(let i=0;i<100;i++){const s=await evaluate("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).catch(()=>null)");if(s)return s;await new Promise(r=>setTimeout(r,100));}throw Error('State stayed busy');};
const run=async request=>{for(let i=0;i<100;i++){const r=await evaluate(`window.__TAURI_INTERNALS__.invoke('dispatch',{request:${JSON.stringify(request)}}).catch(error=>({error}))`);if(!r?.error)return r;if(r.error.code!=='busy')throw Error(JSON.stringify(r.error));await new Promise(r=>setTimeout(r,100));}throw Error('Backend stayed busy');};
try {
 assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),`lab.dailyai.pdf-toolkit.${suite}.verification`);
 assert.equal((await stateSnapshot()).dirty,false);
 await run({op:'open_project',path:path.join(output,'missing-font.pdftk')});
 // Direct fixture loading bypasses the file dialog and its UI refresh.
 await send('Page.reload');
 await wait("document.querySelectorAll('.page-card[data-group=\"portable-group\"]').length===2");
 await evaluate("document.querySelector('.page-card[data-group=\"portable-group\"]').click()");
 await evaluate("document.querySelector('[data-action=edit-text]').click()");await wait("document.querySelector('#text-repair-fonts') && document.querySelector('#text-page-image').complete");
 assert.match(await evaluate("document.querySelector('#text-font-repair').textContent"),/MissingOnThisMachine/);
 await evaluate("document.querySelector('#text-replacement-font').value='Helvetica';document.querySelector('#text-repair-fonts').click()");
 await wait("document.querySelector('.dialog-error')");assert.equal((await stateSnapshot()).project.groups[0].pages[0].text_edits.boxes[0].style.font_family,'MissingOnThisMachine');
 await evaluate("document.querySelector('#text-replacement-font').value='noto-sans-jp';document.querySelector('#text-repair-fonts').click()");
 await wait("document.querySelector('#text-font-repair').hidden && document.querySelector('#text-page-image').complete");
 const state=await stateSnapshot();assert.ok(state.project.groups[0].pages.every(p=>p.text_edits.boxes.every(b=>b.style.font_family==='noto-sans-jp')));
 await evaluate("document.querySelector('#dialog [data-action=close-dialog]').click()");await wait("!document.querySelector('#dialog').open");await evaluate('new Promise(requestAnimationFrame)');
 const candidate=await run({op:'prepare_document_save',groupId:'portable-group'});await run({op:'commit_document_save',token:candidate.token,path:path.join(output,'portable-repaired.pdf'),overwrite:true});
 await run({op:'save_project',path:path.join(output,'portable-repaired.pdftk')});await evaluate("document.querySelector('[data-action=toggle-mode]').click()");await wait("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).then(s=>!s.dirty).catch(()=>false)");
 const report={passed:true,checks:['missing project font displayed','source preview available despite missing font','invalid replacement leaves every page unchanged','explicit Japanese replacement repairs every page','repaired output saves']};
 writeFileSync(path.join(output,'font-recovery-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{ws.close();}

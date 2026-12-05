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
try {
 assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),`lab.dailyai.pdf-toolkit.${suite}.verification`);
 const state=await stateSnapshot();assert.equal(state.dirty,false);
 await new Promise((resolve,reject)=>execFile(path.join(output,'app/pdf-toolkit.exe'),[path.join(output,'日本語 reader input.pdf')],{windowsHide:true},error=>error?reject(error):resolve()));
 await wait(`window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).then(s=>s.document.mode==='view'&&s.tabs.some(t=>t.id===s.activeTab&&t.path?.toLowerCase().endsWith('reader input.pdf'))).catch(()=>false)`);
 await wait("document.querySelector('.app-shell').dataset.mode==='view' && document.querySelectorAll('.reader-paper').length===2 && document.querySelector('.reader-paper img')?.complete");
 await wait("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'pending_activations'}}).then(q=>!q.requests.length && document.querySelector('#busy').hidden).catch(()=>false)");
 await evaluate("document.querySelector('[data-action=toggle-mode]').click()");await wait("document.querySelector('.app-shell').dataset.mode==='edit'");
 await evaluate("document.querySelector('[data-action=edit-text]').click()");await wait("document.querySelector('#dialog').open && document.querySelectorAll('.text-region').length>=2");
 await evaluate("[...document.querySelectorAll('.text-region')].find(b=>!b.disabled).click()");await wait("!document.querySelector('#text-controls').disabled");
 await evaluate("document.querySelector('#text-font').value='Helvetica';document.querySelector('#text-font').dispatchEvent(new Event('change'));document.querySelector('#text-content').value='Close keeps this draft';document.querySelector('#text-width').value='400';document.querySelector('#text-height').value='100';document.querySelector('#dialog [data-action=close-dialog]').click()");
 await wait("!document.querySelector('#dialog').open");await evaluate("new Promise(requestAnimationFrame)");
 await new Promise(r=>setTimeout(r,200));const after=await stateSnapshot();
 assert.ok(after.project.groups[0].pages[0].text_edits.replacements.some(e=>e.replacement.text==='Close keeps this draft'),'Close discarded the text draft');
 await evaluate("document.querySelector('[data-action=edit-text]').click()");await wait("document.querySelector('#dialog').open && document.querySelectorAll('.text-region').length>=2");
 await evaluate("document.querySelectorAll('.text-region')[0].click()");await wait("!document.querySelector('#text-controls').disabled");
 await evaluate("document.querySelector('#text-content').value='Selection keeps this draft';document.querySelector('#text-width').value='400';document.querySelector('#text-height').value='100';document.querySelectorAll('.text-region')[1].click()");
 await wait("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).then(s=>s.project.groups[0].pages[0].text_edits.replacements.some(e=>e.replacement.text==='Selection keeps this draft')).catch(()=>false)");
 // Invalid input must keep the editor open instead of losing the draft.
 await evaluate("document.querySelector('#text-content').value='Invalid width';document.querySelector('#text-width').value='0';document.querySelector('#dialog [data-action=close-dialog]').click()");
 await new Promise(r=>setTimeout(r,500));assert.equal(await evaluate("document.querySelector('#dialog').open"),true);
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await new Promise(r=>setTimeout(r,200));assert.equal(await evaluate("document.querySelector('#dialog').open"),true);
 await evaluate("document.querySelector('#text-discard-input').click()");
 await wait("!document.querySelector('#dialog').open");await evaluate("new Promise(requestAnimationFrame)");
 await evaluate("document.querySelector('[data-action=save-pdf]').click()");await wait("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).then(s=>!s.dirty).catch(()=>false)");
 const report={passed:true,checks:['close commits valid draft','selection commits prior draft','invalid draft blocks close','Escape preserves invalid draft until explicit discard']};
 writeFileSync(path.join(output,'draft-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{ws.close();}

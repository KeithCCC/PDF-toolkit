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
try {
 assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),`lab.dailyai.pdf-toolkit.${suite}.verification`);
 let state;for(let i=0;i<100;i++){state=await evaluate("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).catch(()=>null)");if(state)break;await new Promise(r=>setTimeout(r,100));}assert.equal(state.dirty,false);
 await new Promise((resolve,reject)=>execFile(path.join(output,'app/pdf-toolkit.exe'),[path.join(output,'100-page-reader.pdf')],{windowsHide:true},error=>error?reject(error):resolve()));
 await wait("document.querySelectorAll('.reader-paper').length===100 && document.querySelector('.reader-paper img')?.complete");
 const checks=[];
 for(const scale of [1,1.5,2]) {
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:scale,mobile:false});
  await evaluate("document.querySelector('#reader-fit').value='width';document.querySelector('#reader-fit').dispatchEvent(new Event('change'))");
  for(const page of [1,10,20,30,40,50,60,70,80,90,100]) {
   await evaluate(`document.querySelector('#reader-page').value='${page}';document.querySelector('#reader-page').dispatchEvent(new Event('change'))`);
   await wait(`document.querySelector('[data-reader-page="${page-1}"] img')?.complete && Number(document.querySelector('#reader-page').value)===${page}`);
   const metrics=await evaluate("(()=>{const s=document.querySelector('.reader-scroll');return {images:s.querySelectorAll('img').length,overflow:s.scrollWidth-s.clientWidth,page:Number(document.querySelector('#reader-page').value)}})()");
   assert.ok(metrics.images<=16,JSON.stringify(metrics));assert.ok(metrics.overflow<=2,JSON.stringify(metrics));checks.push({scale,...metrics});
  }
 }
 await evaluate("document.querySelector('.reader-scroll').focus()");
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'PageUp',code:'PageUp',windowsVirtualKeyCode:33});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'PageUp',code:'PageUp',windowsVirtualKeyCode:33});
 await wait("Number(document.querySelector('#reader-page').value)===99");
 const ax=await send('Accessibility.getFullAXTree');
 assert.ok(ax.nodes.some(n=>n.role?.value==='spinbutton'&&!n.ignored));
 assert.ok(ax.nodes.some(n=>n.role?.value==='button'&&!n.ignored));
 const report={passed:true,pages:100,checks,keyboardPageUp:true,accessibleControls:true,narratorManuallyTested:false};
 writeFileSync(path.join(output,'reader-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await send('Emulation.clearDeviceMetricsOverride').catch(()=>{});ws.close();}

// UI acceptance against the dedicated preview and a synthetic 120-page PDF.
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
const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const go=page=>evaluate(`(()=>{const p=document.querySelector('#reader-page');p.value='${page}';p.dispatchEvent(new Event('change'))})()`);
const pageValue="Number(document.querySelector('#reader-page').value)";
const keyPress=async(key,keyCode)=>{
 await send('Input.dispatchKeyEvent',{type:'keyDown',key,code:key,windowsVirtualKeyCode:keyCode,...(key==='Enter'?{text:'\r'}:{})});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:keyCode});
};
const run=async request=>{
 for(let i=0;i<100;i++){
  const result=await evaluate(`window.__TAURI_INTERNALS__.invoke('dispatch',{request:${JSON.stringify(request)}}).catch(error=>({error}))`);
  if(!result?.error)return result;
  if(result.error.code!=='busy')throw Error(JSON.stringify(result.error));
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 throw Error('Backend stayed busy');
};
try {
 assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),`lab.dailyai.pdf-toolkit.${suite}.verification`);
 let state;for(let i=0;i<100;i++){state=await evaluate("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).catch(()=>null)");if(state)break;await new Promise(r=>setTimeout(r,100));}assert.equal(state.dirty,false);
 for(const tab of state.tabs.filter(tab=>tab.name==='reader-navigation.pdf')){
  await run({op:'close_tab',tabId:tab.id,discard:true});
 }
 await evaluate("localStorage.setItem('koharu-reader-navigation','false');window.__stressReload=true");
 await send('Page.reload');
 await wait("window.__stressReload!==true && document.querySelector('#toggle-reader-nav') && document.querySelector('#busy').hidden");
 await new Promise((resolve,reject)=>execFile(path.join(output,'app/pdf-toolkit.exe'),[path.join(output,'reader-navigation.pdf')],{windowsHide:true},error=>error?reject(error):resolve()));
 await wait("document.querySelectorAll('.reader-paper').length===120 && document.querySelector('.reader-paper img')?.complete");
 if(await evaluate("!document.querySelector('#reader-navigation').hidden"))await click('#toggle-reader-nav');
 await go(80);
 await wait(`${pageValue}===80 && document.querySelector('[data-reader-page="79"] img')?.complete`);
 assert.equal(await evaluate("document.querySelectorAll('#reader-pages img').length"),0);
 await click('#toggle-reader-nav');
 await wait("document.querySelector('[data-reader-go=\"79\"] img')?.naturalWidth>0");
 assert.ok(await evaluate("document.querySelectorAll('#reader-pages img').length<=24"));
 await click('#reader-outline-tab');
 await wait("document.querySelector('#reader-outline li li button')?.textContent==='日本語の節'");
 await evaluate("document.querySelector('#reader-outline li li button').focus()");
 await keyPress('Enter',13);
 await wait(`${pageValue}===79 && document.activeElement.matches('#reader-outline li li button[aria-current="location"]')`);
 await click('#reader-pages-tab');
 await wait("document.querySelector('[data-reader-go=\"78\"] img')?.naturalWidth>0");
 await click('[data-reader-go="78"]');
 await wait(`${pageValue}===79 && document.querySelector('[data-reader-go="78"][aria-current="page"]')`);
 await evaluate("document.querySelector('[data-reader-go=\"78\"]').focus()");
 await keyPress('ArrowDown',40);
 await keyPress('Enter',13);
 await wait(`${pageValue}===80 && document.activeElement.matches('[data-reader-go="79"][aria-current="page"]')`);
 for(const page of [10,30,50,70,90,110]){
  await go(page);
  await wait(`document.querySelector('[data-reader-go="${page-1}"] img')?.naturalWidth>0`);
  assert.ok(await evaluate("document.querySelectorAll('#reader-pages img').length<=24"));
 }
 assert.equal(await evaluate("!!document.querySelector('[data-reader-go=\"79\"] img')"),false);
 await click('#toggle-reader-nav');
 const thumbnailCount=await evaluate("document.querySelectorAll('#reader-pages img').length");
 const checks=[];
 for(const scale of [1,1.5,2]) {
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:scale,mobile:false});
  await evaluate("document.querySelector('#reader-fit').value='width';document.querySelector('#reader-fit').dispatchEvent(new Event('change'))");
  for(const page of [1,10,20,30,40,50,60,70,80,90,100,110,120]) {
   await go(page);
   await wait(`document.querySelector('[data-reader-page="${page-1}"] img')?.complete && Number(document.querySelector('#reader-page').value)===${page}`);
   const metrics=await evaluate("(()=>{const s=document.querySelector('.reader-scroll');return {images:s.querySelectorAll('img').length,overflow:s.scrollWidth-s.clientWidth,page:Number(document.querySelector('#reader-page').value)}})()");
   assert.ok(metrics.images<=16,JSON.stringify(metrics));assert.ok(metrics.overflow<=2,JSON.stringify(metrics));checks.push({scale,...metrics});
  }
 }
 await evaluate("document.querySelector('.reader-scroll').focus()");
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'PageUp',code:'PageUp',windowsVirtualKeyCode:33});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'PageUp',code:'PageUp',windowsVirtualKeyCode:33});
 await wait(`${pageValue}===119`);
 assert.equal(await evaluate("document.querySelectorAll('#reader-pages img').length"),thumbnailCount);
 state=await run({op:'state'});
 const group=state.project.groups[0],groupId=group.id;
 await run({op:'set_mode',mode:'edit',groupId});
 const sectionID=group.pages[78].id;
 await run({op:'transfer',ids:[sectionID],target:groupId,at:0,copy:true});
 const first=(await run({op:'state'})).project.groups[0].pages[0].id;
 assert.notEqual(first,sectionID);
 const outline=()=>run({op:'document_outline',groupId,tabId:state.activeTab});
 assert.equal((await outline())[0].items[0].children[0].target.pageId,first);
 await run({op:'transfer',ids:[first],target:groupId,at:121,copy:false});
 assert.equal((await outline())[0].items[0].children[0].target.pageId,sectionID);
 await run({op:'delete',ids:[first,sectionID]});
 assert.equal((await outline())[0].items[0].children[0].target,null);
 const ax=await send('Accessibility.getFullAXTree');
 assert.ok(ax.nodes.some(n=>n.role?.value==='spinbutton'&&!n.ignored));
 assert.ok(ax.nodes.some(n=>n.role?.value==='button'&&!n.ignored));
 const report={passed:true,pages:120,checks,keyboardPageUp:true,accessibleControls:true,narratorManuallyTested:false,thumbnailCount,bookmarkDestinationsFollowEdits:true};
 writeFileSync(path.join(output,'reader-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await send('Emulation.clearDeviceMetricsOverride').catch(()=>{});ws.close();}

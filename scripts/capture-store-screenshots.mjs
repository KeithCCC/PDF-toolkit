// Capture the exact Store executable through its real UI, using only owned samples/profile.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
const out=path.resolve('output/releases/1.1.0');
const pages=await(await fetch('http://127.0.0.1:9245/json/list')).json();
const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
let id=0;const pending=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}};
const send=(method,params={})=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});ws.send(JSON.stringify({id:next,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async expression=>{for(let i=0;i<200;i++){if(await evaluate(expression))return;await delay(100);}throw Error('Timeout '+expression);};
const run=async request=>{for(let i=0;i<100;i++){const result=await evaluate(`window.__TAURI_INTERNALS__.invoke('dispatch',{request:${JSON.stringify(request)}}).catch(error=>({error}))`);if(!result?.error)return result;if(result.error.code!=='busy')throw Error(JSON.stringify(result.error));await delay(100);}throw Error('Backend stayed busy');};
const click=async selector=>{assert.ok(await evaluate(`!!document.querySelector(${JSON.stringify(selector)})`),selector);await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);await evaluate('new Promise(requestAnimationFrame)');};
const reload=async()=>{await evaluate('window.__captureReload=true');await send('Page.reload');await wait("window.__captureReload!==true && !!document.querySelector('#app-menu') && !document.querySelector('#busy:not([hidden])')");};
const evidence=[];
try {
 await wait('!!window.__TAURI_INTERNALS__');
 assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),'lab.dailyai.pdf-toolkit.msix.store');
 const settings=await run({op:'settings'});
 assert.equal(settings.channel,'msix-store');assert.equal(settings.packageFamily,null);assert.equal(settings.version,'1.1.0');
 assert.ok(path.resolve(settings.recoveryPath).startsWith(path.resolve('output/verification/store-1.1.0')+path.sep),'Refusing to alter a non-capture profile');
 await send('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
 for(const [locale,language] of [['en-US','en'],['ja-JP','ja']]){
  const folder=path.join(out,'screenshots',locale);mkdirSync(folder,{recursive:true});
  for(const tab of (await run({op:'state'})).tabs??[])await run({op:'close_tab',tabId:tab.id,discard:true});
  await run({op:'discard_recovery'});
  await run({op:'save_settings',settings:{...settings.settings,language,theme:'light',autosave:false}});
  const report=locale==='ja-JP'?'プロジェクト概要.pdf':'Project brief.pdf',notes=locale==='ja-JP'?'打合せメモ.pdf':'Meeting notes.pdf';
  await run({op:'open_document',path:path.join(out,'samples',locale,report)});
  const reportId=(await run({op:'state'})).activeTab;
  await run({op:'open_document',path:path.join(out,'samples',locale,notes)});
  await run({op:'switch_tab',tabId:reportId});
  await reload();await wait(`document.documentElement.lang===${JSON.stringify(language)} && document.querySelectorAll('.file-tab-select').length===2`);
  await evaluate("document.querySelector('#reader-fit').value='page';document.querySelector('#reader-fit').dispatchEvent(new Event('change'))");
  await wait("document.querySelector('.reader-paper img')?.naturalWidth>0");
  async function capture(name){
   await delay(700);
   if(await evaluate("document.querySelector('#notice')?.dataset.visible==='true'"))await click('#notice button');
   await evaluate('document.activeElement?.blur()');
   const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
   const data=Buffer.from(shot.data,'base64');assert.equal(data.readUInt32BE(16),1920);assert.equal(data.readUInt32BE(20),1080);
   writeFileSync(path.join(folder,name),data);evidence.push({locale,file:name,width:1920,height:1080});
  }
  await capture('01-reader-tabs.png');
  await click('#focus-reading');await wait("document.querySelector('.app-shell').dataset.focus==='true'");
  await capture('02-focus-reading.png');await click('#exit-reading');
  await click('[data-action=organize-pages]');await wait("document.querySelector('.app-shell').dataset.mode==='edit' && document.querySelector('.page-card')");
  await click('.page-card');await click('[data-action=edit-text]');
  const heading=language==='ja'?'プロジェクト概要':'Project overview';
  const region='.text-region[aria-label='+JSON.stringify(heading)+']';
  await wait(`!!document.querySelector(${JSON.stringify(region)}) && document.querySelector('#text-page-image')?.naturalWidth>0`);
  await click(region);await wait("!document.querySelector('#text-controls').disabled");
  assert.equal(await evaluate("document.querySelector('#text-content').value"),heading);
  if(language==='ja'){
   // Choose the app's bundled Japanese family, as a user would for an imported font.
   await evaluate("document.querySelector('#text-font').value='noto-sans-jp';document.querySelector('#text-font').dispatchEvent(new Event('change'));document.querySelector('#text-size').value='32';document.querySelector('#text-width').value='420';document.querySelector('#text-height').value='90';document.querySelector('#text-editor-form').requestSubmit()");
   await wait("document.querySelector('#text-controls').disabled || document.querySelector('#notice.error[data-visible=true]')");
   assert.equal(await evaluate("!!document.querySelector('#notice.error[data-visible=true]')"),false,await evaluate("document.querySelector('#notice').textContent"));
   await click(region);
   assert.equal(await evaluate("document.querySelector('#text-font-note').textContent"),'');
  }
  await capture('03-text-editing.png');
  await click('#dialog [data-action=close-dialog]');await wait("!document.querySelector('#dialog').open");
  // Real supported import into the current file, then normal mode toggle refreshes the UI.
  await run({op:'import',path:path.join(out,'samples',locale,notes)});
  await click('[data-action=view-mode]');await click('[data-action=organize-pages]');
  await wait("document.querySelectorAll('.page-card').length===5");
  await evaluate("document.querySelector('#size').value='310';document.querySelector('#size').dispatchEvent(new Event('input'))");
  await wait("[...document.querySelectorAll('.page-card img')].every(i=>i.naturalWidth>0)");
  await click('.page-card');
  await capture('04-organize-pages.png');
 }
 for(const tab of (await run({op:'state'})).tabs??[])await run({op:'close_tab',tabId:tab.id,discard:true});
 await run({op:'discard_recovery'});
 writeFileSync(path.resolve('output/verification/store-1.1.0/screenshot-capture.json'),JSON.stringify({version:settings.version,channel:settings.channel,packaged:false,profile:settings.recoveryPath,screenshots:evidence},null,2));
 console.log(JSON.stringify({passed:true,screenshots:evidence}));
} catch(error){
 const shot=await send('Page.captureScreenshot',{format:'png'}).catch(()=>null);if(shot)writeFileSync(path.join(out,'capture-failure.png'),Buffer.from(shot.data,'base64'));
 throw error;
} finally {await send('Emulation.clearDeviceMetricsOverride').catch(()=>{});ws.close();}

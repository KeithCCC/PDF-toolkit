// Verify only the independently identified, unpackaged MSIX-test channel via WebView2 CDP.
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync,existsSync} from 'node:fs';
const output='output/verification/msix';mkdirSync(output,{recursive:true});
const pages=await(await fetch('http://127.0.0.1:9225/json/list')).json();
const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
let id=0;const pending=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}};
const send=(method,params={})=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});ws.send(JSON.stringify({id:next,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const run=request=>evaluate(`window.__TAURI_INTERNALS__.invoke('dispatch',{request:${JSON.stringify(request)}})`);
const wait=async expression=>{for(let i=0;i<100;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timeout '+expression);};
const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const locale=async language=>{
 await click('[data-action=settings]');await wait('!!document.querySelector("#settings-language")');
 await evaluate(`document.querySelector('#settings-language').value=${JSON.stringify(language)};document.querySelector('#settings-form').requestSubmit()`);
 await wait(`!document.querySelector('#dialog').open && document.documentElement.lang===${JSON.stringify(language)}`);
};
try {
 assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),'lab.dailyai.pdf-toolkit.msix.verification');
 const info=await run({op:'settings'});assert.equal(info.channel,'msix-test');assert.equal(info.packageFamily,null);
 assert.match(info.recoveryPath,/KoharuPDF\.Verification/);
 await locale('ja');assert.equal(await evaluate("document.querySelector('[data-action=settings]').textContent"),'設定');
 if(!(await run({op:'state'})).project.groups.length){await click('[data-action=sample]');await wait('document.querySelectorAll(".page-card").length>0');}
 const before=await run({op:'state'});
 await locale('en');assert.equal(await evaluate("document.querySelector('[data-action=settings]').textContent"),'Settings');
 assert.match(await evaluate("document.querySelector('footer').textContent"),/Thumbnail size/);
 assert.deepEqual((await run({op:'state'})).project,before.project);
 await evaluate(`(()=>{const cards=document.querySelectorAll('.page-card');cards[0].click();cards[0].dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true}));cards[0].dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true}));cards[1].dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true}));})()`);
 assert.equal(await evaluate("document.querySelectorAll('.page-card[aria-selected=true]').length"),2);
 const screenshot=await send('Page.captureScreenshot',{format:'png'});writeFileSync(output+'/app-en.png',Buffer.from(screenshot.data,'base64'));
 await locale('ja');const ja=await send('Page.captureScreenshot',{format:'png'});writeFileSync(output+'/app-ja.png',Buffer.from(ja.data,'base64'));
 const licenses=await run({op:'licenses'});assert.match(licenses,/SIL OPEN FONT LICENSE/i);assert.match(licenses,/PDFium/i);
 const error=await evaluate("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'not-an-operation',locale:'en'}}).catch(e=>e)");
 assert.equal(typeof error.code,'string');assert.equal(typeof error.message,'string');assert.ok(!/[ぁ-んァ-ヶ一-龥]/.test(error.message));
 await run({op:'clear_recovery',confirmed:true,locale:'en'});assert.equal(existsSync(info.recoveryPath),false);
 let settings=(await run({op:'settings'})).settings;assert.equal(settings.autosave,false);
 const group=before.project.groups[0];await run({op:'rename',id:group.id,name:'日本語 user text $& {p0}'});assert.equal(existsSync(info.recoveryPath),false);
 await run({op:'save_settings',settings:{...settings,autosave:true}});assert.equal(existsSync(info.recoveryPath),true);
 const result={passed:true,channel:info.channel,packageIdentityVerified:false,checks:['ja/en UI refresh','project preserved on language switch','keyboard multi-select','bundled license text','structured English error','disabled autosave','snapshot on re-enable'],screenshots:['app-ja.png','app-en.png']};
 writeFileSync(output+'/ui-report.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}finally{ws.close();}

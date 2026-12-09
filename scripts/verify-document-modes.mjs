import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {connectReader} from './reader-driver.mjs';

const suite=process.env.KOHARU_TEST_SUITE==='viewer'?'viewer':'reader';
const {send,evaluate,waitFor,key,close}=await connectReader(suite==='viewer'?9225:9235);
const click=async selector=>{
  await waitFor(`document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect().width>0`);
  const point=await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  for(const type of ['mousePressed','mouseReleased'])
    await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
};
const action=name=>click(`[data-action="${name}"]`);
async function pageAction(name){
  await click('.page-card.selected + .page-menu-trigger');
  await click(`[data-command="${name}"]`);
}
async function state(){
  for(let attempt=0;attempt<100;attempt++){
    const snapshot=await evaluate("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).catch(err=>err.code==='busy'?null:Promise.reject(err))");
    if(snapshot)return snapshot;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw Error('The reader stayed busy');
}
const editor=async id=>{
  await waitFor(`document.querySelector('#dialog[open]')?.dataset.pageId===${JSON.stringify(id)} && document.querySelector('#text-edit-mode')?.getAttribute('aria-pressed')==='true' && document.querySelector('#text-page-image')?.naturalWidth>0`);
};
const grid=()=>waitFor("!document.querySelector('#dialog').open && document.querySelector('.page-card.selected')");
const reading=page=>waitFor(`document.querySelector('.app-shell').dataset.workspace==='view' && Number(document.querySelector('#reader-page')?.value)===${page}`);
const pageIds=()=>evaluate("Array.from(document.querySelectorAll('.page-card'), p=>p.dataset.id)");

try {
  assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),`lab.dailyai.pdf-toolkit.${suite}.verification`);
  await waitFor("document.querySelectorAll('.reader-paper').length===4 && document.querySelector('.reader-paper img')?.naturalWidth>0");
  const initial=await state();
  const group=initial.project.groups[0];
  assert.equal(group.pages.length,4);
  const original=group.pages.map(p=>p.id),current=original[2];
  await evaluate("const page=document.querySelector('#reader-page');page.value='3';page.dispatchEvent(new Event('change'))");
  await reading(3);
  const page3='[data-reader-page="2"]';
  await click('#reader-controls-host [data-rotate="-90"]');
  await reading(3);
  assert.ok(await evaluate(`document.querySelector('${page3}').clientHeight > document.querySelector('${page3}').clientWidth`));
  assert.equal((await state()).dirty,false);
  assert.equal((await state()).project.groups[0].pages[2].rotation,90);
  await click('#reader-controls-host [data-rotate="90"]');
  assert.ok(await evaluate(`document.querySelector('${page3}').clientWidth > document.querySelector('${page3}').clientHeight`));
  await action('edit-text');
  await editor(current);
  // In the 90-degree view, (70%, 40%) maps to (40%, 30%) on the original page.
  const point=await evaluate("(()=>{const r=document.querySelector('.text-page').getBoundingClientRect();return {x:r.left+.7*r.width,y:r.top+.4*r.height};})()");
  for(const type of ['mousePressed','mouseReleased'])
    await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  await waitFor("!document.querySelector('#text-controls').disabled");
  assert.ok(await evaluate("document.activeElement.matches('.text-page #text-content')"));
  assert.ok(Math.abs(await evaluate("Number(document.querySelector('#text-x').value)") - group.pages[2].width*.4)<2);
  assert.ok(Math.abs(await evaluate("Number(document.querySelector('#text-y').value)") - group.pages[2].height*.3)<2);
  await send('Input.insertText',{text:'Three modes'});
  await click('#dialog [data-rotate="-90"]');
  await waitFor("document.querySelector('.text-page-frame').clientHeight > document.querySelector('.text-page-frame').clientWidth");
  assert.equal(await evaluate("document.querySelector('#text-content').value"),'Three modes');
  assert.equal((await state()).project.groups[0].pages[2].rotation,0);
  await evaluate("document.querySelector('#text-x').value='40';document.querySelector('#text-y').value='75';document.querySelector('#text-width').value='0'");
  await click('#dialog .mode-guide-trigger');
  await waitFor("document.querySelector('#dialog .mode-guide:popover-open')");
  await key('Escape','Escape',27);
  await waitFor("!document.querySelector('.mode-guide:popover-open')");
  await editor(current);
  assert.equal(await evaluate("document.querySelector('#text-content').value"),'Three modes');
  await click('#dialog .mode-guide-trigger');
  await waitFor("document.querySelector('#dialog .mode-guide:popover-open')");
  await click('#dialog .text-page-number');
  await waitFor("!document.querySelector('.mode-guide:popover-open')");
  await editor(current);
  assert.equal(await evaluate("document.querySelector('#text-content').value"),'Three modes');
  await click('#text-organize-mode');
  await waitFor("document.querySelector('#dialog[open] .dialog-error')");
  assert.equal(await evaluate("document.querySelector('#text-content').value"),'Three modes');
  await evaluate("document.querySelector('#text-width').value='180';document.querySelector('#text-height').value='50';document.querySelector('#text-width').dispatchEvent(new Event('change',{bubbles:true}))");
  await waitFor("document.querySelector('.inline-frame.projected svg text')?.textContent==='Three modes'");
  const cropLine=await evaluate(`(()=>{
    const text=document.querySelector('.inline-frame svg text'), r=document.querySelector('.text-page').getBoundingClientRect();
    const point=new DOMPoint(text.x.baseVal[0].value,text.y.baseVal[0].value).matrixTransform(text.getScreenCTM());
    return [{text:text.textContent,x:(point.x-r.left)*${group.pages[2].width}/r.width,y:(point.y-r.top)*${group.pages[2].height}/r.height}];
  })()`);
  await click('.text-region:not(:disabled):not(.selected)');
  await waitFor("document.querySelector('#text-content').value==='東洋'");
  await click('.text-region[aria-label="Three modes"]');
  await waitFor("document.querySelector('#text-content').value==='Three modes'");
  await editor(current);
  assert.equal((await state()).project.groups[0].pages[2].text_edits.boxes[0].text,'Three modes');
  await click('#text-view-mode');
  await reading(3);
  await action('edit-text');
  await editor(current);
  await key('s','KeyS',83,2);
  await reading(3);
  await waitFor("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}}).then(s=>!s.dirty).catch(()=>false)");
  await promisify(execFile)('python',['scripts/verify-inline-output.py',group.pages[2].source_path,JSON.stringify(cropLine),'2','0'],{windowsHide:true});
  await action('edit-text');
  await editor(current);
  await click('#text-organize-mode');
  await grid();
  assert.equal(await evaluate("document.querySelector('.page-card.selected').dataset.id"),current);
  await pageAction('move-earlier');
  await waitFor(`document.querySelectorAll('.page-card')[1]?.dataset.id===${JSON.stringify(current)}`);
  await pageAction('move-later');
  await waitFor(`document.querySelectorAll('.page-card')[2]?.dataset.id===${JSON.stringify(current)}`);
  await action('edit-text');
  await editor(current);
  await click('#text-organize-mode');
  await grid();

  await action('insert-pages');
  await promisify(execFile)('powershell.exe',['-NoProfile','-File','scripts/select-reader-test-pdf.ps1','-Fixture','reader-interactions.pdf','-Suite',suite],{windowsHide:true,timeout:20000});
  await waitFor("document.querySelectorAll('.page-card').length===7");
  const inserted=await state();
  assert.equal(inserted.project.groups.length,1);
  const pages=inserted.project.groups[0].pages;
  assert.deepEqual(pages.slice(0,3).map(p=>p.id),original.slice(0,3));
  assert.deepEqual(pages.slice(3,6).map(p=>p.index),[0,1,2]);
  assert.equal(pages[6].id,original[3]);
  await action('undo');
  await waitFor("document.querySelectorAll('.page-card').length===4");
  assert.deepEqual(await pageIds(),original);
  await pageAction('delete');
  await waitFor("document.querySelectorAll('.page-card').length===3");
  assert.ok(!(await pageIds()).includes(current));
  await action('undo');
  await waitFor("document.querySelectorAll('.page-card').length===4");
  await action('view-mode');
  await reading(3);
  await action('organize-pages');
  await grid();
  console.log('All six mode transitions, current-page identity, editing and adding text without a tool switch, draft preservation, inserting three PDF pages, reordering, deleting and undo passed.');
}finally{close();}

import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtempSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {promisify} from 'node:util';
import {connectReader} from './reader-driver.mjs';

const exec=promisify(execFile);
const {evaluate,waitFor,key,send,close}=await connectReader(9235);
const open="document.querySelector('#print-settings')?.open";
const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const set=(selector,value)=>evaluate(`(()=>{
  const field=document.querySelector(${JSON.stringify(selector)});
  field.value=${JSON.stringify(value)};
  field.dispatchEvent(new Event('change'));
})()`);
async function shortcut(){
  await key('p','KeyP',80,2);
  await waitFor(open);
}
async function cancel(){
  await key('Escape','Escape',27);
  await waitFor("!document.querySelector('#print-settings')");
}
async function driverDialog(action,file=''){
  const app=path.resolve('output/verification/reader/app/pdf-toolkit.exe');
  const args=action==='save'?'-VirtualPdfPath $env:KOHARU_PRINT_OUTPUT':'-CancelPrinterPreferences';
  await exec('pwsh.exe',['-NoProfile','-Command',
    "$p=@(Get-Process pdf-toolkit | Where-Object Path -EQ $env:KOHARU_TEST_APP); if($p.Count -ne 1){throw 'Expected dedicated test app'}; & ./scripts/close-test-print-dialog.ps1 -AppProcessId $p[0].Id "+args],
    {env:{...process.env,KOHARU_TEST_APP:app,KOHARU_PRINT_OUTPUT:file},windowsHide:true,timeout:45000});
}
try{
  assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),'lab.dailyai.pdf-toolkit.reader.verification');
  await waitFor("document.querySelector('#reader-file-name')?.textContent==='reader-interactions' && document.querySelectorAll('.reader-paper').length===3");
  await shortcut();
  await click('#print-cancel');
  await waitFor("!document.querySelector('#print-settings')");
  await click('[data-action="print-current"]');
  await waitFor(open);
  assert.equal(await evaluate("document.querySelector('#print-scope').value"),'current');
  await set('#print-printer','Microsoft Print to PDF');
  await waitFor("document.querySelector('#print-printer').value==='Microsoft Print to PDF' && !document.querySelector('#print-submit').disabled");
  const out=mkdtempSync(path.resolve('output/verification/reader/print-settings-'));
  const dimensions=await evaluate(`(()=>{
    const dialog=document.querySelector('#print-settings');
    return {width:dialog.offsetWidth,height:dialog.offsetHeight,overflow:dialog.scrollWidth-dialog.clientWidth,
      preview:!!dialog.querySelector('canvas,iframe,img,object')};
  })()`);
  assert.ok(dimensions.width<=460 && dimensions.overflow===0 && !dimensions.preview);
  const {data}=await send('Page.captureScreenshot',{format:'png'});
  writeFileSync(path.join(out,'print-settings.png'),Buffer.from(data,'base64'));
  await click('#print-preferences');
  await driverDialog('preferences');
  await waitFor("!document.querySelector('#print-submit').disabled");
  await set('#print-scope','range');
  await set('#print-ranges','1-4');
  await click('#print-submit');
  assert.equal(await evaluate("document.querySelector('#print-ranges').validity.customError"),true);
  await set('#print-ranges','１、３');
  await evaluate("document.querySelector('#print-ranges').dispatchEvent(new Event('input'))");
  assert.equal(await evaluate("document.querySelector('#print-orientation').disabled"),false);
  await set('#print-orientation','2');
  assert.equal(await evaluate("document.querySelector('#print-printer').value"),'Microsoft Print to PDF');
  await click('#print-submit');
  const file=path.join(out,'range.pdf');
  await driverDialog('save',file);
  await exec('python',['-c','import sys,pymupdf as p; d=p.open(sys.argv[1]); assert len(d)==2; assert all(pg.rect.width>pg.rect.height and min(pg.get_pixmap().samples)<200 for pg in d)',file],{windowsHide:true});
  await click('[data-action="organize-pages"]');
  await waitFor("document.querySelector('.app-shell').dataset.mode==='edit'");
  await shortcut();await cancel();
  await click('[data-action="edit-text"]');
  await waitFor("document.querySelector('#dialog').open && document.querySelector('#text-editor-form')");
  await shortcut();await cancel();
  assert.equal(await evaluate("document.querySelector('#dialog').open"),true);
  await click('#text-view-mode');
  await waitFor("document.querySelector('.app-shell').dataset.mode==='view' && !document.querySelector('#dialog').open");
  console.log('Compact print settings passed for reading, editing text and organizing pages. Cancel, range validation and two landscape PDF pages verified.',out);
}finally{close();}

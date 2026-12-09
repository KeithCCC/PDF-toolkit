import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {promisify} from 'node:util';
import {connectReader} from './reader-driver.mjs';

const output=path.resolve('output/verification/reader');
const {evaluate,waitFor,key,closed,close}=await connectReader(9235);
const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const execute=promisify(execFile);
const page="Number(document.querySelector('#reader-page')?.value)";
const zoom="Number(document.querySelector('#reader-zoom')?.value)";
const restartFixture=path.join(output,'reader-history-restart.json');
const reportPath=path.join(output,'reader-history-report.json');

async function run(request) {
  for(let attempt=0;attempt<100;attempt++){
    const result=await evaluate(`window.__TAURI_INTERNALS__.invoke('dispatch',{request:${JSON.stringify(request)}}).catch(error=>({error}))`);
    if(!result?.error)return result;
    if(result.error.code!=='busy')throw Error(JSON.stringify(result.error));
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw Error('Backend stayed busy');
}

async function openFromWindows(file,count) {
  await execute(path.join(output,'app/pdf-toolkit.exe'),[file],{windowsHide:true});
  await waitFor(`document.querySelectorAll('.reader-paper').length===${count} && document.querySelector('.reader-paper img')?.naturalWidth>0`);
}

async function closeActive() {
  await click('.file-tab.active .file-tab-close');
  await waitFor("document.querySelector('.reader-empty') && !document.querySelector('#dialog').open");
}

async function showHistory() {
  await click('.reader-empty [data-action="recent"]');
  await waitFor("document.querySelector('#dialog').open && document.querySelector('.recent-list')");
}

async function selectEntry(file,remove=false) {
  const expected=JSON.stringify(file.toLowerCase());
  await evaluate(`(()=>{
    const entry=[...document.querySelectorAll('.recent-row')].find(row=>row.querySelector('small').textContent.toLowerCase()===${expected});
    entry.querySelectorAll('button')[${remove?1:0}].click();
  })()`);
}

const offset=()=>evaluate(`(()=>{
  const s=document.querySelector('.reader-scroll');
  const paper=s.querySelector('[data-reader-page="29"]');
  return (s.getBoundingClientRect().top-paper.getBoundingClientRect().top)/paper.clientHeight;
})()`);

async function setReadingPosition() {
  await evaluate(`(()=>{
    const input=document.querySelector('#reader-page');
    input.value='30';
    input.dispatchEvent(new Event('change'));
    const zoom=document.querySelector('#reader-zoom');
    zoom.value='175';
    zoom.dispatchEvent(new Event('change'));
  })()`);
  await waitFor(`${page}===30 && ${zoom}===175`);
  await evaluate(`(()=>{
    const scroll=document.querySelector('.reader-scroll');
    const paper=scroll.querySelector('[data-reader-page="29"]');
    scroll.scrollTop=paper.offsetTop + paper.clientHeight*.22;
  })()`);
  await waitFor(`${page}===30 && document.querySelector('[data-reader-page="29"] img')?.naturalWidth>0`);
  const savedOffset=await offset();
  assert.ok(Math.abs(savedOffset-.22)<.02,savedOffset);
  return savedOffset;
}

async function verifyHistory() {
  const directory=mkdtempSync(path.join(output,'history-'));
  const a=path.join(directory,'a','same-name.pdf');
  const b=path.join(directory,'b','same-name.pdf');
  for(const file of [a,b])mkdirSync(path.dirname(file));
  copyFileSync(path.join(output,'100-page-reader.pdf'),a);
  copyFileSync(path.join(output,'reader-search.pdf'),b);
  await run({op:'recent_enabled',enabled:true});
  await run({op:'recent_clear'});

  await openFromWindows(a,100);
  const savedOffset=await setReadingPosition();
  await click('#app-menu summary');
  await click('#app-menu [data-action="recent"]');
  await waitFor("document.querySelector('#dialog').open && document.querySelector('.recent-row')");
  await evaluate("document.querySelector('.reader-scroll').dataset.historyPrevious='true'");
  await selectEntry(a);
  await waitFor(`${page}===30 && document.querySelector('.reader-scroll')?.dataset.historyPrevious!== 'true'`);
  assert.equal(await evaluate("document.querySelectorAll('.file-tab-select').length"),1);
  assert.ok(Math.abs((await offset())-savedOffset)<.03);
  await closeActive();

  await openFromWindows(b,4);
  assert.equal(await evaluate(page),1);
  assert.notEqual(await evaluate(zoom),175);
  // All four pages fit on screen. The requested page can differ from the one at the top.
  await evaluate(`for (const [selector,value] of [['#reader-zoom','10'],['#reader-page','4']]){
    const input=document.querySelector(selector); input.value=value;input.dispatchEvent(new Event('change'));
  }`);
  await waitFor(`${page}===4 && ${zoom}===10`);
  await closeActive();
  await showHistory();
  await selectEntry(b);
  await waitFor(`${page}===4 && ${zoom}===10`);
  await closeActive();
  await showHistory();
  assert.equal(await evaluate("document.querySelectorAll('.recent-row strong').length"),2);
  await selectEntry(a);
  await waitFor(`${page}===30 && ${zoom}===175 && document.querySelector('[data-reader-page="29"] img')?.naturalWidth>0`);
  assert.ok(Math.abs((await offset())-savedOffset)<.03,'Reopened document lost its position within the page');

  const state=await run({op:'state'});
  const groupId=state.project.groups[0].id,tabId=state.activeTab;
  const copy=path.join(directory,'saved-copy.pdf');
  const candidate=await run({op:'prepare_document_save',tabId,groupId,saveAs:true});
  assert.equal(candidate.needsPath,true);
  await run({op:'commit_document_save',tabId,token:candidate.token,path:copy});
  await closeActive();
  renameSync(b,path.join(directory,'b','moved.pdf'));
  await showHistory();
  await selectEntry(b);
  await waitFor("document.querySelector('#dialog').open && document.querySelector('.recent-error').textContent.length>0");
  await selectEntry(b,true);
  await waitFor("document.querySelectorAll('.recent-row').length===2");
  await selectEntry(copy);
  await waitFor("document.querySelectorAll('.reader-paper').length===100 && document.querySelector('.reader-paper img')?.naturalWidth>0");
  await closeActive();
  copyFileSync(path.join(output,'reader-search.pdf'),a);
  await showHistory();
  await selectEntry(a);
  await waitFor(`document.querySelectorAll('.reader-paper').length===4 && ${page}===1`);
  await closeActive();

  await click('#app-menu summary');
  await click('#app-menu [data-action="settings"]');
  await waitFor("document.querySelector('#settings-recent')?.checked");
  await click('#settings-recent');
  await evaluate("document.querySelector('#settings-form').requestSubmit()");
  await waitFor("!document.querySelector('#dialog').open");
  assert.deepEqual(await run({op:'recent_list'}),{enabled:false,entries:[]});
  await openFromWindows(a,4);
  await closeActive();
  await showHistory();
  assert.equal(await evaluate("document.querySelectorAll('.recent-row').length"),0);
  await key('Escape','Escape',27);
  await waitFor("!document.querySelector('#dialog').open");
  await run({op:'recent_enabled',enabled:true});

  const report={passed:true,checks:['native file activation','page, zoom and within-page position restored','existing tab keeps its current position','same names kept separate','Save As destination recorded','moved file reports an error and can be removed','replacement opens at the beginning','history can be disabled']};
  if(process.argv.includes('--prepare-restart')){
    await openFromWindows(copy,100);
    const fraction=await setReadingPosition();
    writeFileSync(restartFixture,JSON.stringify({copy,fraction,report}));
    // Leave the PDF open and quit through the application's close handler to exercise its reading-position flush.
    void evaluate("window.__TAURI_INTERNALS__.invoke('plugin:event|emit_to',{target:{kind:'Window',label:'main'},event:'tauri://close-requested',payload:null})").catch(()=>{});
    await Promise.race([
      closed,
      new Promise((_,reject)=>setTimeout(()=>reject(Error('Reader did not shut down')),10000).unref()),
    ]);
    return;
  }
  writeFileSync(reportPath,JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
}

async function verifyAfterRestart() {
  const {copy,fraction,report}=JSON.parse(readFileSync(restartFixture,'utf8'));
  await showHistory();
  await selectEntry(copy);
  await waitFor(`${page}===30 && ${zoom}===175 && document.querySelector('[data-reader-page="29"] img')?.naturalWidth>0`);
  assert.ok(Math.abs((await offset())-fraction)<.03,'Restarted app lost the position within the page');
  await closeActive();
  report.checks.push('reading position restored after a full app restart');
  writeFileSync(reportPath,JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
}

try {
  assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),'lab.dailyai.pdf-toolkit.reader.verification');
  await waitFor("document.querySelector('.reader-empty [data-action=recent]') && !document.querySelector('#dialog').open");
  assert.equal((await run({op:'state'})).tabs.length,0);
  if(process.argv.includes('--after-restart'))await verifyAfterRestart();
  else await verifyHistory();
}finally{close();}

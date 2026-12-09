// Run against the separately identified local MSIX test build with its diagnostics enabled.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {connectReader} from './reader-driver.mjs';

const exec=promisify(execFile);
const {waitFor,evaluate,close}=await connectReader(9225);
async function run(request){
  for(let attempt=0;attempt<100;attempt++){
    const result=await evaluate(`window.__TAURI_INTERNALS__.invoke('dispatch',{request:${JSON.stringify(request)}}).catch(error=>({error}))`);
    if(!result?.error)return result;
    if(result.error.code!=='busy')throw Error(JSON.stringify(result.error));
    await new Promise(r=>setTimeout(r,100));
  }
  throw Error('Test channel stayed busy');
}
const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const artifact=JSON.parse(readFileSync('output/msix/Test/artifact.json','utf8').replace(/^\uFEFF/,''));
assert.equal(artifact.Identity,'KoharuPDF.Verification');
const app=path.join(artifact.Stage,'pdf-toolkit.exe');
const output=mkdtempSync(path.resolve('output/msix/Test/workflow-'));
let requests=0;
const server=createServer((request,response)=>{
  if(request.url==='/koharu-link-test')requests++;
  response.end('Koharu PDF local test');
});
try{
  assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),'lab.dailyai.pdf-toolkit.msix.verification');
  const info=await run({op:'settings'});
  assert.equal(info.channel,'msix-test');
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const webTarget='http://127.0.0.1:'+server.address().port+'/koharu-link-test';
  for(const [index,language] of ['ja','en'].entries()){
    const name='Koharu-'+language;
    const file=path.join(output,name+'.pdf');
    await exec('python',['-c',`import sys,pymupdf as p
with p.open(sys.argv[1]) as d:
 for page in d:
  for link in page.get_links():
   if link.get('uri') == 'http://127.0.0.1:39274/koharu-link-test':
    link['uri']=sys.argv[3]
    page.update_link(link)
 d.set_toc([[1,'First',1],[2,'本文',2]])
 d.save(sys.argv[2])`,path.resolve('crates/core/tests/fixtures/reader-interactions.pdf'),file,webTarget],{windowsHide:true});
    await run({op:'save_settings',settings:{...info.settings,language}});
    await evaluate('setTimeout(()=>location.reload(),0)');
    await waitFor(`document.documentElement.lang==='${language}' && document.querySelector('#main')`);
    await waitFor("document.querySelector('#reader-file-name') && document.querySelector('#dialog')");
    if(await evaluate("document.querySelector('#dialog').open && !!document.querySelector('#recover-project')"))
      await click('#dialog [data-action="close-dialog"]');
    await exec(app,[file],{windowsHide:true});
    await waitFor(`document.querySelector('#reader-file-name')?.textContent==='${name}' && document.querySelector('.reader-paper img')?.naturalWidth>0`);
    // Close and open the PDF from its history row through the usual UI.
    await click('.file-tab.active .file-tab-close');
    await waitFor("!document.querySelector('.file-tab.active') || !document.querySelector('.file-tab.active').textContent.includes('"+name+"')");
    await click('#app-menu-commands [data-action="recent"]');
    await waitFor("document.querySelector('.recent-row strong')?.textContent==='"+name+".pdf'");
    await click('.recent-row button');
    await waitFor(`document.querySelector('#reader-file-name')?.textContent==='${name}' && document.querySelector('.reader-paper img')?.naturalWidth>0`);
    if(await evaluate("document.querySelector('#toggle-reader-nav').getAttribute('aria-expanded')!=='true'"))await click('#toggle-reader-nav');
    await click('#reader-outline-tab');
    await waitFor("document.querySelectorAll('#reader-outline li button').length===2");
    await click('#reader-outline li li button');
    await waitFor("document.querySelector('#reader-page').value==='2' && document.querySelector('[data-reader-page=\"1\"] .reader-glyph[data-pdf-bounds]')");
    await evaluate(`(()=>{
      const glyph=document.querySelector('[data-reader-page="1"] .reader-glyph[data-pdf-bounds]');
      const range=document.createRange();range.selectNodeContents(glyph);
      const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
      glyph.dispatchEvent(new KeyboardEvent('keydown',{key:'ContextMenu',bubbles:true}));
    })()`);
    await waitFor("document.querySelector('[data-command=\"highlight-selection\"]')");
    await click('[data-command="highlight-selection"]');
    await waitFor("document.querySelector('.reader-highlight-hit') && document.querySelector('#busy').hidden");
    await click('[data-action="save-pdf"]');
    await waitFor("!document.querySelector('.file-tab.active .file-tab-select span') && document.querySelector('#busy').hidden");
    const {stdout}=await exec('python',['-c','import sys,pymupdf as p; d=p.open(sys.argv[1]); print(sum(a.type[1]=="Highlight" for a in d[1].annots()))',file],{windowsHide:true});
    assert.equal(stdout.trim(),'1');
    await waitFor("document.querySelector('#reader-page')?.value==='2'");
    await click('[data-action="print-current"]');
    await waitFor("document.querySelector('#print-settings')?.open && document.querySelector('#print-scope').value==='current'");
    assert.ok((await evaluate("document.querySelector('#print-scope').selectedOptions[0].textContent")).includes('(2)'));
    await evaluate("const printer=document.querySelector('#print-printer');printer.value='Microsoft Print to PDF';printer.dispatchEvent(new Event('change'));");
    await waitFor("document.querySelector('#print-printer').value==='Microsoft Print to PDF' && !document.querySelector('#print-submit').disabled");
    await click('#print-submit');
    const printed=path.join(output,language+'-printed.pdf');
    await exec('pwsh.exe',['-NoProfile','-Command',
      "$p=@(Get-Process -Name pdf-toolkit | Where-Object Path -EQ $env:KOHARU_VERIFY_APP); if($p.Count -ne 1){throw 'Expected one test process'}; & ./scripts/close-test-print-dialog.ps1 -AppProcessId $p[0].Id -VirtualPdfPath $env:KOHARU_VERIFY_OUTPUT"],
      {env:{...process.env,KOHARU_VERIFY_APP:app,KOHARU_VERIFY_OUTPUT:printed},windowsHide:true,timeout:45000});
    await waitFor("document.querySelector('#busy').hidden && !document.querySelector('dialog[open]')");
    const printCheck=await exec('python',['-c','import sys,pymupdf as p; d=p.open(sys.argv[1]); assert len(d)==1; assert min(d[0].get_pixmap().samples)<100',printed],{windowsHide:true});
    assert.equal(printCheck.stderr,'');
    await evaluate("const i=document.querySelector('#reader-page');i.value='1';i.dispatchEvent(new Event('change'));");
    const link='[data-web-link][title^="http://127.0.0.1"]';
    await waitFor(`document.querySelector(${JSON.stringify(link)})`);
    await click(link);
    for(let n=0;requests<=index && n<60;n++)await new Promise(r=>setTimeout(r,150));
    assert.equal(requests,index+1);
    assert.ok(existsSync(path.join(path.dirname(info.recoveryPath),'recent.json')));
    assert.equal(await evaluate("document.querySelector('#reader-page').value"),'1');
    await click('.file-tab.active .file-tab-close');
    await waitFor("document.querySelector('.reader-empty')");
  }
  await run({op:'save_settings',settings:info.settings});
  writeFileSync(path.join(output,'results.json'),JSON.stringify({languages:['ja','en'],channel:info.channel,requests,history:path.join(path.dirname(info.recoveryPath),'recent.json')},null,2));
  console.log('MSIX test-stage bilingual reader acceptance passed',output);
}finally{server.close();close();}

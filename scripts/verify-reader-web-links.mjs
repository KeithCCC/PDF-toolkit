import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {connectReader} from './reader-driver.mjs';

const {evaluate,waitFor,send,key,close}=await connectReader(9235);
const origin='http://127.0.0.1:39274';
const target=origin+'/koharu-link-test';
const selector='button[data-web-link][title="'+target+'"]';
const find=`document.querySelector(${JSON.stringify(selector)})`;
const hits=[];
const server=createServer((req,res)=>{
  if(req.url==='/koharu-link-test' && req.method==='GET')hits.push(req.headers['user-agent']);
  res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
  res.end('Koharu PDF link verification');
});
async function run(request){
  for(let i=0;i<100;i++){
    const result=await evaluate(`window.__TAURI_INTERNALS__.invoke('dispatch',{request:${JSON.stringify(request)}}).then(value=>({value}),error=>({error}))`);
    if(!result.error)return result.value;
    if(result.error.code!=='busy')throw Error(result.error.message);
    await delay(100);
  }
  throw Error('Desktop remained busy');
}
const clickTab=id=>evaluate(`document.querySelector('.file-tab-select[data-id="${id}"]').click()`);

try{
  assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),'lab.dailyai.pdf-toolkit.reader.verification');
  server.listen(39274,'127.0.0.1');await once(server,'listening');
  await waitFor(find);
  assert.equal(await evaluate("document.querySelectorAll('[data-reader-page=\"0\"] [data-web-link]').length"),2);
  assert.equal(await evaluate("!!document.querySelector('[data-web-link][title^=\"https://example.org/\"]')"),true);
  const before=await run({op:'state'});
  assert.equal(before.project.groups[0].name,'reader-interactions');
  const group=before.project.groups[0];
  const content=await run({op:'reader_page_content',groupId:group.id,index:0});
  const link=content.webLinks.find(item=>item.url===target);
  const request={op:'open_web_link',tabId:before.activeTab,groupId:group.id,pageId:group.pages[0].id,linkId:link.linkId};
  await evaluate(`${find}.scrollIntoView({block:'center'})`);
  const point=await evaluate(`(()=>{const b=${find}.getBoundingClientRect();return {x:b.left+b.width*.35,y:b.top+b.height*.5};})()`);
  const pointer=(type,params)=>send('Input.dispatchMouseEvent',{type,...params});
  await pointer('mousePressed',{...point,button:'left',clickCount:1});
  await pointer('mouseMoved',{...point,x:point.x+15,button:'left',buttons:1});
  await pointer('mouseReleased',{...point,x:point.x+15,button:'left',clickCount:1});
  await key('Escape','Escape',27);
  await evaluate('getSelection().removeAllRanges()');
  await delay(500);assert.equal(hits.length,0,'Dragging across a web link launched a browser');

  // Change the active tab in the backend while retaining the original DOM callback.
  const other=await run({op:'open_document',path:path.resolve('output/verification/reader/reader-search.pdf')});
  await assert.rejects(run(request),/no longer active/i);
  await evaluate(`${find}.click()`);
  await delay(400);assert.equal(hits.length,0,'A stale tab activated its web link');
  await send('Page.reload');
  await waitFor(`document.querySelector('.file-tab-select[data-id="${before.activeTab}"]')`);
  await clickTab(before.activeTab);await waitFor(find);
  await evaluate(`window.koharuOldLink=${find}`);
  await clickTab(other.activeTab);
  await waitFor("document.querySelectorAll('.reader-paper').length===4");
  await clickTab(before.activeTab);await waitFor(find);
  assert.equal(await evaluate('window.koharuOldLink.isConnected'),false);
  await evaluate('window.koharuOldLink.click()');
  await delay(400);assert.equal(hits.length,0,'A remounted page activated a detached link');
  await evaluate(`${find}.scrollIntoView({block:'center'})`);
  // Highlight a glyph that is also part of the link, then click the shared area.
  await evaluate(`(()=>{
    const button=${find},box=button.getBoundingClientRect();
    const glyph=[...button.parentElement.querySelectorAll('.reader-glyph')].find(g=>{
      const r=g.getBoundingClientRect();
      return r.width && r.left>=box.left && r.right<=box.right && (r.top+r.bottom)/2>=box.top && (r.top+r.bottom)/2<=box.bottom;
    });
    const range=new Range();range.selectNodeContents(glyph);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
    glyph.dispatchEvent(new KeyboardEvent('keydown',{key:'ContextMenu',bubbles:true}));
  })()`);
  await waitFor("document.querySelector('[data-command=highlight-selection]')");
  await evaluate("document.querySelector('[data-command=highlight-selection]').click()");
  await waitFor("document.querySelector('[data-reader-page=\"0\"] .reader-highlight-hit')");
  const click=await evaluate(`(()=>{
    const hit=document.querySelector('.reader-highlight-hit');hit.scrollIntoView({block:'center'});
    const b=hit.getBoundingClientRect();const x=b.left+b.width/2,y=b.top+b.height/2;
    if(!document.elementFromPoint(x,y)?.closest('.reader-glyph'))throw Error('Expected a glyph under the overlapping link');
    return {x,y};
  })()`);
  await pointer('mousePressed',{...click,button:'left',clickCount:1});
  await pointer('mouseReleased',{...click,button:'left',clickCount:1});
  for(let i=0;!hits.length && i<100;i++)await delay(100);
  await delay(500);
  assert.equal(hits.length,1,'The default browser should request the local link exactly once');
  assert.ok(hits[0]);
  assert.equal(await evaluate("!!document.querySelector('[data-command=delete-highlight]')"),false,'Opening a highlighted link also opened its editing menu');
  assert.equal((await run({op:'state'})).activeTab,before.activeTab);
  console.log('Default browser requested the local PDF link once. Drag, stale tab and detached link produced zero requests.');
}finally{
  close();
  if(server.listening)await new Promise(resolve=>server.close(resolve));
}

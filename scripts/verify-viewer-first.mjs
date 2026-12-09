// Run against the built frontend in an isolated Chromium tab with mock Tauri IPC.
// Start a static server for dist/ and pass its URL and a CDP port.
import assert from 'node:assert/strict';
const [url='http://127.0.0.1:3000/',port='9236',locale='ja']=process.argv.slice(2);
const tabs=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const socket=new WebSocket(tabs.find(tab=>tab.type==='page').webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
let sequence=0;
const pending=new Map();
socket.onmessage=event=>{
  const response=JSON.parse(event.data);
  const request=pending.get(response.id);
  if(!request)return;
  pending.delete(response.id);
  if(response.error)request.reject(Error(JSON.stringify(response.error)));
  else request.resolve(response.result);
};
const send=(method,params={})=>new Promise((resolve,reject)=>{
  const id=++sequence;
  pending.set(id,{resolve,reject});
  socket.send(JSON.stringify({id,method,params}));
});
const evaluate=async expression=>{
  const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  assert.equal(result.exceptionDetails,undefined,JSON.stringify(result.exceptionDetails));
  return result.result.value;
};
async function wait(expression){
  for(let attempt=0;attempt<100;attempt++){
    if(await evaluate(expression))return;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.fail(expression);
}
const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
async function key(key,code,windowsVirtualKeyCode,modifiers=0){
  for(const type of ['keyDown','keyUp']){
    await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode,modifiers});
  }
}
function mock(language,office) {
  const bitmap = color=>`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="820"><rect width="600" height="820" fill="${color}"/></svg>`)}`;
  const ids=['long','short'];
  const documents=Object.fromEntries(ids.map(id=>[id,{
    mode:'view',active_group:'g',dirty:false,undo:[],redo:[],
    groups:[{id:'g',name:id,pdf_settings:{mode:'off',target_mb:'10',protect:false},
      pages:Array.from({length:id==='long'?100:3},(_,i)=>({
        id:`p${i}`,source:id,index:i,width:600,height:820,rotation:0,comments:[],
        text_edits:{boxes:[],replacements:[]},
      }))}],
  }]));
  const extra=structuredClone(documents.short.groups[0]);
  extra.pages.forEach(page=>{page.id='extra-'+page.id;});
  documents.long.groups.push({...extra,id:'g2',name:'second group'});
  let tab='long';
  const caps={view:true,copy_text:true,assemble:true,annotate:true,modify_text:true};
  const snapshot=()=>{
    const d=documents[tab];
    return {activeTab:tab, tabs:ids.map(id=>({id,name:id,mode:documents[id].mode,dirty:documents[id].dirty})),
      document:{mode:d.mode,active_group:d.active_group,capabilities:caps,outputs:{}},
      project:{groups:d.groups},names:{long:'Synthetic',short:'Synthetic 2'},canUndo:!!d.undo.length,
      canRedo:!!d.redo.length,dirty:d.dirty,dirtyGroups:d.dirty?[d.active_group]:[]};
  };
  window.viewerTest={office,search:[],operations:[],renders:[],picker:null};
  window.isTauri=true;
  window.__TAURI_INTERNALS__={
    metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},
    transformCallback:()=>1,
    invoke:async (command,payload)=>{
      if(command==='plugin:dialog|open')return window.viewerTest.picker;
      if(command==='merge_inbox')return {requests:[],errors:[]};
      if(command!=='dispatch')return null;
      const request=payload.request;
      const {op}=request;
      window.viewerTest.operations.push(op);
      const d=documents[tab];
      const pages=d.groups.find(group=>group.id===d.active_group).pages;
      const page=pages.find(page=>page.id===(request.pageId??request.id));
      switch(op){
        case 'settings':return {settings:{language,theme:'light',autosave:true,shell_enabled:false}};
        case 'state':return snapshot();
        case 'detect':return {word:window.viewerTest.office,excel:false};
        case 'pending_activations':return {requests:[]};
        case 'set_mode':d.mode=request.mode;d.active_group=request.groupId??d.active_group;return snapshot();
        case 'active_document':d.active_group=request.groupId;return snapshot();
        case 'switch_tab':tab=request.tabId;return snapshot();
        case 'render_document_page':window.viewerTest.renders.push(request);return bitmap('white');
        case 'document_outline':return [{name:null,items:[{title:'Chapter',target:{pageId:'p95',point:null},children:[{title:'Section',target:{pageId:'p1',point:[.1,.4]},children:[]}]}]}];
        case 'thumbnail':return bitmap(page.text_edits.boxes.length?'red':'white');
        case 'reader_page_content':return request.index===0?{
          glyphs:[...'日本語'].map((text,i)=>({text,rect:[.1+i*.038,.1,.038,.04],angle:0})),
          links:[{rect:[.1,.2,.12,.04],pageId:'p1',x:0,y:.4}],
        }:{glyphs:[],links:[]};
        case 'search_document_pages':{
          window.viewerTest.search.push([tab,request.groupId,request.start]);
          const end=Math.min(request.start+16,request.end);
          const matches=[1,97].filter(i=>i>=request.start&&i<end).map(i=>({
            pageId:`p${i}`,rectangles:[[.2,.4,.1,.05]],
          }));
          return {matches,nextPage:end<request.end?end:null};
        }
        case 'layout_text_draft':{
          const {text,style,width,height}=request.box, advance=style.font_size/2;
          const rows=[];let start=0, line='';
          const finish=()=>{
            rows.push({text:line,start,x:0,baseline:style.font_size*(1+rows.length*1.35),advances:[0,...[...line].map((_,i)=>(i+1)*advance)]});
            start+=line.length;line='';
          };
          for(const ch of text){
            if(ch==='\n'){finish();start++;continue;}
            if((line.length+1)*advance>width)finish();
            line+=ch;
          }
          finish();
          if(rows.length*style.font_size*1.35>height)throw Error('Text overflows the box');
          return rows;
        }
        case 'render_text_edit_background':return bitmap('white');
        case 'available_fonts':return [{id:'Helvetica',family:'Helvetica'},{id:'noto-sans-jp',family:'Noto Sans JP'}];
        case 'inspect_text':return {regions:[],edits:page.text_edits,unresolvedFonts:[]};
        case 'upsert_text_box':
        case 'delete':
          if(op==='upsert_text_box' && window.viewerTest.delayCommit)await new Promise(resolve=>window.viewerTest.finishCommit=resolve);
          d.undo.push(structuredClone(d.groups));
          if(op==='delete'){
            window.viewerTest.deleted=request.ids;
            for(const group of d.groups)group.pages=group.pages.filter(item=>!request.ids.includes(item.id));
          }else page.text_edits.boxes.push(request.box);
          d.dirty=true;
          return snapshot();
        case 'undo':d.redo.push(d.groups);d.groups=d.undo.pop();return snapshot();
        case 'redo':d.undo.push(d.groups);d.groups=d.redo.pop();return snapshot();
        case 'comment':return snapshot();
        case 'prepare_office':return {preview:bitmap('white'),pages:1};
        case 'set_output_settings':return snapshot();
        case 'prepare_export':return {names:['synthetic.pdf'],reports:[{met_target:true,warnings:[],original_bytes:1000,final_bytes:900,target_bytes:null}],pageCounts:[1],previews:[],token:'test'};
        case 'output_preview':return {before:bitmap('white'),after:bitmap('white')};
        default:return null;
      }
    },
  };
}
const ready="document.querySelector('.reader-scroll')";
const pageValue="Number(document.querySelector('#reader-page')?.value)";
const position="document.querySelector('.reader-scroll').scrollTop";
const mode="document.querySelector('.app-shell').dataset.mode";
try{
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1180,height:820,deviceScaleFactor:1,mobile:false});
  const injected=await send('Page.addScriptToEvaluateOnNewDocument',{source:`(${mock})(${JSON.stringify(locale)},true)`});
  await send('Page.navigate',{url});
  await wait('document.querySelectorAll(".reader-paper").length===100');
  const modeButton='[data-action=organize-pages]';
  const modeX=await evaluate(`document.querySelector('${modeButton}').getBoundingClientRect().left`);
  assert.equal(await evaluate(`document.querySelector('${modeButton}').textContent`),locale==='ja'?'ページ整理':'Page organization');
  const stripPosition=selector=>evaluate(`(()=>{const r=document.querySelector('${selector} .mode-switch').getBoundingClientRect();return [r.left,r.top]})()`);
  const readingStrip=await stripPosition('.primary-toolbar');
  async function checkGuide(scope,active){
    assert.equal(await evaluate(`document.querySelector('${scope} .mode-guide').matches(':popover-open')`),false);
    await click(scope+' .mode-guide-trigger');
    await wait(`document.querySelector('${scope} .mode-guide').matches(':popover-open')`);
    assert.equal(await evaluate(`document.querySelector('${scope} .mode-guide-trigger').getAttribute('aria-label')`),locale==='ja'?'モードの切り替え方':'How to switch modes');
    assert.equal(await evaluate(`document.querySelectorAll('${scope} .mode-guide dd').length`),3);
    await key('Escape','Escape',27);
    assert.equal(await evaluate(`!!document.querySelector('.mode-guide:popover-open')`),false);
    assert.equal(await evaluate(`document.querySelector('${scope} [aria-pressed=true][data-workspace-mode]')?.dataset.workspaceMode`),active);
  }
  await checkGuide('.primary-toolbar','reading');
  await evaluate(`${ready}.focus()`);
  const before=await evaluate(position);
  await key('PageDown','PageDown',34);
  await wait(`${position}>${before}`);
  assert.equal(await evaluate(`${position}-${before}`),await evaluate(`${ready}.clientHeight-48`));
  await key('PageUp','PageUp',33);
  await wait(`${position}===${before}`);
  await click('#reader-next');
  await wait(`${pageValue}===2`);
  await click('#reader-prev');
  await wait('document.querySelector(".reader-glyph")');
  const glyph=await evaluate(`(() => {
    const glyphs=[...document.querySelectorAll('.reader-glyph')];
    const first=glyphs[0].getBoundingClientRect(), last=glyphs.at(-1).getBoundingClientRect();
    return {start:first.left+1,end:last.right-1,y:first.top+first.height/2};
  })()`);
  for(const [type,x] of [['mousePressed',glyph.start],['mouseMoved',(glyph.start+glyph.end)/2],['mouseMoved',glyph.end],['mouseReleased',glyph.end]]){
    await send('Input.dispatchMouseEvent',{type,x,y:glyph.y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
  }
  assert.equal(await evaluate("getSelection().toString()"),'日本語');
  assert.equal(await evaluate(`(()=>{
    const transfer=new DataTransfer();
    document.querySelector('.reader-glyph').dispatchEvent(new ClipboardEvent('copy',{clipboardData:transfer,bubbles:true,cancelable:true}));
    return transfer.getData('text/plain');
  })()`),'日本語');
  await click('.reader-page-link');
  await wait(`${pageValue}===2`);
  assert.equal(await evaluate("document.querySelector('.reader-thumbnails').hidden"),true);
  assert.equal(await evaluate("viewerTest.renders.filter(request=>request.width===192).length"),0);
  await click('#toggle-reader-nav');
  await evaluate("const p=document.querySelector('#reader-page');p.value=96;p.dispatchEvent(new Event('change'));void 0");
  await wait(`${pageValue}===96`);
  assert.ok(await evaluate(`(()=>{
    const nav=document.querySelector('.reader-thumbnails').getBoundingClientRect();
    const active=document.querySelector('[aria-current=page]').getBoundingClientRect();
    return nav.width>0 && active.top>=nav.top && active.bottom<=nav.bottom;
  })()`));
  await wait('document.querySelector(\'[data-reader-go="95"] img\')?.naturalWidth>0');
  assert.ok(await evaluate("viewerTest.renders.filter(request=>request.width===192).length<24"));
  await click('#reader-outline-tab');
  await wait("document.querySelector('#reader-outline li li button')?.textContent==='Section'");
  await evaluate("document.querySelector('#reader-outline li li button').focus()");
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await wait(`${pageValue}===2 && document.activeElement.getAttribute('aria-current')==='location'`);
  await click('#reader-pages-tab');
  await click('[data-reader-go="95"]');
  await wait(`${pageValue}===96`);
  await key('f','KeyF',70,2);
  await evaluate("const q=document.querySelector('#reader-search-query');q.value='Koharu';q.dispatchEvent(new Event('input'));void 0");
  await key('Enter','Enter',13);
  await wait(`${pageValue}===98`);
  assert.equal(await evaluate('viewerTest.search[0][2]'),95);
  await key('F3','F3',114);
  await wait(`${pageValue}===2`);
  await key('Escape','Escape',27);
  assert.equal(await evaluate(`document.activeElement===${ready}`),true);
  await click('#reader-zoom-toggle');
  await wait("document.querySelector('#reader-zoom-panel').matches(':popover-open')");
  await click('#reader-plus');
  await key('Escape','Escape',27);
  const zoom=await evaluate("document.querySelector('#reader-zoom').value");
  const readingPosition=await evaluate(position);
  await click(modeButton);
  await wait(`${mode}==='edit'`);
  assert.equal(await evaluate(`document.querySelector('${modeButton}').getBoundingClientRect().left`),modeX);
  assert.equal(await evaluate(`document.querySelector('${modeButton}').textContent`),locale==='ja'?'ページ整理':'Page organization');
  await checkGuide('.primary-toolbar','pages');
  await click('[data-action=edit-text]');
  await wait("document.querySelector('.text-page') && document.querySelector('#text-page-image')?.src");
  const editingStrip=await stripPosition('#dialog');
  assert.ok(editingStrip.every((v,i)=>Math.abs(v-readingStrip[i])<=1),JSON.stringify({readingStrip,editingStrip}));
  await checkGuide('#dialog','text');
  const modes=locale==='ja'?['閲覧','文字編集','ページ整理']:['Reading','Text editing','Page organization'];
  for(const selector of ['.primary-toolbar .mode-switch','#dialog .mode-switch']){
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('${selector} button')].map(button=>button.textContent)`),modes);
  }
  assert.equal(await evaluate("document.querySelector('#text-edit-mode').getAttribute('aria-pressed')"),'true');
  await evaluate(`(()=>{
    const surface=document.querySelector('.text-page'), r=surface.getBoundingClientRect();
    surface.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.x+60,clientY:r.y+60}));
  })()`);
  await wait("!document.querySelector('#text-controls').disabled");
  assert.equal(await evaluate("document.activeElement.matches('.text-page #text-content')"),true,'Clicking the PDF must focus the on-page text editor');
  // Invalid/overflowing drafts display the native, scrollable textarea. Keep its native hit testing.
  await send('Input.insertText',{text:Array.from({length:30},(_,i)=>'line '+i).join(String.fromCharCode(10))});
  await wait("document.querySelector('#text-layout-note').textContent.includes('overflows')");
  const lastLine=await evaluate("(()=>{const input=document.querySelector('#text-content');input.scrollTop=input.scrollHeight;const r=input.getBoundingClientRect();return {x:r.left+8,y:r.bottom-8}})()");
  for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...lastLine});
  assert.ok(await evaluate("document.querySelector('#text-content').selectionStart>160"),'Pointer selects the visible scrolled line');
  await evaluate("document.querySelector('#text-content').value='';document.querySelector('#text-content').dispatchEvent(new Event('input'))");
  await send('Input.insertText',{text:'1234567890'.repeat(4)});
  await wait("document.querySelectorAll('.inline-frame.projected svg text').length===2");
  await evaluate("document.activeElement.setSelectionRange(5,5)");
  await key('End','End',35);
  assert.equal(await evaluate("document.activeElement.selectionStart"),30);
  await key('Home','Home',36);
  assert.equal(await evaluate("document.activeElement.selectionStart"),0,'Home returns to the start of the same visual row');
  await evaluate("document.querySelector('#text-content').value='';document.querySelector('#text-content').dispatchEvent(new Event('input'))");
  const startTyping=await evaluate("viewerTest.operations.length");
  await send('Input.insertText',{text:'on-page input'});
  assert.equal(await evaluate("document.activeElement.value"),'on-page input');
  await wait("document.querySelector('.inline-frame.projected svg text')?.textContent==='on-page input'");
  assert.deepEqual(await evaluate("viewerTest.operations.slice("+startTyping+").filter(op=>['thumbnail','upsert_text_box','apply_text_edit'].includes(op))"),[]);
  await key('z','KeyZ',90,2);
  assert.equal(await evaluate("document.activeElement.value"),'');
  await send('Input.insertText',{text:'Draft before opening guide'});
  await checkGuide('#dialog','text');
  assert.equal(await evaluate("document.querySelector('#text-content').value"),'Draft before opening guide');
  assert.equal(await evaluate("document.querySelector('#dialog').open"),true);
  await evaluate(`(()=>{
    const input=document.querySelector('#text-content');
    input.value='IME 日本語';
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    document.querySelector('#dialog').dispatchEvent(new Event('cancel',{cancelable:true}));
  })()`);
  assert.equal(await evaluate("document.querySelector('#dialog').open"),true);
  await evaluate("document.querySelector('#text-content').dispatchEvent(new CompositionEvent('compositionend'))");
  await evaluate("viewerTest.delayCommit=true;document.querySelector('#text-content').focus()");
  await key('Escape','Escape',27);
  await wait("typeof viewerTest.finishCommit==='function'");
  assert.equal(await evaluate("document.querySelector('#text-content').readOnly"),true);
  await send('Input.insertText',{text:'late'});
  assert.equal(await evaluate("document.querySelector('#text-content').value"),'IME 日本語');
  await evaluate("viewerTest.delayCommit=false;viewerTest.finishCommit()");
  await wait("!document.querySelector('#dialog').open && document.querySelector('.page-card.selected') && document.querySelector('#pdf-save-status').textContent.length");
  await click('.page-card.selected + .page-menu-trigger');
  await click('[data-command=page-comments]');
  await wait("document.querySelector('.preview-paper img').src.includes('red')");
  await click('[data-action=preview-edit-text]');
  await wait("document.querySelector('#text-discard-input')");
  await click('#text-discard-input');
  await wait("document.querySelector('.preview-paper img')?.src.includes('red')");
  await key('Escape','Escape',27);
  await click('[data-action=undo]');
  await wait("document.querySelector('.page-card.selected img').src.includes('white')");
  await click('[data-action=redo]');
  await wait("document.querySelector('.page-card.selected img').src.includes('red')");
  await click('[data-action=view-mode]');
  await wait(`${mode}==='view' && Math.abs(${position}-${readingPosition})<2`);
  assert.equal(await evaluate("document.querySelector('#reader-zoom').value"),zoom);
  assert.equal(await evaluate("document.querySelector('#reader-search-query').value"),'Koharu');
  await wait('viewerTest.search.length>8');
  await click('[data-action=export]');
  await wait("document.querySelector('#dialog').open");
  await key('Escape','Escape',27);
  assert.equal(await evaluate(mode),'view');
  await click('[data-action=export]');
  await wait("document.querySelector('#prepare-export')");
  await click('#prepare-export');
  await wait("document.querySelector('#finish-export') && document.querySelector('#dialog').open");
  assert.equal(await evaluate(mode),'view');
  await click('#finish-export');
  await wait("!document.querySelector('#dialog').open");
  await click('[data-action=office]');
  await evaluate("viewerTest.picker='synthetic.docx'");
  await click('[data-action=office]');
  await wait("document.querySelector('#accept-office') && document.querySelector('#dialog').open");
  await key('Escape','Escape',27);
  await wait("viewerTest.operations.includes('discard_office')");
  assert.equal(await evaluate(mode),'view');
  assert.ok(Math.abs(await evaluate(position)-readingPosition)<2);
  await click('.file-tab-select[data-id=short]');
  await wait('document.querySelectorAll(".reader-paper").length===3');
  assert.equal(await evaluate("document.querySelector('#reader-search-query').value"),'');
  await click('.file-tab-select[data-id=long]');
  await wait('document.querySelectorAll(".reader-paper").length===100');
  assert.equal(await evaluate("document.querySelector('#reader-search-query').value"),'Koharu');
  await evaluate("const group=document.querySelector('#reader-document');group.value='g2';group.dispatchEvent(new Event('change'));void 0");
  await wait('document.querySelectorAll(".reader-paper").length===3');
  assert.equal(await evaluate("document.querySelector('#reader-search-query').value"),'');
  await click(modeButton);
  await wait(`${mode}==='edit'`);
  await evaluate("document.querySelector('.page-card[data-id=p0]').focus()");
  await key('ArrowRight','ArrowRight',39);
  await key('ArrowRight','ArrowRight',39,8);
  await evaluate("document.querySelector('.page-card[data-id=p4]').dispatchEvent(new MouseEvent('click',{ctrlKey:true,bubbles:true}))");
  assert.equal(await evaluate("document.querySelectorAll('.page-card.selected').length"),3);
  await key('Delete','Delete',46);
  await wait("viewerTest.deleted?.length===3");
  assert.deepEqual(await evaluate('viewerTest.deleted'),['p1','p2','p4']);
  await evaluate("document.querySelector('.page-card[data-id=extra-p1]').focus()");
  await key('Enter','Enter',13);
  await wait("document.querySelector('#reader-document').value==='g2' && document.querySelector('#reader-page')?.value==='2' && document.activeElement.matches('.reader-scroll')");
  await evaluate("const zoom=document.querySelector('#reader-zoom');zoom.value='10';zoom.dispatchEvent(new Event('change'))");
  await click(modeButton);
  await wait(`${mode}==='edit'`);
  await evaluate("document.querySelector('.page-card[data-id=extra-p2]').focus()");
  await key('Enter','Enter',13);
  await wait("document.querySelector('#reader-page')?.value==='3' && document.querySelector('#reader-zoom').value==='10'");
  await send('Page.removeScriptToEvaluateOnNewDocument',injected);
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`(${mock})(${JSON.stringify(locale)},false)`});
  await send('Page.reload',{ignoreCache:true});
  await wait("document.querySelectorAll('.reader-paper').length===100 && document.querySelector('[data-action=office]').disabled");
  await click('[data-action=office]');
  assert.equal(await evaluate(mode),'view');
  // Resize after navigation checks so reader layout restoration cannot move their scroll anchor.
  for(const width of [400,901,940,1000,1101]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:820,deviceScaleFactor:1,mobile:false});
    const bounds=await evaluate(`(() => {
      const rect=document.querySelector('.primary-toolbar .mode-strip').getBoundingClientRect();
      return {left:rect.left,right:rect.right,menu:document.querySelector('#app-menu').getBoundingClientRect().right};
    })()`);
    assert.ok(bounds.left>=0 && bounds.right<=width,`Mode strip at ${width}px: ${JSON.stringify(bounds)}`);
    assert.ok(bounds.menu<=width,`App menu at ${width}px: ${bounds.menu}`);
  }
  console.log(`Viewer-first Chromium regressions passed (${locale}).`);
}finally{socket.close();}

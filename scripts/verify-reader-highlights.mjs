import assert from 'node:assert/strict';
import {connectReader} from './reader-driver.mjs';

// Start with reader-search.pdf in the isolated verification channel.
const {evaluate,waitFor,key,close}=await connectReader(9235);
const snapshot="window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'state'}})";
const pages=`(await ${snapshot}).project.groups[0].pages`;
const active="document.querySelector('.app-shell').dataset.mode==='view' && document.querySelector('#busy').hidden";
const waitPages=condition=>waitFor(`(async()=>{try{return ${active} && (${condition});}catch{return false;}})()`);
const command=async name=>{
  const selector=JSON.stringify('[data-command="'+name+'"]');
  await waitFor(`document.querySelector(${selector})`);
  await evaluate(`document.querySelector(${selector}).click()`);
};
try{
  assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),'lab.dailyai.pdf-toolkit.reader.verification');
  const first='[data-reader-page="2"]', last='[data-reader-page="3"]';
  for(const page of [last,first]){
    await evaluate(`document.querySelector('${page}').scrollIntoView()`);
    await waitFor(`document.querySelector('${page} .reader-glyph[data-pdf-bounds]')`);
  }
  await evaluate(`(()=>{
    const a=document.querySelector('${first} .reader-glyph').firstChild;
    const b=document.querySelector('${last} .reader-glyph:last-of-type').firstChild;
    const range=document.createRange();range.setStart(a,0);range.setEnd(b,b.length);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
    a.parentElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ContextMenu',bubbles:true}));
  })()`);
  await command('highlight-selection');
  await waitPages(`${pages}[2].highlights?.[0].quads.length===4 && ${pages}[3].highlights?.length===1`);
  await key('z','KeyZ',90,2);
  await waitPages(`!${pages}.some(p=>p.highlights?.length)`);
  await key('y','KeyY',89,2);
  await waitPages(`${pages}[2].highlights?.length===1 && ${pages}[3].highlights?.length===1`);
  const hit=`${first} .reader-highlight-hit`;
  const menu=async()=>{
    await waitFor(`document.querySelector('${hit}')`);
    await evaluate(`document.querySelector('${hit}').click()`);
  };
  await menu();await command('highlight-pink');
  await waitPages(`${pages}[2].highlights[0].color==='pink'`);
  await menu();await command('delete-highlight');
  await waitPages(`!${pages}[2].highlights?.length && ${pages}[3].highlights?.length===1`);
  for(let n=0;n<3;n++){
    await key('z','KeyZ',90,2);
    const condition=[`${pages}[2].highlights?.[0].color==='pink'`,`${pages}[2].highlights?.[0].color==='yellow'`,`!${pages}.some(p=>p.highlights?.length)`][n];
    await waitPages(condition);
  }
  console.log('Multi-page Japanese highlight, line quads, recolor, delete and grouped undo/redo passed.');
}finally{close();}

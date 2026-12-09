import {connectReader} from './reader-driver.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';

// Run against the isolated reader preview with reader-search.pdf or the reproduction PDF open.
const storeBuild = process.argv.includes('--store');
const suite=process.env.KOHARU_TEST_SUITE==='viewer'?'viewer':'reader';
const port = storeBuild ? 9245 : suite==='viewer'?9225:9235;
const {send,evaluate,waitFor,key,close}=await connectReader(port);

// Exercise WebView2's pointer selection and real Ctrl+C / Ctrl+V handling.
async function copyJapaneseText(pageIndex) {
  if(pageIndex===2){
    // Replace the previous page's identical clipboard text before testing the menu.
    await key('f','KeyF',70,2);
    await send('Input.insertText',{text:'clipboard check'});
    await key('a','KeyA',65,2);
    await key('c','KeyC',67,2);
    await key('Escape','Escape',27);
  }
  const paper = `[data-reader-page="${pageIndex}"]`;
  await evaluate(`document.querySelector('${paper}').scrollIntoView({block:'start'})`);
  await waitFor(`document.querySelectorAll('${paper} .reader-glyph').length >= 2`);
  await evaluate(`document.querySelector('${paper} .reader-glyph').scrollIntoView({block:'center'})`);
  const points = await evaluate(`(() => {
    const glyphs = [...document.querySelectorAll('${paper} .reader-glyph')];
    const bounds = ['東', '洋'].map(char => glyphs.find(glyph => glyph.textContent === char).getBoundingClientRect());
    const vertical = Math.abs(bounds[1].y - bounds[0].y) > Math.abs(bounds[1].x - bounds[0].x);
    return bounds.map((rect, i) => {
      const offset = i === 0 ? 0.15 : 0.85;
      return {
        x: rect.left + rect.width * (vertical ? 0.5 : offset),
        y: rect.top + rect.height * (vertical ? offset : 0.5),
      };
    });
  })()`);
  await send('Input.dispatchMouseEvent', {type:'mousePressed', ...points[0], button:'left', clickCount:1});
  await send('Input.dispatchMouseEvent', {type:'mouseMoved', ...points[1], button:'left', buttons:1});
  await send('Input.dispatchMouseEvent', {type:'mouseReleased', ...points[1], button:'left', clickCount:1});
  assert.equal((await evaluate('window.getSelection().toString()')).trim(), '東洋');
  if(pageIndex===2){
    await waitFor('document.querySelector("[data-command=copy-text]")');
    const point=await evaluate('(()=>{const r=document.querySelector("[data-command=copy-text]").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()');
    for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
  }else await key('c', 'KeyC', 67, 2);
  await key('f', 'KeyF', 70, 2);
  await key('v', 'KeyV', 86, 2);
  assert.equal(await evaluate("document.querySelector('#reader-search-query').value.trim()"), '東洋');
  await key('Escape', 'Escape', 27);
}

try {
  assert.equal(await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')"),
    storeBuild ? 'lab.dailyai.pdf-toolkit.msix.store' : `lab.dailyai.pdf-toolkit.${suite}.verification`);
  await waitFor("document.querySelectorAll('.reader-paper').length === 4");
  if (storeBuild) {
    const {version} = JSON.parse(readFileSync('package.json', 'utf8'));
    const settings = await evaluate(`(async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await window.__TAURI_INTERNALS__.invoke('dispatch', {request: {op: 'settings'}});
        } catch (error) {
          if (error.code !== 'busy' || attempt === 20) throw error;
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
    })()`);
    const isolatedProfile = path.resolve(`output/verification/store-${version}`) + path.sep;
    assert.equal(settings.version, version);
    assert.equal(settings.channel, 'msix-store');
    assert.equal(settings.packageFamily, null);
    assert.ok(path.resolve(settings.recoveryPath).toLowerCase().startsWith(isolatedProfile.toLowerCase()));
  }
  await key('f', 'KeyF', 70, 2);
  assert.equal(await evaluate('document.activeElement.id'), 'reader-search-query');
  await send('Input.insertText', {text: '東洋'});
  await key('Enter', 'Enter', 13);
  await waitFor("document.querySelector('#reader-search-status').textContent === '1 / 6'");
  assert.equal(await evaluate("document.querySelector('.reader-search-highlight')?.closest('[data-reader-page]').dataset.readerPage"), '0');
  await key('Enter', 'Enter', 13);
  await waitFor("document.querySelector('#reader-search-status').textContent === '2 / 6'");
  assert.equal(await evaluate("document.querySelector('.reader-search-highlight')?.closest('[data-reader-page]').dataset.readerPage"), '2');
  if (process.argv.includes('--synthetic')) {
    const marker = await evaluate(`(() => {
      const {left, top, width, height} = document.querySelector('.reader-search-highlight').style;
      return {left: parseFloat(left), top: parseFloat(top), width: parseFloat(width), height: parseFloat(height)};
    })()`);
    assert.ok(marker.left > 72 && marker.left < 96 && marker.top > 12 && marker.top < 15,
      `Highlight disagrees with the rotated CropBox: ${JSON.stringify(marker)}`);
    assert.ok(marker.width > 1 && marker.width < 5 && marker.height > 5 && marker.height < 8,
      `Unexpected highlight dimensions: ${JSON.stringify(marker)}`);
  }
  await key('F3', 'F3', 114, 8);
  await waitFor("document.querySelector('#reader-search-status').textContent === '1 / 6'");
  await key('F3', 'F3', 114, 8);
  await waitFor("document.querySelector('#reader-search-status').textContent === '6 / 6'");
  assert.equal(await evaluate("document.querySelector('.reader-search-highlight')?.closest('[data-reader-page]').dataset.readerPage"), '3');
  await key('Escape', 'Escape', 27);
  assert.equal(await evaluate("document.querySelector('#reader-search').hidden"), true);
  assert.equal(await evaluate("document.querySelectorAll('.reader-search-highlight').length"), 0);
  await evaluate("document.querySelector('#reader-search-toggle').click()");
  await send('Input.insertText', {text: '絶対に存在しない検索語 9Z8Y7X'});
  await key('Enter', 'Enter', 13);
  await waitFor("/^(No matches|一致する文字列はありません)$/.test(document.querySelector('#reader-search-status').textContent)");
  assert.equal(await evaluate("document.querySelector('.search-next').disabled"), true);
  await key('Escape', 'Escape', 27);
  if (process.argv.includes('--synthetic')) {
    await copyJapaneseText(0);
    await copyJapaneseText(2);
    // Turn the already-rotated page upright and select its text again.
    const turnThirdPage=delta=>evaluate(`(() => {
      const page=document.querySelector('#reader-page');
      page.value='3';page.dispatchEvent(new Event('change'));
      document.querySelector('#reader-controls-host [data-rotate="${delta}"]').click();
    })()`);
    await turnThirdPage(-90);
    await copyJapaneseText(2);
    await turnThirdPage(90);
    console.log('Japanese text selected with the pointer and copied on normal and rotated cropped pages');
  }
  console.log('Japanese reader search found 6 matches and navigated among pages 1, 3 and 4');
} finally {
  close();
}

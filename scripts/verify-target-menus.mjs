import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {connectReader} from './reader-driver.mjs';

const suite = process.env.KOHARU_TEST_SUITE ?? 'reader';
assert.ok(['reader', 'viewer'].includes(suite), 'Choose the reader or viewer verification app');
const fixture = path.resolve('output', 'verification', suite, 'reader-search.pdf');
const {send, evaluate, waitFor, key, close} = await connectReader(suite === 'reader' ? 9235 : 9225);
const element = selector => `document.querySelector(${JSON.stringify(selector)})`;
const card = id => `.page-card[data-id="${id}"]`;
const pages = selector => `Array.from(document.querySelectorAll(${JSON.stringify(selector)}), el => el.dataset.id)`;
const menu = '[role="menu"]';

async function click(selector, button = 'left', modifiers = 0, count = 1) {
  await waitFor(`${element(selector)}?.getBoundingClientRect().width > 0`);
  const point = await evaluate(`(async () => {
    const el = ${element(selector)};
    if (!el.closest('[role="menu"]')) el.scrollIntoView({block:'nearest', inline:'nearest'});
    await new Promise(requestAnimationFrame);
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (!el.contains(document.elementFromPoint(x, y))) throw Error('Control obscured: ' + el.outerHTML.slice(0, 180));
    return {x, y};
  })()`);
  for (let clickCount = 1; clickCount <= count; clickCount++) {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', {type, button, modifiers, clickCount, ...point});
    }
  }
}

async function screenshot(name) {
  const {data} = await send('Page.captureScreenshot', {format:'png'});
  writeFileSync(path.join(path.dirname(fixture), name + '.png'), Buffer.from(data, 'base64'));
}

async function nativeState() {
  const request = "window.__TAURI_INTERNALS__.invoke('dispatch', {request:{op:'state'}})";
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await evaluate(`${request}.catch(e => e.code === 'busy' ? null : Promise.reject(e))`);
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error('The verification app stayed busy');
}

const waitForOrder = ids => waitFor(`JSON.stringify(${pages('.page-card')}) === ${JSON.stringify(JSON.stringify(ids))}`);
const escape = () => key('Escape', 'Escape', 27);
const waitForReading = page => waitFor(`document.querySelector('.app-shell').dataset.workspace === 'view'
  && document.querySelector('[data-workspace-mode="reading"]').getAttribute('aria-pressed') === 'true'
  && document.querySelector('#reader-page')?.value === '${page}' && !document.querySelector('#dialog').open
  && document.activeElement.matches('.reader-scroll')`);

async function checkTextTarget(pageId) {
  const search = '#reader-search-toggle';
  assert.match(await evaluate(`${element(search)}.innerText`), /検索|find|search/i, 'Search has a visible text label');
  await click(search);
  await waitFor("document.activeElement.id === 'reader-search-query'");
  await escape();
  await evaluate(`(() => {
    const page = document.querySelector('#reader-page');
    page.value = '3';
    page.dispatchEvent(new Event('change'));
  })()`);
  const glyphs = '[data-reader-page="2"] .reader-glyph';
  await waitFor(`document.querySelectorAll('${glyphs}').length >= 8`);
  // Set exact DOM endpoints so this checks the repeated-word handoff independently
  // of pointer hit testing, which verify-reader-search covers on the same fixture.
  const selected = await evaluate(`(async () => {
    const glyphs = [...document.querySelectorAll('${glyphs}')];
    // At 90° the source's second line is the second column from the right.
    // Sorting by the displayed location keeps the oracle independent of PDFium's extraction order.
    const first = glyphs.filter(glyph => glyph.textContent === '東')
      .sort((a,b)=>b.getBoundingClientRect().left-a.getBoundingClientRect().left)[1];
    const last = glyphs[glyphs.indexOf(first) + 1];
    first.scrollIntoView({block:'center', inline:'nearest'});
    await new Promise(requestAnimationFrame);
    const range = new Range();
    range.setStart(last.firstChild, 0);
    range.setEnd(last.firstChild, last.firstChild.length);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const bounds = last.getBoundingClientRect();
    last.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, button:0,
      clientX:bounds.left + bounds.width/2, clientY:bounds.top + bounds.height/2}));
    return selection.toString();
  })()`);
  assert.equal(selected, '洋');
  await waitFor(`${element('[data-command="edit-selection"]')} && ${element('[data-command="copy-text"]')}`);
  await screenshot('text-selection-menu');
  await click('[data-command="edit-selection"]');
  await waitFor(`${element('#dialog[open]')}?.dataset.pageId === ${JSON.stringify(pageId)} && ${element('#text-content')}?.value === '東洋'`);
  assert.deepEqual(await evaluate("(()=>{const t=document.querySelector('#text-content');return [t===document.activeElement,t.selectionStart,t.selectionEnd]})()"),
    [true,1,2], 'Typing should replace only the selected character in the second word');
  // Source origin (100,145), crop origin (30,40), and 20 pt type put the
  // second editor box at (70,85). Identical words are separated by 45 pt.
  const coordinates = await evaluate("['x','y'].map(k => Number(document.querySelector('#text-' + k).value))");
  assert.ok(Math.abs(coordinates[0]-70) < 1 && Math.abs(coordinates[1]-85) < 1,
    `Expected page 3's second 東洋 at (70,85), got ${coordinates}`);
  await click('#text-view-mode');
  await waitFor("!document.querySelector('#dialog').open && document.querySelector('#reader-page')?.value === '3'");
}

async function checkPageTargets(original) {
  const [a, b, c, d] = original;
  await click('[data-action="organize-pages"]');
  await waitForOrder(original);
  const toolbar = await evaluate("Array.from(document.querySelectorAll('#edit-toolbar [data-action]'), el => el.dataset.action)");
  for (const id of ['rotate-left','rotate-right']) assert.ok(toolbar.includes(id), id);
  for (const id of ['move-earlier','move-later','delete','transfer','extract']) {
    assert.ok(!toolbar.includes(id), `Page command ${id} leaked into the organizer toolbar`);
  }
  await click(card(b));
  await waitFor(`${element('[data-command="move-earlier"]')}`);
  assert.deepEqual(await evaluate(`Array.from(${element('[data-command="move-earlier"]')}.closest('${menu}').querySelectorAll('[data-command]'), el => el.dataset.command)`),
    ['move-earlier','move-later','delete']);
  await escape();
  await click(card(c), 'left', 2);
  assert.deepEqual(await evaluate(pages('.page-card.selected')), [b, c]);
  await escape();
  await evaluate(`${element(card(c))}.focus()`);
  await key('F10', 'F10', 121, 8);
  await waitFor("document.activeElement.dataset.command === 'move-earlier'");
  await key('Enter', 'Enter', 13);
  await waitForOrder([b, c, a, d]);

  await click(card(a), 'left', 0, 2);
  await waitForReading(3); // Originally page 1, now the third page after the move.
  await click('[data-action="organize-pages"]');
  await waitForOrder([b, c, a, d]);
  await click(card(d), 'right');
  await waitFor(`${element('[data-command="rotate-right"]')}`);
  assert.deepEqual(await evaluate(pages('.page-card.selected')), [d], 'Right-click targets the clicked page');
  await click('[data-command="page-comments"]');
  await waitFor("document.querySelector('#dialog[open] #comment-form')");
  await escape();
  await click(card(b));
  await escape();
  await click(card(c), 'left', 2);
  await escape();
  const rotations=async()=> (await nativeState()).project.groups[0].pages.map(p=>p.rotation);
  const before=await rotations();
  const order=await evaluate(pages('.page-card'));
  const rotated=before.map((angle,i)=>[b,c].includes(order[i])?(angle+90)%360:angle);
  await click('#edit-toolbar [data-action="rotate-right"]');
  await waitFor(`${element('#busy')}.hidden`);
  assert.deepEqual(await rotations(),rotated);
  await click('#edit-toolbar [data-action="undo"]');
  await waitFor(`${element('#busy')}.hidden`);
  assert.deepEqual(await rotations(),before);
  await click(card(b) + ' + .page-menu-trigger');
  await waitFor(`${element('[data-command="rotate-right"]')}`);
  assert.deepEqual(await evaluate(pages('.page-card.selected')), [b, c], 'The ellipsis preserves multiple selected pages');
  await screenshot('page-selection-menu');
  await click('[data-command="delete"]');
  await waitForOrder([a, d]);
  await click('#edit-toolbar [data-action="undo"]');
  await waitForOrder([b, c, a, d]);
  await click('#edit-toolbar [data-action="undo"]');
  await waitForOrder(original);
  await click(card(c));
  await escape();
  await key('ArrowRight', 'ArrowRight', 39, 2);
  assert.deepEqual(await evaluate(pages('.page-card.selected')), [c]);
  assert.equal(await evaluate('document.activeElement.dataset.id'), d);
  await key('Enter', 'Enter', 13);
  await waitForReading(4);
  await evaluate("const zoom=document.querySelector('#reader-zoom');zoom.value='10';zoom.dispatchEvent(new Event('change'))");
  await click('[data-action="organize-pages"]');
  await waitForOrder(original);
  await click(card(d), 'left', 0, 2);
  await waitForReading(4);
  assert.equal(await evaluate("document.querySelector('#reader-zoom').value"), '10');
}

try {
  const identity = await evaluate("window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')");
  assert.equal(identity, `lab.dailyai.pdf-toolkit.${suite}.verification`);
  await waitFor("document.querySelectorAll('.reader-paper').length === 4");
  const initial = await nativeState();
  const group = initial.project.groups[0];
  assert.equal(group.pages.length, 4);
  for (const page of group.pages) {
    assert.equal(path.toNamespacedPath(page.source_path).toLowerCase(), path.toNamespacedPath(fixture).toLowerCase());
  }
  const originalBytes = readFileSync(fixture);
  await checkTextTarget(group.pages[2].id);
  await checkPageTargets(group.pages.map(page => page.id));
  const final = await nativeState();
  assert.deepEqual(final.project, initial.project);
  assert.equal(final.document.mode, 'view');
  assert.deepEqual(readFileSync(fixture), originalBytes);
  console.log('Verified repeated-word editing, page comments, move/delete/undo, double-click on a reordered page and Enter on a focused page.');
} finally {
  close();
}

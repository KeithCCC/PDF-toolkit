import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLocale, setLocale, t, dictionaries } from '../src/i18n/index.ts';
test('automatic language and explicit override',()=>{
 assert.equal(resolveLocale('auto',['ja-JP','en-US']),'ja');
 assert.equal(resolveLocale('auto',['de-DE','ja-JP']),'en');
 assert.equal(resolveLocale('en',['ja-JP']),'en');
});
test('dictionary parity and placeholders',()=>{
 assert.deepEqual(Object.keys(dictionaries.en).sort(),Object.keys(dictionaries.ja).sort());
 for(const key of Object.keys(dictionaries.ja)) {
  const placeholders=s=>[...s.matchAll(/\{p\d+\}/g)].map(m=>m[0]).sort();
  assert.deepEqual(placeholders(dictionaries.en[key]),placeholders(dictionaries.ja[key]),key);
  assert.doesNotMatch(dictionaries.en[key],/[\u3040-\u30ff\u4e00-\u9fff]/,key);
 }
});
test('interpolation does not reinterpret user text or replacement metacharacters',()=>{
 setLocale('en');
 assert.equal(t('ui060',{p0:'$& {p1} 日本語.pdf'}),'Saved: $& {p1} 日本語.pdf');
 setLocale('ja');
 assert.equal(t('ui001'),'作業を開く');
});

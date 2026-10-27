import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageDimensions,fitScale,pagePoint,currentPageIndex} from '../src/document.ts';
test('rotated reader pages fit the available width',()=>{
 assert.deepEqual(pageDimensions(595,842,90),{width:842,height:595});
 assert.equal(fitScale({width:600,height:800},{width:648,height:448},'width'),1);
 assert.equal(fitScale({width:600,height:800},{width:648,height:448},'page'),0.5);
});
test('text editor positions use page points at any display scale',()=>{
 assert.deepEqual(pagePoint({x:210,y:420},{left:10,top:20,width:400,height:600},{width:600,height:900}),{x:300,y:600});
 assert.deepEqual(pagePoint({x:-10,y:900},{left:10,top:20,width:400,height:600},{width:600,height:900}),{x:0,y:900});
});
test('prefetched pages do not change the currently visible page',()=>{
 assert.equal(currentPageIndex([{top:24,bottom:824},{top:848,bottom:1648}],{top:0,height:500}),0);
 assert.equal(currentPageIndex([{top:-810,bottom:-10},{top:14,bottom:814}],{top:0,height:500}),1);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageDimensions,fitScale,pagePoint,currentPageIndex,wheelZoom,zoomScrollOffset,resolveAnchorIndex} from '../src/document.ts';
test('rotated reader pages fit the available width',()=>{
 assert.deepEqual(pageDimensions(595,842,90),{width:842,height:595});
 assert.equal(fitScale({width:600,height:800},{width:648,height:448},'width'),1);
 assert.equal(fitScale({width:600,height:800},{width:648,height:448},'page'),0.5);
});
test('text editor positions use page points at any display scale',()=>{
 assert.deepEqual(pagePoint({x:210,y:420},{left:10,top:20,width:400,height:600},{width:600,height:900}),{x:300,y:600});
 assert.deepEqual(pagePoint({x:-10,y:900},{left:10,top:20,width:400,height:600},{width:600,height:900}),{x:0,y:900});
});
test('quarter turns map screen coordinates back to the original page',()=>{
 const page={width:600,height:900};
 for(const [angle,fx,fy,w,h] of [[0,.25,.75,300,450],[90,.25,.25,450,300],[180,.75,.25,300,450],[270,.75,.75,450,300]]){
   assert.deepEqual(pagePoint({x:10+w*fx,y:20+h*fy},{left:10,top:20,width:w,height:h},page,angle),{x:150,y:675});
 }
});
test('prefetched pages do not change the currently visible page',()=>{
 assert.equal(currentPageIndex([{top:24,bottom:824},{top:848,bottom:1648}],{top:0,height:500}),0);
 assert.equal(currentPageIndex([{top:-810,bottom:-10},{top:14,bottom:814}],{top:0,height:500}),1);
});

test('wheel zoom normalizes wheel units, clamps scale and rejects nonfinite input',()=>{
 assert.ok(wheelZoom(1,-120,0)>1);
 assert.ok(wheelZoom(1,120,0)<1);
 assert.equal(wheelZoom(1,-3,1),wheelZoom(1,-48,0));
 assert.equal(wheelZoom(1,-1,2),wheelZoom(1,-800,0));
 assert.equal(wheelZoom(4,-10000,0),5);
 assert.equal(wheelZoom(.2,10000,0),.1);
 assert.equal(wheelZoom(1,NaN,0),1);
});

test('zoom keeps the pointed page fraction at the same viewport position',()=>{
 const pointer=350,viewport=100,pageTop=150;
 const offset=zoomScrollOffset(0,(pointer-pageTop)/800,1200,.5,500);
 assert.equal(offset,50);
 assert.equal((pointer-pageTop)/800,(pointer-viewport+offset)/1200);
 assert.equal(zoomScrollOffset(0,.25,400,.5,500),-150);
});
test('reading anchors follow page identity and fall back safely after deletion',()=>{
 assert.equal(resolveAnchorIndex({index:2,pageId:'c'},[{id:'b'},{id:'c'}]),1);
 assert.equal(resolveAnchorIndex({index:99,pageId:'deleted'},[{id:'a'},{id:'b'}]),1);
 assert.equal(resolveAnchorIndex({index:NaN},[{id:'a'}]),0);
 assert.equal(resolveAnchorIndex({index:4},[]),-1);
});

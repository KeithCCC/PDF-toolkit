import {test} from 'node:test';
import assert from 'node:assert/strict';
import {retryBusy} from '../src/ipc.ts';
test('a new reader waits for an earlier render to release the native worker',async()=>{
 let calls=0;const waits=[];
 const result=await retryBusy(async()=>{if(++calls<3)throw {code:'busy',message:'Rendering'};return 'document';},async delay=>{waits.push(delay);});
 assert.equal(result,'document');assert.equal(calls,3);assert.deepEqual(waits,[100,100]);
});
test('operations that fail after starting are never replayed',async()=>{
 let calls=0;const error={code:'operation_failed',message:'Locked'};
 await assert.rejects(()=>retryBusy(async()=>{calls++;throw error;},async()=>{}),e=>e===error);assert.equal(calls,1);
});
test('a stuck worker produces a bounded failure',async()=>{
 let calls=0;
 await assert.rejects(()=>retryBusy(async()=>{calls++;throw {code:'busy'};},async()=>{},3));assert.equal(calls,3);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clearRecovery} from '../src/recovery.ts';
test('failed deletion resynchronizes autosave before returning error',async()=>{
 let backend=true,frontend=true;
 await assert.rejects(clearRecovery(async()=>{backend=false;throw Error('file locked');},async()=>{frontend=backend;}),/file locked/);
 assert.equal(frontend,false);
});
test('successful deletion also refreshes settings',async()=>{
 let refreshed=false;
 await clearRecovery(async request=>assert.deepEqual(request,{op:'clear_recovery',confirmed:true}),async()=>{refreshed=true;});
 assert.equal(refreshed,true);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveFileChanges,resolveAllFileChanges} from '../src/file-workflow.ts';
test('Save-and-close resolves the originating PDF and project even if another tab becomes active',async()=>{
 let ambient='A';const a={dirty:true,dirtyGroups:['gA'],projectDirty:true};const calls=[];
 const result=await resolveFileChanges('A',{read:async id=>{assert.equal(id,'A');return {...a};},ask:async()=> 'save',savePdf:async(id,gid)=>{calls.push([id,gid]);ambient='B';a.dirtyGroups=[];return true;},saveProject:async id=>{calls.push([id,'project']);a.projectDirty=false;a.dirty=false;return true;}});
 assert.equal(ambient,'B');assert.equal(result,'saved');assert.deepEqual(calls,[['A','gA'],['A','project']]);
});
test('an incomplete project save cancels closure instead of granting discard permission',async()=>{
 const result=await resolveFileChanges('A',{read:async()=>({dirty:true,dirtyGroups:['gA'],projectDirty:true}),ask:async()=> 'save',savePdf:async()=>true,saveProject:async()=>false});assert.equal(result,'cancel');
});
test('only an explicit Discard decision bypasses unsaved work',async()=>{
 const result=await resolveFileChanges('A',{read:async()=>({dirty:true,dirtyGroups:['gA'],projectDirty:true}),ask:async()=> 'discard',savePdf:async()=>assert.fail(),saveProject:async()=>assert.fail()});assert.equal(result,'discard');
});
test('cancelling window close retains recovery for earlier Discard decisions',async()=>{
 const removed=[];const result=await resolveAllFileChanges(['A','B'],async id=>id==='A'?'discard':'cancel',async id=>removed.push(id));assert.equal(result,false);assert.deepEqual(removed,[]);
});
test('confirmed window close removes only explicitly discarded recovery',async()=>{
 const removed=[];const result=await resolveAllFileChanges(['A','B'],async id=>id==='A'?'saved':'discard',async id=>removed.push(id));assert.equal(result,true);assert.deepEqual(removed,['B']);
});

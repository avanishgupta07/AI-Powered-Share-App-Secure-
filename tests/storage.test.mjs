import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import crypto from 'node:crypto';
const temp=await mkdtemp(join(tmpdir(),'quicksend-storage-unit-'));
process.env.DATA_DIR=temp;
process.env.STORAGE_MODE='local';
const {makeCloudAdapter,verifyObject}=await import('../src/storage.mjs');
const id=crypto.randomUUID();
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
test('cloud adapter uses opaque path and private upload configuration',async()=>{
 const data=Buffer.from('sample');
 let calls=[];
 const adapter=makeCloudAdapter({
  upload:async(...args)=>{calls.push(args);return {error:null};},
  download:async(key)=>{assert.equal(key,'objects/'+id);return {data:new Blob([data]),error:null};},
  remove:async(paths)=>{assert.deepEqual(paths,['objects/'+id]);return {error:null};}
 });
 await adapter.put(id,data);
 assert.equal(calls[0][0],'objects/'+id);
 assert.equal(calls[0][2].upsert,false);
 assert.equal(calls[0][2].contentType,'application/octet-stream');
 assert.deepEqual(await adapter.get(id,data.length),data);
 await adapter.remove(id);
 await assert.rejects(adapter.put('../unsafe',data),/Invalid object id/);
});
test('cloud download rejects invalid lengths and missing object',async()=>{
 const a=makeCloudAdapter({download:async()=>({data:new Blob(['x']),error:null})});
 await assert.rejects(a.get(id,2),/length mismatch/);
 const b=makeCloudAdapter({download:async()=>({data:null,error:{message:'not found'}})});
 await assert.rejects(b.get(id,1),/unavailable/);
});
test('cloud adapter fails on upload and deletion provider errors',async()=>{
 const a=makeCloudAdapter({upload:async()=>({error:{message:'provider error'}}),remove:async()=>({error:{message:'provider error'}})});
 await assert.rejects(a.put(id,Buffer.from('x')),/upload failed/);
 await assert.rejects(a.remove(id),/deletion failed/);
});
test('object verification rejects changed bytes even when length matches',()=>{
 const bytes=Buffer.from('abc');
 assert.equal(verifyObject({size:3,sha256:hash(bytes)},bytes),bytes);
 assert.throws(()=>verifyObject({size:3,sha256:hash(bytes)},Buffer.from('abd')),/integrity/);
});
test.after(async()=>rm(temp,{recursive:true,force:true}));

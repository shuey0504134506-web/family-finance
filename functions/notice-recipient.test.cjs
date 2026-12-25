'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {availableRecipients,requireNotDeleting}=require('./notice-recipient');

const refs=['approved','pending','missing','deleted','inconsistent'].map(id=>({id}));
const records=new Map([
  ['approved',{status:'approved'}],
  ['pending',{status:'pending'}],
  ['deleted',{status:'blocked',deletionPending:true}],
  ['inconsistent',{status:'approved',deletionPending:true}],
]);
const tx={
  async getAll(...args){
    assert.deepEqual(args.pop(),{fieldMask:['status','deletionPending']});
    return args.map(ref=>({data:()=>records.get(ref.id)}));
  },
  async get(ref){return {data:()=>records.get(ref.id)};},
};
test('legacy or selected group preserves pending and missing approval behavior but not pending deletion',async()=>{
  assert.deepEqual((await availableRecipients(tx,refs)).map(x=>x.id),['approved','pending','missing']);
  assert.deepEqual((await availableRecipients(tx,refs,true)).map(x=>x.id),['approved']);
});
test('single legacy write or note cannot recreate deletion-linked data',async()=>{
  for(const ref of refs.slice(0,3)) await requireNotDeleting(tx,ref);
  for(const ref of refs.slice(3)) await assert.rejects(requireNotDeleting(tx,ref),{code:'not-found'});
});

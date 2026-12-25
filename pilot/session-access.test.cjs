'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const data=new Map();
const db={collection:path=>({collection:path}),doc:path=>path==='phoneConfig/paired'?{get:async()=>({data:()=>data.get(path)})}:path,runTransaction:async fn=>fn({
  async getAll(...refs){return Promise.all(refs.map(r=>this.get(r)));},
  get:async path=>path.collection?{docs:[]}:({data:()=>structuredClone(data.get(typeof path==='string'?path:'phoneConfig/paired'))}),
  set:(k,v)=>data.set(k,v),delete:k=>data.delete(k),
  create:(k,v)=>{assert.ok(!data.has(k));data.set(k,v);}
})};
const original=Module._load;
Module._load=function(name,...args){
  if(name==='firebase-functions/v2/https')return {onCall:(_,fn)=>fn,onRequest:(_,fn)=>fn};
  if(name==='firebase-admin/auth')return {getAuth:()=>({verifyIdToken:async (uid,revoked)=>{assert.equal(revoked,true);return {uid}},getUser:async uid=>({uid,disabled:false})})};
  if(name==='firebase-admin/firestore')return {getFirestore:()=>db};
  if(name==='../ai/vault-mode')return false;
  return original.call(this,name,...args);
};
const {phoneTicket,phoneExpense}=require('../functions/phone/bridge')({});
Module._load=original;
const config={initialized:true,token:'fake',hook:'a'.repeat(64),did:'0770000000',guided:true,live:true};
const ticket=body=>phoneTicket({auth:{uid:'sample'},rawRequest:{get:()=>'Bearer sample'},data:body});
let callId=0;
const call=pin=>phoneExpense({method:'POST',is:()=>true,rawBody:Buffer.alloc(0),
  body:{ApiDID:config.did,ApiCallId:String(++callId),ApiPhone:'0500000000',secret:config.hook,pin}},
  {set(){return this},type(){return this},send:s=>s});
test('session-only guided pairing, repeat caller, revocation and account gates',async()=>{
  data.set('phoneConfig/paired',config);
  data.set('approvals/sample',{status:'approved'});
  data.set('aiConfig/main',{actionsEnabled:true});
  const grant={actionsEnabled:true,actionsAt:42};
  data.set('aiAccess/sample',grant);
  const issued=await ticket({consent:true,additional:true});
  assert.equal(issued.transcription,false);
  assert.match(await call(issued.pin),/^read=/);
  assert.equal((await ticket({status:true})).lines.length,1);
  assert.match(await call(),/^read=/);
  for(const [key,value] of [
    ['approvals/sample',{status:'blocked'}],
    ['approvals/sample',{status:'approved',payment:{dueAt:1}}],
    ['phoneConfig/paired',{...config,guided:false}]
  ]){
    const old=data.get(key);data.set(key,value);
    await assert.rejects(ticket({status:true}));
    assert.match(await call(),/hangup/);
    data.set(key,old);
  }
  for(const [key,value] of [
    ['aiAccess/sample',{actionsEnabled:false}],
    ['aiAccess/sample',{...grant,personal:true,providers:[]}],
    ['aiConfig/main',{actionsEnabled:false}],
    ['aiAccess/sample',{...grant,actionsAt:43}]
  ]){
    data.set(key,value);
    assert.match(await call(),/^read=/);
    assert.equal((await ticket({status:true})).linked,true);
  }
  await ticket({cancel:true});
  assert.match(await call(),/=pin/);
  assert.equal((await ticket({status:true})).linked,false);
});

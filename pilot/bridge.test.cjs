'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const original=Module._load;
let db;
Module._load=function(name,...args){
  if(name==='firebase-admin/firestore')return {getFirestore:()=>db};
  if(name==='firebase-functions/v2/https')return {onCall:(_,fn)=>fn,onRequest:(_,fn)=>fn,HttpsError:Error};
  return original.call(this,name,...args);
};
const install=require('../functions/phone/bridge');
Module._load=original;
const env={uid:'demo',phone:'0500000000',did:'0700000000',token:'test',hook:'a'.repeat(64)};
function setup(live=false,callback=()=>{}){

  const records={'approvals/demo':{status:'approved'},'aiAccess/demo':{actionsEnabled:true},
    'aiConfig/main':{actionsEnabled:true},'users/demo/categories/food':{scope:'household',name:'מזון',type:'expense',active:true}};
  db={doc:path=>path==='phoneConfig/paired'?{get:async()=>({data:()=>({...env,live,initialized:true})})}:path,collection:c=>({doc:id=>({path:c+'/'+id,delete:async()=>delete records[c+'/'+id]})}),
    runTransaction:async fn=>{
      const path=r=>r.path||r;
      return fn({get:async r=>({data:()=>structuredClone(records[path(r)])}),
        set:(r,v)=>records[path(r)]=structuredClone(v),create:(r,v)=>{assert.ok(!records[r]);records[r]=v;},
        delete:r=>delete records[path(r)]});
    }};
  global.fetch=async()=>{const wav=Buffer.alloc(75);wav.write('RIFF');wav.write('WAVE',8);return new Response(wav)};
  const {phoneTicket,phoneExpense}=install({transcribe:async()=>{await callback(records);return {text:'הוצאתי 250.15 שקל ברמי לוי בדיירקט'}}});
  const request=(data,uid='demo')=>phoneTicket({auth:{uid},data});
  async function call(args){
    let result;
    const res={type:()=>res,set:()=>res,send:text=>result=text};
    await phoneExpense({method:'POST',is:()=>true,rawBody:Buffer.alloc(0),body:{ApiPhone:env.phone,ApiDID:env.did,ApiCallId:'a',secret:env.hook,...args}},res);
    return result;
  }
  async function start(){
    const {pin}=await request({categoryId:'food',consent:true});
    assert.match(await call({}),/=pin/);
    assert.match(await call({pin}),/=agree/);
    assert.match(await call({agree:'1'}),/=clip1/);
    return call({clip1:'ok'});
  }
  return {request,call,start,records,rows:()=>Object.entries(records).filter(([k])=>k.startsWith('users/demo/householdTransactions/'))};
}
test('dry run creates no ledger row',async()=>{
  const {start,call,rows}=setup();
  assert.match(await start(),/ניסוי ללא שמירה/);
  assert.match(await call({choice1:'1'}),/לא נשמר/);
  assert.equal(rows().length,0);
});
test('confirmation writes exactly once in mock household',async()=>{
  const {start,call,rows}=setup(true);
  assert.match(await start(),/250 שקלים ועוד 15 אגורות רמי לוי דיירקט/);
  assert.match(await call({choice1:'1'}),/ההוצאה נשמרה/);
  await call({choice1:'1'});
  assert.equal(rows().length,1);assert.equal(rows()[0][1].amountAgorot,25015);
});
test('new recording ignores previous choice; cancel',async()=>{
  const {start,call,rows}=setup(true);
  await start();assert.match(await call({choice1:'2'}),/=clip2/);
  assert.match(await call({clip2:'ok',choice1:'2'}),/=choice2/);
  await call({choice2:'3'});assert.equal(rows().length,0);
});
test('AI revocation during transcription',async()=>{
  const {start,call,rows}=setup(true,r=>r['aiAccess/demo'].actionsEnabled=false);
  assert.match(await start(),/לא ניתן/);await call({choice1:'1'});assert.equal(rows().length,0);
});
test('caller spoof, invalid hook and wrong account',async()=>{
  const {start,call,request,rows}=setup(true);
  await assert.rejects(request({cancel:true},'other'));
  await start();
  for(const change of [{ApiPhone:'0501111111'},{secret:'bad'},{ApiCallId:'b'}])
    assert.match(await call({choice1:'1',...change}),/לא ניתן/);
  assert.equal(rows().length,0);
});
test('app cancels while awaiting approval',async()=>{
  const {start,request,call,rows}=setup(true);
  await start();await request({cancel:true});await call({choice1:'1'});assert.equal(rows().length,0);
});
test('disabled category prevents commit',async()=>{
  const {start,records,call,rows}=setup(true);await start();
  records['users/demo/categories/food'].active=false;
  await call({choice1:'1'});assert.equal(rows().length,0);
});

test('repeat PIN is opt-in, each call requires a fresh confirmation and unique call ID',async()=>{
  const {request,call,rows}=setup(true);
  const {pin}=await request({categoryId:'food',consent:true,reusable:true});
  for(const ApiCallId of ['first','second']){
    assert.match(await call({ApiCallId,pin}),/=agree/);
    assert.match(await call({ApiCallId,agree:'1'}),/=clip1/);
    assert.match(await call({ApiCallId,clip1:'ok'}),/=choice1/);
    assert.match(await call({ApiCallId,choice1:'1'}),/נשמרה/);
    assert.match(await call({ApiCallId,pin}),/לא ניתן/);
  }
  assert.equal(rows().length,2);
  await request({cancel:true});
  assert.match(await call({ApiCallId:'third',pin}),/לא ניתן/);
});
test('repeat PIN is revoked on three failures across calls',async()=>{
  const {request,call}=setup(true);
  const {pin}=await request({categoryId:'food',consent:true,reusable:true});
  for(const ApiCallId of ['a','b','c'])await call({ApiCallId,pin:'00000000'});
  assert.match(await call({ApiCallId:'d',pin}),/לא ניתן/);
});

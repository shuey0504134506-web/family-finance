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
function setup(live=false,callback=()=>{},speech='הוצאתי 250.15 שקל ברמי לוי בדיירקט קטגוריה מזון'){

  const records={'approvals/demo':{status:'approved'},'aiAccess/demo':{actionsEnabled:true},
    'aiConfig/main':{actionsEnabled:true},'users/demo/categories/food':{scope:'household',name:'מזון',type:'expense',active:true}};
  db={doc:path=>path==='phoneConfig/paired'?{get:async()=>({data:()=>({...env,live,initialized:true})})}:path,collection:c=>({name:c,doc:id=>({path:c+'/'+id,delete:async()=>delete records[c+'/'+id]})}),
    runTransaction:async fn=>{
      const path=r=>r.path||r;
      return fn({get:async r=>r.name?{docs:Object.keys(records).filter(k=>k.startsWith(r.name+'/')).map(k=>({id:k.split('/').pop(),data:()=>records[k]}))}:({data:()=>structuredClone(records[path(r)])}),
        set:(r,v)=>records[path(r)]=structuredClone(v),create:(r,v)=>{assert.ok(!records[r]);records[r]=v;},
        delete:r=>delete records[path(r)]});
    }};
  global.fetch=async()=>{const wav=Buffer.alloc(75);wav.write('RIFF');wav.write('WAVE',8);return new Response(wav)};
  const {phoneTicket,phoneExpense}=install({transcribe:async()=>{await callback(records);return {text:speech}}});
  const request=(data,uid='demo')=>phoneTicket({auth:{uid},data});
  async function call(args){
    let result;
    const res={type:()=>res,set:()=>res,send:text=>result=text};
    await phoneExpense({method:'POST',is:()=>true,rawBody:Buffer.alloc(0),body:{ApiPhone:env.phone,ApiDID:env.did,ApiCallId:'a',secret:env.hook,...args}},res);
    return result;
  }
  async function start(){
    const {pin}=await request({categoryId:'food',phone:env.phone,consent:true});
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
  const {start,call,rows,records}=setup(true);
  assert.match(await start(),/250 שקלים ועוד 15 אגורות רמי לוי דיירקט/);
  assert.match(await call({choice1:'1'}),/הפעולה נשמרה/);
  await call({choice1:'1'});
  assert.equal(rows().length,1);assert.equal(rows()[0][1].amountAgorot,25015);
  const event=records['users/demo/notificationEvents/'+rows()[0][1].id];
  assert.equal(event.popup,false);assert.equal(event.to,'/household/edit/'+rows()[0][1].id);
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
  await assert.rejects(request({phone:env.phone,categoryId:'food',consent:true},'other'));
  await start();
  for(const change of [{ApiPhone:'0501111111'},{secret:'bad'},{ApiCallId:'b'}])
    assert.doesNotMatch(await call({choice1:'1',...change}),/נשמרה/);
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

const enrollment={phone:env.phone,categoryId:'food',consent:true};
test('one pairing only, subsequent calls skip code, revoke disconnects',async()=>{
 const {start,call,request}=setup(true);
 await start();await call({choice1:'3'});
 assert.match(await call({ApiCallId:'b'}),/=agree/);
 assert.equal((await request({status:true})).linked,true);
 await request({cancel:true});
 assert.match(await call({ApiCallId:'c'}),/=pin/);
});
test('second user pairs independently and cannot overwrite first link',async()=>{
 const {start,records,call,request}=setup(true);
 await start();
 for(const k of ['approvals/demo','aiAccess/demo','users/demo/categories/food'])records[k.replace('demo','other')]=records[k];
 
 const ApiPhone='0501111111',ApiCallId='othercall',base={ApiPhone,ApiCallId};
 const {pin}=await request({...enrollment,phone:ApiPhone},'other');
 assert.match(await call({...base,pin}),/=agree/);
 await call({...base,agree:'1'});await call({...base,clip1:'ok'});await call({...base,choice1:'1'});
 assert.equal(Object.keys(records).filter(k=>k.startsWith('users/other/householdTransactions/')).length,1);
});
test('incomplete speech goes only to inbox, can be corrected once',async()=>{
 const {start,records,call,request,rows}=setup(true,()=>{},'הוצאתי 250 שקל');
 assert.match(await start(),/להשלמה/);
 assert.match(await call({choice1:'1'}),/טיוטה/);
 const key=Object.keys(records).find(k=>k.includes('notificationEvents/'));
 assert.equal(records[key].popup,true);assert.equal(rows().length,0);
 const data={resolve:key.split('/').pop(),categoryId:'food',amountText:'13.50',counterparty:'מכולת',payment:'cash'};
 await assert.rejects(request({...data,amountText:'0'}));
 await request(data);await assert.rejects(request(data));assert.equal(rows().length,1);assert.equal(rows()[0][1].amountAgorot,1350);
});
test('incomplete speech can be rerecorded without saving',async()=>{
 const {start,call,records}=setup(true,()=>{},'הוצאתי');
 await start();assert.match(await call({choice1:'2'}),/=clip2/);
 await call({clip2:'ok'});await call({choice2:'3'});assert.ok(!Object.keys(records).some(k=>k.includes('/notificationEvents/')));
});
test('invalid code rejected, retries limited, revocation checked on each call',async()=>{
 const {request,call,records}=setup(true);const {pin}=await request(enrollment);
 assert.match(await call({pin:'0000000000',ApiPhone:'0502222222'}),/שגוי/);
 for(let i=0;i<5;i++)await call({pin:'0000000000'});
 assert.match(await call({pin}),/רבע שעה/);
 const fresh=setup(true);await fresh.start();fresh.records['aiAccess/demo'].actionsEnabled=false;
 assert.match(await fresh.call({ApiCallId:'new'}),/לא ניתן/);
});
for(const [speech,col] of [['רשימת קניות חלב','shoppingItems'],['משימה להתקשר למנהל','tasks'],['אני חייב לדוד 80 שקל במזומן','debts'],['דוד חייב לי 120 שקל בהעברה','debts'],['הוראת קבע 50 שקל עבור חנות במזומן קטגוריה מזון','standingOrders']]){
 test('voice write '+col+' '+speech,async()=>{
 const {start,call,records}=setup(true,()=>{},speech);
 assert.match(await start(),/לאישור אחת/);
 assert.match(await call({choice1:'1'}),/נשמרה/);
 const path=Object.keys(records).find(k=>k.startsWith('users/demo/'+col+'/'));
 assert.ok(path);const event=records['users/demo/notificationEvents/'+path.split('/').pop()];
 assert.equal(event.popup,false);assert.ok(event.to.endsWith(path.split('/').pop()));
 });
}
test('spoken category is mandatory for immediate posting and never taken from enrollment',async()=>{
 const {start,call,rows}=setup(true,()=>{},'הוצאתי 250 שקל ברמי לוי בדיירקט');
 assert.match(await start(),/להשלמה/);await call({choice1:'1'});assert.equal(rows().length,0);
});
test('first caller consumes a code once only',async()=>{
 const {request,call}=setup(true);
 const {pin}=await request({consent:true});
 assert.match(await call({pin}),/=agree/);
 assert.match(await call({pin,ApiCallId:'another',ApiPhone:'0502222222'}),/שגוי/);
});

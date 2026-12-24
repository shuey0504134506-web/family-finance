'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const original=Module._load;
let db;
Module._load=function(name,...args){
  if(name==='firebase-admin/auth')return {getAuth:()=>({verifyIdToken:async (uid,revoked)=>{assert.equal(revoked,true);return {uid}},getUser:async uid=>({uid,disabled:false})})};
  if(name==='firebase-admin/firestore')return {getFirestore:()=>db,FieldPath:{documentId:()=>'__name__'}};
  if(name==='firebase-functions/v2/https')return {onCall:(_,fn)=>fn,onRequest:(_,fn)=>fn,HttpsError:Error};
  return original.call(this,name,...args);
};
const install=require('../functions/phone/bridge');
Module._load=original;
const env={uid:'demo',phone:'0500000000',did:'0700000000',token:'test',hook:'a'.repeat(64)};
function setup(live=false,callback=()=>{},speech='הוצאתי 250.15 שקל ברמי לוי בדיירקט קטגוריה מזון',draftActions,guided=false){

  const records={'approvals/demo':{status:'approved'},'aiAccess/demo':{personal:true,providers:['groq'],actionsEnabled:true},
    'aiConfig/main':{actionsEnabled:true},'users/demo/categories/food':{scope:'household',name:'מזון',type:'expense',active:true}};
  function query(name,filters=[],sort='',length=Infinity,after=''){
    return {name,filters,sort,length,after,
      where:(field,op,value)=>{assert.equal(op,'==');return query(name,[...filters,[field,value]],sort,length);},
      orderBy:(field,direction)=>{if(field!=='__name__')assert.equal(direction,'desc');return query(name,filters,sort||field,length);},
      startAfter:(value,id)=>query(name,filters,sort,length,id?{date:value,id}:value),limit:limit=>query(name,filters,sort,limit,after)};
  }
  const batches=[];
  db={doc:path=>path==='phoneConfig/paired'?{get:async()=>({data:()=>({...env,live,guided,initialized:true})})}:path,collection:c=>({...query(c),doc:id=>({path:c+'/'+id,delete:async()=>delete records[c+'/'+id]})}),
    runTransaction:async fn=>{
      const path=r=>r.path||r;
      return fn({
        async getAll(...refs){
          batches.push(refs);
          return Promise.all(refs.map(r=>this.get(r)));
        },
        get:async r=>r.name?{docs:Object.keys(records).filter(k=>k.startsWith(r.name+'/')&&(r.sort==='date'
            ? records[k].date!==undefined&&(!r.after||records[k].date<r.after.date||
              (records[k].date===r.after.date&&k.slice(r.name.length+1)<r.after.id))
            : k.slice(r.name.length+1)>r.after)&&r.filters.every(([field,value])=>records[k][field]===value))
          .sort((a,b)=>r.sort==='__name__'?a.localeCompare(b):r.sort?String(records[b][r.sort]).localeCompare(String(records[a][r.sort]))||b.localeCompare(a):0).slice(0,r.length).map(k=>({id:k.split('/').pop(),data:()=>records[k]}))}:({data:()=>structuredClone(records[path(r)])}),
        set:(r,v)=>records[path(r)]=structuredClone(v),create:(r,v)=>{assert.ok(!records[r]);records[r]=v;},
        delete:r=>delete records[path(r)]});
    }};
  global.fetch=async()=>{const wav=Buffer.alloc(75);wav.write('RIFF');wav.write('WAVE',8);return new Response(wav)};
  const {phoneTicket,phoneExpense}=install({draftActions,transcribe:async(req,wav,field)=>{
    await callback(records);
    return {text:field?speech[field]:speech};
  }});
  const request=(data,uid='demo')=>phoneTicket({auth:{uid},rawRequest:{get:()=>"Bearer "+uid},data});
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
  return {request,call,start,records,batches,rows:()=>Object.entries(records).filter(([k])=>k.startsWith('users/demo/householdTransactions/'))};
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
 assert.match(await start(),/לאישור הקישו אחת/);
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

const two='הוצאתי 50 שקל במכולת במזומן בקטגוריה מזון ושילמתי 80 שקל בתחנה באשראי בקטגוריה תחבורה';
function batch(speech=two,transform=x=>x){
  const mock=setup(true,()=>{},speech,async({auth,data},segments)=>{
    assert.equal(auth.uid,'demo');
    assert.ok(data.categories.some(c=>c.id==='fuel'));
    assert.ok(data.payments.some(p=>p.key==='credit'));
    const {decodeDrafts}=require('../functions/ai/action-drafts');
    const drafts=segments.map(({id,text},i)=>({sourceId:id,evidence:text,kind:'transaction',type:'expense',currency:'ILS',
      amount:i?'80':'50',counterparty:i?'תחנה':'מכולת',payment:i?'credit':'cash',categoryId:i?'fuel':'food'}));
    return {drafts:decodeDrafts(JSON.stringify(transform(drafts)),data.categories,data.payments,segments),unresolved:[]};
  });
  mock.records['users/demo/categories/fuel']={scope:'household',name:'תחבורה',type:'expense',active:true};
  return mock;
}
test('single keystrokes and one atomic confirmation for two AI transactions',async()=>{
  const {request,call,rows,records}=batch();
  const {pin}=await request({consent:true});
  assert.match(await call({}),/=pin,,10,10,18,No$/);
  assert.match(await call({pin}),/=agree,,1,1,8,No$/);
  assert.match(await call({agree:'1'}),/record,\/9,\w+,no,no,no,1,45$/);
  const prompt=await call({clip1:'ok'});
  assert.match(prompt,/שמעתי .*פירוט .*50 שקלים מכולת מזומן בקטגוריה מזון .*80 שקלים תחנה אשראי בקטגוריה תחבורה.*choice1,,1,1,1,No,,,,,1,Ok,next$/);
  assert.doesNotMatch(prompt,/להשלמה/);
  assert.equal(rows().length,0);
  assert.match(await call({choice1:'1'}),/נשמרו 2/);
  await call({choice1:'1'});
  assert.deepEqual(rows().map(([,x])=>[x.counterparty,x.amountAgorot,x.paymentMethod,x.categoryId]),[['מכולת',5000,'cash','food'],['תחנה',8000,'credit','fuel']]);
  assert.equal(Object.keys(records).filter(k=>k.includes('notificationEvents/')&&!records[k].popup).length,2);
});
test('never post the transcript as merchant, only incomplete item triggers popup',async()=>{
  const {start,call,records,rows}=batch(two,a=>{a[1].counterparty=a[1].evidence;return a});
  assert.match(await start(),/להשלמה/);
  await call({choice1:'1'});
  assert.equal(rows().length,1);
  const pending=Object.values(records).filter(v=>v.popup);
  assert.equal(pending.length,1);assert.equal(pending[0].phoneDraft.counterparty,'');
  assert.equal(pending[0].phoneDraft.amountText,'80');
});
test('revoking second category stops the whole batch',async()=>{
  const {start,call,records,rows}=batch();await start();
  records['users/demo/categories/fuel'].active=false;
  await call({choice1:'1'});assert.equal(rows().length,0);
});
test('rerecord invalidates prior choices',async()=>{
  const {start,call,rows}=batch();await start();
  await call({choice1:'2'});await call({clip2:'ok'});
  await call({choice1:'1',choice2:'3'});assert.equal(rows().length,0);
});
test('local fallback for separate explicit purchases',async()=>{
  const {start,call,rows}=setup(true,()=>{},two.replace('תחבורה','מזון'));
  await start();await call({choice1:'1'});assert.equal(rows().length,2);
});
test('AI extracts two expenses from one continuous phrase with one verb',async()=>{
 const text='הוצאתי 50 שקל במכולת במזומן בקטגוריה מזון ועוד 80 שקל בתחנה באשראי בקטגוריה תחבורה';
 const {start,call,rows}=batch(text,([row])=>{
   const [first,second]=text.split(' ועוד ');
   return [{...row,evidence:first},{...row,evidence:second,amount:'80',counterparty:'תחנה',payment:'credit',categoryId:'fuel'}];
 });
 assert.doesNotMatch(await start(),/להשלמה/);await call({choice1:'1'});assert.equal(rows().length,2);
});

test('new and paired callers hear the short menu and a single digit starts recording',async()=>{
 const {call,request}=setup(true);
 const {pin}=await request({consent:true});
 assert.match(await call({}),/הפיקו קוד חד פעמי.*בשיחות הבאות.*=pin,,10,10,18,No$/);
 const greeting=await call({pin});
 assert.match(greeting,/ברוכים הבאים לניהול כספים.*הקישו אחת=agree,,1,1,8,No$/);
 assert.equal(await call({ApiCallId:'second'}),greeting);
 assert.match(await call({agree:'1'}),/הקליטו את הפעולות.*בסיום הקישו סולמית=clip1/);
});
test('one-second pauses advance choices, never commit on timeout or require another key',async()=>{
 for(const speech of [two,'הוצאתי 20 שקל',two+' ושילמתי 30 שקל']){
   const {call,start,rows}=batch(speech);
   let prompt=await start();
   for(let i=1;i<=3;i++){
     assert.ok(prompt.endsWith('הקישו אחת=choice'+i+',,1,1,1,No,,,,,1,Ok,next'));
     let next=await call({['choice'+i]:'next'});
     if(i<3){
       assert.equal(next,'read=t-להקלטה מחדש הקישו שתיים=again'+i+',,1,1,1,No,,,,,1,Ok,next');
       next=await call({['choice'+i]:'next',['again'+i]:'next'});
     }
     assert.equal(next,'read=t-לביטול הקישו שלוש=cancel'+i+',,1,1,8,No');
     assert.equal(rows().length,0);
     if(i<3){
       assert.match(await call({['cancel'+i]:'2'}),/record,/);
       prompt=await call({['clip'+(i+1)]:'ok'});
     }else assert.match(await call({cancel3:'3'}),/בוטל/);
   }
   assert.equal(rows().length,0);
 }
});
test('one press during either later option confirms exactly once',async()=>{
 for(const last of [false,true]){
   const {call,start,rows}=batch();
   await start();await call({choice1:'next'});
   if(last)await call({again1:'next'});
   const data={choice1:'next',again1:last?'next':'1',...(last?{cancel1:'1'}:{})};
   assert.match(await call(data),/נשמרו 2/);await call(data);
   assert.equal(rows().length,2);
 }
});

const mixedSpeech='סכום 250 שקלים. עסק מרכול. קטגוריה מזון. צורת תשלום דיינקט. הוצאה נוספת. סכום 350 שקלים. קטגוריה מזון. שם עסק מאפייה. צורת תשלום אשראי. חוב למשפחת דוגמה שלוש ביצים חוב כספי למשפחת בדיקה עשר שקלים. משימה להתקשר לבנק. תוסיף לרשימת קניות חלב, ביצים, גבינה ועוד כמה דברים';
const saved=(records,collection)=>Object.entries(records).filter(([key])=>key.startsWith('users/demo/'+collection+'/')).map(([,r])=>r);
test('one approval posts both labelled expenses, two kinds of debt, a task and three shopping items',async()=>{
 const {start,call,records}=setup(true,()=>{},mixedSpeech,async(req,segments)=>{
   assert.equal(segments.length,6);
   return {drafts:segments.map(({id,text})=>({sourceId:id,evidence:text,kind:'transaction',type:'expense',payment:'',counterparty:text})),unresolved:segments.map(x=>x.text)};
 });
 const prompt=await start();
 assert.match(prompt,/250 שקלים מרכול דיירקט.*350 שקלים מאפייה אשראי/);
 assert.doesNotMatch(prompt,/חסרים פרטים|אגורות/);
 assert.match(await call({choice1:'1'}),/נשמרו 8/);
 await call({choice1:'1'});
 const debts=saved(records,'debts');
 assert.equal(debts[0].category,'מצרכים / חפצים');assert.equal(debts[0].note,'שלוש ביצים');
 assert.equal(debts[0].name,'משפחת דוגמה');assert.equal(debts[0].amountAgorot,1);
 assert.equal(debts[1].amountAgorot,1000);assert.equal(debts[1].name,'משפחת בדיקה');
 assert.deepEqual(saved(records,'shoppingItems').map(r=>r.name),['חלב','ביצים','גבינה']);
 assert.equal(saved(records,'tasks')[0].title,'להתקשר לבנק');
 assert.deepEqual(saved(records,'householdTransactions').map(r=>r.paymentMethod),['direct','credit']);
 assert.equal(saved(records,'notificationEvents').length,8);
 assert.ok(saved(records,'notificationEvents').every(n=>n.popup===false));
});
test('saved default is per account, seed cannot override, explicit payment wins',async()=>{
 const {request,call,rows}=setup(true,()=>{},'הוצאתי 50 שקל בחנות קטגוריה מזון ושילמתי 80 שקל בחנות באשראי קטגוריה מזון');
 const {pin}=await request({consent:true,defaults:{expense:'cash'}});
 await call({pin});await request({status:true,defaults:{expense:'direct'}});
 await request({status:true,defaults:{expense:'cash'},seed:true});
 await assert.rejects(request({status:true,defaults:{expense:'made-up'}}));
 await call({agree:'1'});const prompt=await call({clip1:'ok'});
 assert.match(prompt,/דיירקט.*אשראי/);
 await call({choice1:'1'});
 assert.deepEqual(rows().map(([,r])=>r.paymentMethod),['direct','credit']);
});
test('item loan with missing details never delays the expense and can be corrected',async()=>{
 const {request,start,call,records,rows}=setup(true,()=>{},'הוצאתי 80 שקל במכולת במזומן קטגוריה מזון חוב מצרכים לדוד');
 assert.match(await start(),/להשלמה/);await call({choice1:'1'});
 assert.equal(rows().length,1);
 const pending=Object.entries(records).find(([,r])=>r.phoneDraft);
 assert.equal(pending[1].phoneDraft.kind,'goods');
 await request({resolve:pending[0].split('/').pop(),kind:'goods',counterparty:'דוד',direction:'owe',title:'כוס קמח'});
 assert.equal(saved(records,'debts')[0].note,'כוס קמח');
});
test('payment near matches are bounded and conflicting choices cannot use a default',()=>{
 const {spokenPayment,settle}=require('../functions/phone/spoken');
 for(const s of ['דירקט','דיירקט','דיינקט','בדינקט','צורת תשלום דיירקת'])assert.equal(spokenPayment(s),'direct');
 for(const s of ['צורת תשלום לא ידועה','באשראי או במזומן','בביט'])assert.equal(settle({kind:'expense'},s,{expense:'direct'}).payment,'');
});
test('shopping aliases and task intent work without model routing',async()=>{
 const {start,call,records}=setup(true,()=>{},'קנייה חלב, ביצים וגבינה. משימה לקנות לחם. תוסיפי לרשימת הקניות סוכר ומלח');
 await start();await call({choice1:'1'});
 assert.deepEqual(saved(records,'shoppingItems').map(r=>r.name),['חלב','ביצים','גבינה','סוכר','מלח']);
 assert.equal(saved(records,'tasks')[0].title,'לקנות לחם');
});

test('pair another number without breaking the first, unlink only the selected number',async()=>{
 const {start,call,request,records}=setup(true);
 await start();await call({choice1:'3'});
 const owner=Object.values(records).find(r=>r.linked);
 owner.issued=0;
 const second='0501111111';
 const ticket=await request({consent:true,additional:true});
 assert.match(ticket.pin,/^\d{10}$/);
 assert.equal(ticket.lines[0].phone,env.phone);
 assert.match(await call({ApiPhone:second,ApiCallId:'b',pin:ticket.pin}),/=agree/);
 const status=await request({status:true});
 assert.deepEqual(status.lines.map(x=>x.phone),[env.phone,second]);
 assert.equal(status.pending,false);
 assert.ok(!JSON.stringify(records).includes(second));
 assert.match(await call({ApiCallId:'first'}),/=agree/);
 await assert.rejects(request({cancel:true,lineId:'not-a-number'}));
 await request({cancel:true,lineId:status.lines[1].id});
 assert.match(await call({ApiPhone:second,ApiCallId:'c'}),/=pin/);
 assert.match(await call({ApiPhone:second,ApiCallId:'b',agree:'1'}),/לא ניתן/);
 assert.match(await call({ApiCallId:'still'}),/=agree/);
 assert.equal((await request({status:true})).lines.length,1);
});
test('cancel only the unclaimed code and preserve a linked line',async()=>{
 const {start,request,call}=setup(true);
 await start();
 const {pin}=await request({consent:true,additional:true});
 await request({cancelCode:true});
 assert.match(await call({ApiPhone:'0501111111',ApiCallId:'b',pin}),/שגוי/);
 assert.match(await call({ApiCallId:'c'}),/=agree/);
});
test('legacy ownership is displayed masked until the next authorized call',async()=>{
 const {start,records,request,call}=setup(true);await start();
 const owner=Object.values(records).find(r=>r.linked);
 delete owner.lines;
 const status=await request({status:true});
 assert.equal(status.lines[0].last,env.phone.slice(-4));assert.equal(status.lines[0].phone,undefined);
 assert.match(await call({ApiCallId:'legacy'}),/=agree/);
 assert.equal((await request({status:true})).lines[0].phone,env.phone);
});
test('an account cannot transfer an already linked number using another account code',async()=>{
 const {start,records,call,request}=setup(true);await start();
 for(const key of ['approvals','aiAccess'])records[key+'/different']=records[key+'/demo'];
 const {pin}=await request({consent:true},'different');
 await call({ApiCallId:'attempt',pin});
 assert.equal((await request({status:true},'different')).linked,false);
 const first=(await request({status:true})).lines[0];
 await assert.rejects(request({cancel:true,lineId:first.id},'different'));
 assert.equal((await request({status:true})).lines[0].phone,env.phone);
});

const guidedSetup=(live=true)=>setup(live,()=>assert.fail('guided calls must not transcribe'),undefined,
  ()=>assert.fail('guided calls must not analyze speech'),true);

const keyOf=prompt=>/=([a-zA-Z0-9]+),/.exec(prompt)?.[1];
const choose=(call,prompt,value)=>call({[keyOf(prompt)]:value});

test('all guided menu choices share one read without per-option timeouts',async()=>{
  const {request,call}=guidedSetup();
  assert.match(await call({}),/=pin,,10,10,18,No$/);
  const {pin}=await request({consent:true});
  const menu=await call({pin});
  assert.equal(await call({ApiCallId:'second'}),menu);
  assert.match(menu,/להוספת פעולות הקישו אחת\.t-לבירור יתרת החודש הקישו שתיים\.t-להוצאות אחרונות הקישו שלוש\.t-להכנסות אחרונות הקישו ארבע/);
  const actions=await choose(call,menu,'1');
  const amount=await choose(call,actions,'1');
  const agorot=await choose(call,amount,'10');
  const name=await choose(call,agorot,'0');
  const category=await choose(call,name,'ok');
  assert.match(category,/למזון הקישו אחת/);
  const payment=await choose(call,category,'1');
  const approval=await choose(call,payment,'5');
  const after=await choose(call,approval,'2');
  for(const [prompt,count] of [[menu,6],[actions,6],[payment,5],[approval,2],[after,3]]){
    assert.equal(prompt.match(/הקישו/g).length,count);
    assert.match(prompt,/=guided\d+,,1,1,8,No$/);
    assert.doesNotMatch(prompt,/Ok,next/);
  }
});

test('guided expense stores an app draft once and recordings play only for its owner',async()=>{
  const {request,call,records,rows}=setup(true,()=>{},{},undefined,true);
  const {pin}=await request({consent:true});
  let prompt=await call({pin});
  for(const input of ['1','1','125','5','ok','1','3'])prompt=await choose(call,prompt,input);
  assert.match(prompt,/125 שקלים ועוד 5 אגורות אשראי/);
  assert.equal(saved(records,'notificationEvents').length,0);
  const after=await choose(call,prompt,'1');
  assert.match(after,/נקלטה בהצלחה.*באפליקציה/);
  assert.equal(await choose(call,prompt,'1'),after);
  const [draft]=saved(records,'notificationEvents');
  assert.equal(draft.phoneDraft.amountText,'125.05');
  assert.equal(draft.phoneDraft.payment,'credit');
  assert.equal(draft.phoneDraft.recordings.category,undefined);
  assert.equal(draft.phoneDraft.categoryId,'food');
  const path=Object.keys(records).find(key=>key.includes('/notificationEvents/'));
  const id=path.split('/').pop();
  records['approvals/other']=records['approvals/demo'];records['aiAccess/other']=records['aiAccess/demo'];
  assert.match((await request({playRecording:id,field:'counterparty'})).audio,/^UklGR/);
  await assert.rejects(request({playRecording:id,field:'counterparty'},'other'));
  assert.equal(rows().length,0);
  await request({resolve:id,kind:'expense',categoryId:'food',counterparty:'מכולת',amountText:'125.05',payment:'credit'});
  assert.equal(rows()[0][1].amountAgorot,12505);
  await assert.rejects(request({playRecording:id,field:'counterparty'}));
  assert.match(await choose(call,after,'2'),/להוצאה/);
});

test('shopping recording starts transcription after approval only in live mode',async()=>{
  for(const live of [true,false]){
    let calls=0;
    const {request,call,records}=setup(live,()=>calls++,{title:'חלב'},undefined,true);
    const {pin}=await request({consent:true});
    let prompt=await call({pin});
    for(const input of ['1','6'])prompt=await choose(call,prompt,input);
    assert.match(prompt,/שם הפריט.*סולמית/);
    prompt=await choose(call,prompt,'ok');
    assert.match(prompt,/לאישור/);
    await choose(call,prompt,'1');
    assert.equal(calls,live?1:0);
    assert.equal(saved(records,'shoppingItems').length,live?1:0);
  }
});

test('linked numbers can hear household data directly and unlinking cuts off an open call',async()=>{
  const {request,call,records}=guidedSetup();
  const {pin}=await request({consent:true});
  const menu=await call({pin});
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date());
  const yearMonth=date.slice(0,7);
  records['users/demo/householdTransactions/expense']={type:'expense',amountAgorot:8001,date,yearMonth};
  records['users/demo/householdTransactions/income']={type:'income',amountAgorot:1000,date,yearMonth};
  records['users/demo/businessTransactions/other']={type:'income',amountAgorot:100000,date,yearMonth};
  assert.match(await choose(call,menu,'2'),/מינוס 70 שקלים ועוד 1 אגורות/);
  for(const [id,option,expected] of [['expenses','3',/הוצאות אחרונות.*80 שקלים/],['income','4',/הכנסות אחרונות.*10 שקלים/]]){
    const prompt=await call({ApiCallId:id});
    const answer=await choose(args=>call({...args,ApiCallId:id}),prompt,option);
    assert.match(answer,expected);
    assert.doesNotMatch(answer,/קוד/);
  }
  const open=await call({ApiCallId:'open'});
  await request({cancel:true});
  assert.match(await choose(args=>call({...args,ApiCallId:'open'}),open,'2'),/לא ניתן/);
  assert.match(await call({ApiCallId:'fresh'}),/=pin/);
});

test('a different caller cannot retrieve a linked account balance',async()=>{
  const {request,call}=guidedSetup();
  const {pin}=await request({consent:true});
  const menu=await call({pin});
  const stranger={ApiPhone:'0501111111',[keyOf(menu)]:'2'};
  assert.match(await call(stranger),/לא ניתן/);
  assert.match(await call({...stranger,ApiCallId:'other'}),/=pin/);
});

const automaticCases=[
  ['expense',['1','125','05','ok','1','3'],{counterparty:'מכולת.'},'householdTransactions'],
  ['income',['2','400','0','ok','1','2'],{counterparty:'מעסיק'},'householdTransactions'],
  ['debt',['3','2','80','10','ok','1'],{counterparty:'דוד'},'debts'],
  ['goods',['4','1','ok','ok'],{counterparty:'דוד',title:'כוס קמח'},'debts'],
  ['task',['5','ok'],{title:'להתקשר לבנק'},'tasks'],
  ['shopping',['6','ok'],{title:'חלב'},'shoppingItems'],
];
for(const [kind,steps,speech,collection] of automaticCases){
  test('one approval automatically posts '+kind+' once across repeated callbacks',async()=>{
    let calls=0;
    const {request,call,records,processNext}=setup(true,()=>calls++,speech,undefined,true);
    records['users/demo/categories/salary']={scope:'household',active:true,type:'income',name:'משכורת'};
    const {pin}=await request({consent:true});
    let prompt=await call({pin});
    for(const input of ['1',...steps])prompt=await choose(call,prompt,input);
    assert.match(prompt,/לאישור תמלול ושמירה/);
    assert.equal(calls,0);
    const after=await choose(call,prompt,'1');
    await choose(call,prompt,'1');
    await choose(call,after,'1');
    const id=Object.keys(records).find(k=>k.includes('/notificationEvents/')).split('/').pop();
    assert.equal(calls,Object.keys(speech).length);
    const rows=saved(records,collection);
    assert.equal(rows.length,1);
    assert.equal(rows[0].id,id);
    assert.equal(saved(records,'notificationEvents')[0].popup,false);
    if(kind==='expense')assert.deepEqual([rows[0].amountAgorot,rows[0].categoryId,rows[0].paymentMethod],[12505,'food','credit']);
    if(kind==='income')assert.equal(rows[0].categoryId,'salary');
    if(kind==='goods')assert.equal(rows[0].note,'כוס קמח');
    if(kind==='debt')assert.equal(rows[0].direction,'owed');
  });
}
for(const issue of ['quota','deactivated','revoked','removed','silence']){
  test('keep a recoverable draft on '+issue,async()=>{
    const speech={counterparty:issue==='silence'?'תודה רבה':'מכולת'};
    let calls=0;
    const {request,call,records,rows}=setup(true,records=>{
      calls++;
      if(issue==='revoked')records['aiAccess/demo'].actionsEnabled=false;
      if(issue==='deactivated')records['users/demo/categories/food'].active=false;
      if(issue==='removed')delete records['users/demo/categories/food'];
      if(issue==='quota')throw Error('quota');
    },speech,undefined,true);
    const {pin}=await request({consent:true});
    let prompt=await call({pin});

    for(const input of ['1','1','27','0','ok','1','1','1'])prompt=await choose(call,prompt,input);



    assert.equal(rows().length,0);
    const [event]=saved(records,'notificationEvents');
    assert.ok(event.popup&&event.phoneDraft.recordings.counterparty);
    assert.equal(event.phoneDraft.amountText,'27.00');
  });
}

test('a caller can hang up while transcription is still running',async()=>{
  let complete,started;
  const wait=new Promise(resolve=>{complete=resolve;});
  const recording=new Promise(resolve=>{started=resolve;});
  const {request,call,records}=setup(true,async()=>{started();await wait;},{title:'חלב'},undefined,true);
  const {pin}=await request({consent:true});
  let prompt=await call({pin});
  for(const input of ['1','6','ok'])prompt=await choose(call,prompt,input);
  const pending=choose(call,prompt,'1');
  await recording;
  const [event]=saved(records,'notificationEvents');
  assert.ok(event.phoneDraft.recordings.title&&event.processingUntil);
  const replay=await choose(call,prompt,'1');
  await choose(call,replay,'1');
  complete();
  await pending;
  assert.equal(saved(records,'shoppingItems').length,1);
  assert.equal(saved(records,'notificationEvents')[0].phoneDraft,undefined);
});

async function businessCall(speech={},count=2){
  const {request,call,records}=setup(true,()=>{},speech,undefined,true);
  for(let i=0;i<count;i++)records['users/demo/businesses/'+(i?'b'+i:'main')]={name:i?'עסק '+i:'חנות',sortOrder:i};
  const {pin}=await request({consent:true});
  const initial=await call({pin});
  assert.doesNotMatch(initial,/חנות|משולבת/);
  const lineId=(await request({status:true})).lines[0].id;
  await assert.rejects(request({lineId:'unknown',businessAccess:true}));
  assert.equal((await request({status:true})).lines[0].businessAccess,false);
  await request({lineId,businessAccess:true});
  assert.equal((await request({status:true})).lines[0].businessAccess,true);
  const next=args=>call({ApiCallId:'business',...args});
  let prompt=await next({});
  async function press(...inputs){
    for(const input of inputs)prompt=await choose(next,prompt,input);
    return prompt;
  }
  return {press,request,records,lineId};
}

test('two businesses, legacy main, filtered recent activity, exclusion, switching and revocation',async()=>{
  const {press,records,request,lineId}=await businessCall();
  assert.match(await press(),/למשק הבית הקישו אחת.*חנות הקישו שתיים.*עסק 1 הקישו שלוש.*משולבת הקישו ארבע/);
  const yearMonth=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date()).slice(0,7);
  for(let i=0;i<5;i++)records['users/demo/businessTransactions/'+i]={date:yearMonth+'-12',yearMonth,type:'expense',amountAgorot:100};
  records['users/demo/businessTransactions/other']={date:yearMonth+'-01',yearMonth,type:'expense',businessId:'b1',amountAgorot:1250};
  records['users/demo/householdTransactions/a']={yearMonth,type:'income',amountAgorot:5000};
  assert.match(await press('3','3'),/12 שקלים ועוד 50/);
  assert.match(await press('0','2','2'),/מינוס 5 שקלים/);
  assert.match(await press('0','4'),/פלוס 32 שקלים ועוד 50/);
  assert.match(await press('2','1','2'),/פלוס 50 שקלים/);
  await request({lineId,businessAccess:false});
  assert.match(await press('0'),/hangup/);
});
test('stored business wins over client input and rejects wrong category while resolving',async()=>{
  const {press,records,request}=await businessCall();
  records['users/demo/categories/shop']={type:'expense',active:true,scope:'business',businessId:'b1',name:'מזון'};
  await press('3','1','1','25','0','ok','1','1','1');
  const [event]=saved(records,'notificationEvents');
  assert.equal(event.phoneDraft.businessId,'b1');
  const resolve=Object.keys(records).find(k=>k.includes('notificationEvents/')).split('/').pop();
  const body={resolve,kind:'expense',amountText:'25',counterparty:'בדיקה',payment:'cash',businessId:'main'};
  await assert.rejects(request({...body,categoryId:'food'}));
  records['users/demo/categories/shop']={type:'expense',active:true,scope:'business',businessId:'b1',name:'מזון'};
  await request({...body,categoryId:'shop'});
  assert.equal(saved(records,'businessTransactions')[0].businessId,'b1');
  assert.equal(saved(records,'householdTransactions').length,0);
  assert.match(saved(records,'notificationEvents')[0].to,/^\/business\.b1\/edit\//);
});
test('same category name in several spaces and automatic shopping respect selection',async()=>{
  const {press,records}=await businessCall({title:'חלב',category:'מזון',counterparty:'חנות'});
  for(const businessId of ['main','b1'])records['users/demo/categories/'+businessId]={scope:'business',businessId,active:true,type:'expense',name:'מזון'};
  await press('3','1','1','10','0','ok','1','1','1');
  assert.equal(saved(records,'businessTransactions')[0].categoryId,'b1');
  await press('2','6','ok','1');
  assert.equal(saved(records,'shoppingItems')[0].businessId,'b1');
  assert.equal(saved(records,'shoppingItems')[0].scope,'business');
});
test('paging and removal during call never fall back to the household',async()=>{
  const {press,records}=await businessCall({},12);
  assert.match(await press('8'),/עסק 5/);
  assert.match(await press('8'),/עסק 10/);
  await press('2','1','5','ok');
  delete records['users/demo/businesses/b10'];
  assert.match(await press('1'),/השתנתה/);
  assert.equal(saved(records,'notificationEvents').length,0);
});
test('no businesses skips selector even with access',async()=>{
  const {press}=await businessCall({},0);
  assert.match(await press(),/להוספת פעולות/);
  assert.doesNotMatch(await press(),/החלפת חשבון/);
});

test('combined total omits excluded businesses but their own balances are available',async()=>{
  const {request,call,records}=guidedSetup();
  records['users/demo']={businessName:'ראשי'};
  records['users/demo/businesses/b2']={name:'נפרד',excludeFromHousehold:true};
  const yearMonth=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date()).slice(0,7);
  records['users/demo/businessTransactions/old']={type:'income',yearMonth,amountAgorot:1000};
  records['users/demo/businessTransactions/new']={type:'income',businessId:'b2',yearMonth,amountAgorot:2000};
  const {pin}=await request({consent:true});
  await call({pin});
  const lineId=(await request({status:true})).lines[0].id;
  await request({lineId,businessAccess:true});
  const next=args=>call({ApiCallId:'next',...args});
  let prompt=await next({});
  assert.match(prompt,/ראשי.*נפרד/);
  prompt=await choose(next,prompt,'4');
  assert.match(prompt,/פלוס 10 שקלים/);
  for(const key of ['0','3','2'])prompt=await choose(next,prompt,key);
  assert.match(prompt,/פלוס 20 שקלים/);
});

test('existing and new linked numbers require independent business opt-in',async()=>{
  const {request,call,records}=guidedSetup();
  const {pin}=await request({consent:true});
  await call({pin});
  records['users/demo/businesses/main']={name:'חנות'};
  const status=await request({status:true});
  assert.equal(status.businessDefault,false);
  const lineId=status.lines[0].id;
  assert.doesNotMatch(await call({ApiCallId:'legacy'}),/חנות|משולבת/);
  await request({lineId,businessAccess:false});
  assert.doesNotMatch(await call({ApiCallId:'restricted'}),/חנות|משולבת/);
  const second=await request({consent:true,additional:true});
  assert.doesNotMatch(await call({ApiPhone:'0501111111',ApiCallId:'second',pin:second.pin}),/חנות|משולבת/);
  assert.deepEqual((await request({status:true})).lines.map(line=>line.businessAccess),[false,false]);
  assert.doesNotMatch(await call({ApiCallId:'stillRestricted'}),/חנות|משולבת/);
  await request({lineId,businessAccess:true});
  assert.match(await call({ApiCallId:'restored'}),/חנות/);
});

test('typed number waits for matching caller confirmation; no PIN, no access before confirmation',async()=>{
  const {request,call,records}=setup(true);
  const data={consent:true,additional:true,addNumber:env.phone};
  for(const addNumber of [env.did,'123','05abcdefghi',null])
    await assert.rejects(request({...data,addNumber}));
  await assert.rejects(request({...data,consent:false}));
  const invite=await request(data);
  assert.equal(invite.pin,undefined);
  assert.equal(invite.directLast,'0000');
  assert.equal((await request({status:true})).linked,false);
  assert.match(await call({ApiPhone:'0501111111'}),/=pin/);
  const key=(await call({})).match(/=(join[a-f0-9]+),/)[1];
  assert.match(await call({[key]:'2'}),/=pin/);
  assert.match(await call({ApiCallId:'b',[key]:'1'}),/=join/);
  assert.equal((await request({status:true})).linked,false);
  assert.match(await call({[key]:'1'}),/=agree/);
  const state=await request({status:true});
  assert.equal(state.lines[0].phone,env.phone);
  assert.equal(state.pending,false);
  assert.equal(Object.keys(records).filter(k=>k.startsWith('phoneCodes/')).length,0);
  assert.match(await call({ApiCallId:'repeat'}),/=agree/);
  records['approvals/other']=records['approvals/demo'];
  records['aiAccess/other']=records['aiAccess/demo'];
  await assert.rejects(request(data,'other'));
  await assert.rejects(request(data));
  await request({cancel:true,lineId:state.lines[0].id});
  assert.match(await call({ApiCallId:'revoked'}),/=pin/);
});
test('direct invitations expire, can be cancelled and cannot replace another active invitation',async()=>{
  for(const action of ['expire','cancel','revoke']){
    const {request,call,records}=setup(true);
    const data={consent:true,additional:true,addNumber:env.phone};
    await request(data);
    records['approvals/other']=records['approvals/demo'];
    records['aiAccess/other']=records['aiAccess/demo'];
    await assert.rejects(request(data,'other'));
    const key=(await call({})).match(/=(join[a-f0-9]+),/)[1];
    if(action==='expire')records[Object.keys(records).find(k=>k.startsWith('phoneCodes/'))].until=1;
    if(action==='cancel')await request({cancelCode:true});
    if(action==='revoke')records['aiAccess/demo'].actionsAt=100;
    assert.doesNotMatch(await call({[key]:'1'}),/=agree/);
    assert.equal((await request({status:true})).linked,false);
  }
});

test('spoken lists play continuously and repeat without reading bought, completed or unrelated entries',async()=>{
  const {request,call,records}=guidedSetup();
  const {pin}=await request({consent:true});
  const menu=await call({pin});
  assert.match(menu,/רשימת הקניות הקישו חמש.*משימות הפתוחות הקישו שש/);
  for(let i=1;i<=7;i++)records['users/demo/shoppingItems/'+i]={scope:'household',bought:false,name:'פריט '+i};
  records['users/demo/shoppingItems/8']={scope:'household',bought:true,name:'חסוי'};
  records['users/demo/shoppingItems/9']={scope:'business',bought:false,name:'חסוי'};
  records['users/other/tasks/a']={scope:'household',done:false,title:'חסוי'};
  records['users/demo/tasks/a']={scope:'household',done:false,title:'לשלם חשבון&go_to_folder=/9'};
  records['users/demo/tasks/b']={scope:'household',done:true,title:'חסוי'};
  const first=await choose(call,menu,'5');
  let current=first;
  for(let i=1;i<=7;i++){
    assert.ok(current.startsWith('read=t-פריט '+i+'.t-'));
    assert.doesNotMatch(current,/חסוי|להמשך הרשימה/);
    current=await choose(call,current,'next');
  }
  assert.match(current,/סוף הרשימה/);
  const tasks=await choose(call,await choose(call,current,'2'),'6');
  assert.match(tasks,/לשלם חשבון/);
  assert.equal(tasks.split('.t-').length,2);
  assert.doesNotMatch(tasks,/חסוי|&|go_to_folder/);
  await request({cancel:true});
  assert.doesNotMatch(await choose(call,tasks,'1'),/לשלם חשבון/);
});
test('list playback respects space changes, legacy main, empty lists and dry mode',async()=>{
  const {request,call,records}=guidedSetup();
  records['users/demo/businesses/main']={name:'חנות',sortOrder:0};
  records['users/demo/businesses/shop']={name:'מחסן',sortOrder:1};
  const task={scope:'business',done:false};
  records['users/demo/tasks/main']={...task,title:'משימת חנות'};
  records['users/demo/tasks/shop']={...task,businessId:'shop',title:'משימת מחסן'};
  const {pin}=await request({consent:true});
  await call({pin});
  const {lines:[{id:lineId}]}=await request({status:true});
  await request({lineId,businessAccess:true});
  const next=args=>call({ApiCallId:'authorized-list',...args});
  let prompt=await next({});
  for(const [space,title,other] of [['2','משימת חנות','משימת מחסן'],['3','משימת מחסן','משימת חנות'],['1','אין משימות פתוחות','משימת']]){
    const list=await choose(next,await choose(next,prompt,space),'6');
    assert.ok(list.includes(title)&&!list.includes(other),list);
    prompt=await choose(next,list,'0');
  }
  const dry=guidedSetup(false);
  dry.records['users/demo/shoppingItems/x']={scope:'household',bought:false,name:'סודי'};
  const menu=await dry.call({pin:(await dry.request({consent:true})).pin});
  assert.doesNotMatch(await choose(dry.call,menu,'5'),/סודי/);
});

test('guided categories rank by count, respect household and page without recording',async()=>{
  const {request,call,records,rows}=setup(true,()=>{},{counterparty:'חנות'},undefined,true);
  for(let i=1;i<=9;i++)records['users/demo/categories/a'+i]={scope:'household',active:true,type:'expense',name:'נושא '+i,sortOrder:i};
  const period=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date()).slice(0,7);
  for(let i=0;i<3;i++)records['users/demo/householdTransactions/r'+i]={yearMonth:period,categoryId:i?'a9':'food',type:'expense',amountAgorot:i?1:999999};
  const {pin}=await request({consent:true});
  let prompt=await call({pin});
  for(const value of ['1','1','100','0','ok'])prompt=await choose(call,prompt,value);
  assert.match(prompt,/לנושא 9 הקישו אחת.*למזון הקישו שתיים.*לקטגוריות נוספות הקישו שמונה/);
  assert.doesNotMatch(prompt,/record/);
  prompt=await choose(call,prompt,'8');
  assert.match(prompt,/לעמוד הקודם הקישו תשע/);
  prompt=await choose(call,prompt,'9');
  for(const value of ['1','1','1'])prompt=await choose(call,prompt,value);
  assert.ok(rows().some(([,t])=>t.categoryId==='a9'&&t.amountAgorot===10000));
});

test('each guided key batches session and permissions without reusing an old authorization',async()=>{
  const {request,call,batches,records}=guidedSetup();
  const {pin}=await request({consent:true});
  const menu=await call({pin});
  batches.length=0;
  const actions=await choose(call,menu,'1');
  assert.match(actions,/להוצאה הקישו אחת/);
  assert.equal(batches.length,2);
  assert.match(batches[0][0],/^phoneCalls\//);
  assert.match(batches[0][1],/^phoneLinks\//);
  assert.deepEqual(batches[1],['approvals/demo']);
  records['approvals/demo'].status='blocked';
  assert.match(await choose(call,actions,'1'),/לא ניתן לאשר/);
  assert.equal(batches.length,4);
});

test('5 and 6 include open legacy rows after completed batches and isolate spaces',async()=>{
  for(const [digit,col,flag,title] of [['5','shoppingItems','bought','name'],['6','tasks','done','title']]){
    const {request,call,records}=guidedSetup();
    const menu=await call({pin:(await request({consent:true})).pin});
    const path='users/demo/'+col+'/';
    for(let i=0;i<32;i++)records[path+'a'+i]={scope:'household',[flag]:true,[title]:'סגור'};
    records[path+'b']={scope:'business',[title]:'עסקי'};
    records[path+'c']={scope:'household',[title]:'פתוח'};
    const result=await choose(call,menu,digit);
    assert.match(result,/פתוח/);
    assert.doesNotMatch(result,/סגור|עסקי/);
  }
});
test('a long completed history can be continued and long titles survive paging',async()=>{
  const {request,call,records}=guidedSetup();
  const menu=await call({pin:(await request({consent:true})).pin});
  for(let i=0;i<100;i++)records['users/demo/tasks/a'+i]={scope:'household',done:true,title:'סגור'};
  const title='א'.repeat(200);
  records['users/demo/tasks/z']={scope:'household',done:false,title};
  const page=await choose(call,menu,'6');
  assert.match(page,/Ok,next$/);
  const middle=await choose(call,page,'next');
  assert.match(middle,/Ok,next$/);
  const next=await choose(call,middle,'next');
  assert.ok(next.includes(title));
  assert.doesNotMatch(next,/סגור/);
  assert.match(await choose(call,next,'1'),/סוף הרשימה/);
  assert.equal(records['users/demo/tasks/z'].done,true);
});
for(const [digit,col,field] of [['5','shoppingItems','name'],['6','tasks','title']]){
  test('auto playback '+digit+' delivers every item once, tolerates retries and permits interruption',async()=>{
    const {request,call,records}=guidedSetup();
    const menu=await call({pin:(await request({consent:true})).pin});
    const names=Array.from({length:125},(_,i)=>'בדיקה '+(1000+i)+' '+'א'.repeat(i%7?4:110));
    names.forEach((name,i)=>records['users/demo/'+col+'/'+(1000+i)]={scope:'household',[field]:name});
    let prompt=await choose(call,menu,digit);
    const spoken=[];
    for(let i=0;i<130;i++){
      assert.doesNotMatch(prompt,/להמשך הרשימה|לעמוד הקודם/);
      spoken.push(...(prompt.match(/בדיקה [0-9]+ א+/gu)||[]));
      if(!prompt.endsWith('Ok,next'))break;
      assert.match(prompt,/להשהיה הקישו שלוש לתפריט הראשי הקישו ארבע/);
      const previous=prompt;
      prompt=await choose(call,previous,'next');
      assert.equal(await choose(call,previous,'next'),prompt);
    }
    assert.deepEqual(spoken,names);
    assert.match(prompt,/לשמיעה חוזרת/);
    prompt=await choose(call,prompt,'1');
    assert.match(prompt,/בדיקה 1000/);
    assert.match(await choose(call,prompt,'4'),/התפריט הראשי/);
    assert.ok(saved(records,col).every(row=>!row[flag]));
  });
  const flag=digit==='5'?'bought':'done';
  const path='users/demo/'+col+'/';
  async function startList(){
    const {request,records,call}=guidedSetup();
    for(let i=1;i<=3;i++)records[path+i]={[field]:'בדיקה '+i,scope:'household',[flag]:false,createdAt:i,updatedAt:i};
    const list=await choose(call,await call({pin:(await request({consent:true})).pin}),digit);
    return {request,records,call,list};
  }
  test(col+' pauses until 3, resumes same item and 4 leaves without changing it',async()=>{
    const {call,list,records}=await startList();
    let paused=await choose(call,list,'3');
    for(const digit of ['wait','next','1','2']){
      assert.match(paused,/מושהית להמשך הקישו שלוש/);
      paused=await choose(call,paused,digit);
    }
    const resumed=await choose(call,paused,'3');
    assert.match(resumed,/בדיקה 1/);
    assert.equal(await choose(call,list,'1'),resumed);
    const second=await choose(call,resumed,'2');
    assert.match(second,/בדיקה 2/);
    const main=await choose(call,await choose(call,second,'3'),'4');
    assert.match(main,/התפריט הראשי/);
    assert.ok(saved(records,col).every(row=>!row[flag]));
  });
  test(col+' rechecks item scope after pause',async()=>{
    const {call,list,records}=await startList();
    const paused=await choose(call,list,'3');
    records[path+'1'].scope='business';
    const resumed=await choose(call,paused,'3');
    assert.doesNotMatch(resumed,/בדיקה 1/);
    assert.match(resumed,/בדיקה 2/);
  });
  test(col+' key 1 marks only the current item, key 2 and silence skip, retries do not write twice',async()=>{
    const {call,list,records}=await startList();
    assert.match(list,digit==='5'?/בדיקה 1.*כנקנה הקישו אחת לפריט הבא הקישו שתיים/:/בדיקה 1.*כבוצעה הקישו אחת למשימה הבאה הקישו שתיים/);
    assert.doesNotMatch(list,/בדיקה 2|סולמית|מספר פריט|לאישור/);
    const second=await choose(call,list,'1');
    assert.match(second,/בדיקה 2/);
    assert.equal(records[path+'1'][flag],true);
    const stamp=records[path+'1'].updatedAt;
    assert.equal(await choose(call,list,'1'),second);
    assert.equal(records[path+'1'].updatedAt,stamp);
    const third=await choose(call,second,'2');
    assert.match(third,/בדיקה 3/);
    assert.equal(await choose(call,third,'9'),third);
    const end=await choose(call,third,'next');
    assert.match(end,/סוף הרשימה/);
    assert.equal(records[path+'2'][flag],false);
    assert.equal(records[path+'3'][flag],false);
    assert.match(await choose(call,end,'1'),/בדיקה 2/);
  });
  for(const action of ['rename','move','delete','revoke','already complete']){
    test(col+' rejects stale marking after '+action,async()=>{
      const {records,call,list,request}=await startList();
      const row=records[path+'1'];
      if(action==='rename')row[field]='חדש';
      if(action==='move')row.scope='business';
      if(action==='delete')delete records[path+'1'];
      if(action==='revoke')await request({cancel:true});
      if(action==='already complete')row[flag]=true;
      const before=structuredClone(records[path+'1']);
      const result=await choose(call,list,'1');
      assert.match(result,/לא ניתן לאשר|לא סומן/);
      assert.deepEqual(records[path+'1'],before);
      assert.equal(records[path+'2'][flag],false);
    });
  }
}

test('pair without AI and use all non-speech options without provider permissions',async()=>{
  const {request,call,records,batches}=guidedSetup();
  delete records['aiAccess/demo'];delete records['aiConfig/main'];
  const ticket=await request({consent:true});
  assert.equal(ticket.transcription,false);
  await call({pin:ticket.pin});
  records['users/demo/shoppingItems/a']={scope:'household',name:'חלב',bought:false};
  records['users/demo/tasks/a']={scope:'household',title:'לקנות',done:false};
  batches.length=0;
  for(const [key,match] of [['2',/יתרת התנועות/],['3',/הוצאות/],['4',/הכנסות/],['5',/חלב/],['6',/לקנות/]]){
    const next=b=>call({...b,ApiCallId:'noai'+key});
    const list=await choose(next,await next({}),key);
    assert.match(list,match);
    if(key>='5')assert.match(await choose(next,list,'1'),/סוף הרשימה/);
  }
  assert.ok(!batches.flat().some(k=>k.includes('aiAccess')));
  assert.ok(saved(records,'shoppingItems')[0].bought&&saved(records,'tasks')[0].done);
  await request({cancel:true});
  assert.match(await call({ApiCallId:'disconnected'}),/=pin/);
});
test('no speech consent: draft stays manual even when a key is added later',async()=>{
  let calls=0;
  const {request,call,records}=setup(true,()=>calls++,{title:'חלב'},undefined,true);
  const grant=records['aiAccess/demo'];
  delete records['aiAccess/demo'];
  const {pin}=await request({consent:true});
  records['aiAccess/demo']=grant;
  let p=await call({pin});
  for(const key of ['1','6','ok'])p=await choose(call,p,key);
  assert.match(p,/טיוטה להשלמה/);
  assert.match(await choose(call,p,'1'),/נשלחה להשלמה/);
  const event=saved(records,'notificationEvents')[0];
  assert.ok(event.popup&&event.phoneDraft.recordings.title);
  assert.equal(calls,0);
  assert.equal(saved(records,'shoppingItems').length,0);
  delete records['aiAccess/demo'];
  const id=Object.keys(records).find(k=>k.includes('/notificationEvents/')).split('/').pop();
  assert.ok((await request({resolve:id,title:'חלב',kind:'shopping'})).resolved);
  assert.equal(saved(records,'shoppingItems')[0].name,'חלב');
});
test('removing Groq does not drop an independent line or start transcription',async()=>{
  const {request,call,records}=guidedSetup();
  await call({pin:(await request({consent:true})).pin});
  records['aiAccess/demo']={personal:true,actionsAt:8,providers:[],actionsEnabled:false};
  assert.equal((await request({status:true})).linked,true);
  const next=b=>call({...b,ApiCallId:'changed'});
  let p=await next({});
  for(const key of ['1','5','ok'])p=await choose(next,p,key);
  assert.match(p,/טיוטה להשלמה/);
  await choose(next,p,'1');
  assert.ok(saved(records,'notificationEvents')[0].popup);
});
test('only a still-authorized legacy line may migrate to independent calls',async()=>{
  const {request,call,records}=guidedSetup();
  await call({pin:(await request({consent:true})).pin});
  const byPrefix=p=>records[Object.keys(records).find(k=>k.startsWith(p+'/'))];
  const owner=byPrefix('phoneOwners'),link=byPrefix('phoneLinks');
  delete owner.lines[0].independent;delete link.speechEpoch;
  link.epoch=owner.epoch=111;
  records['aiAccess/demo'].actionsAt=222;
  assert.match(await call({ApiCallId:'legacyBlocked'}),/hangup/);
  assert.equal((await request({status:true})).linked,false);
  records['aiAccess/demo'].actionsAt=111;
  assert.match(await call({ApiCallId:'legacyValid'}),/הקישו חמש/);
  delete records['aiAccess/demo'];
  assert.match(await call({ApiCallId:'migrated'}),/הקישו חמש/);
  records['approvals/demo'].status='blocked';
  assert.match(await call({ApiCallId:'blocked'}),/hangup/);
});

for(const [type,action] of [['expense','1'],['income','2']]){
  for(const total of [7,8,14,15,21,22]){
    test(type+' category navigation over '+total+' entries with cumulative callbacks',async()=>{
      const {request,call,records,rows}=setup(true,()=>{},{counterparty:'חנות'},undefined,true);
      delete records['users/demo/categories/food'];
      for(let i=1;i<=total;i++)records['users/demo/categories/c'+i]={
        scope:'household',active:true,type,name:'נושא '+i,sortOrder:i,
      };
      const body={pin:(await request({consent:true})).pin};
      let prompt=await call(body);
      async function press(...values){
        for(const value of values){
          const key=keyOf(prompt);
          assert.ok(key&&!Object.hasOwn(body,key),prompt);
          body[key]=value;
          prompt=await call({...body});
        }
      }
      await press('1',action,'12','05','ok');
      const last=Math.ceil(total/7);
      for(let page=1;page<=last;page++){
        if(page>1){
          await press('8');
          assert.equal(await call({...body}),prompt);
          assert.match(prompt,/לעמוד הקודם הקישו תשע/);
          await press('9');
          assert.ok(prompt.includes('עמוד '+(page-1)+' בחרו'));
          await press('8');
        }
        assert.ok(prompt.includes('לנושא '+(7*page-6)+' הקישו אחת'),prompt);
        assert.equal(prompt.includes('לקטגוריות נוספות הקישו שמונה'),page<last);
        assert.doesNotMatch(prompt,/null|undefined|hangup/);
      }
      await press('8');
      assert.match(prompt,/אין קטגוריות נוספות/);
      if(total%7)await press('7');
      assert.ok(prompt.includes('לנושא '+total+' הקישו'));
      await press(String((total-1)%7+1),'1');
      assert.ok(prompt.includes('נושא '+total));
      await press('1');
      assert.equal(rows().length,1);
      assert.equal(rows()[0][1].categoryId,'c'+total);
    });
  }
  test(type+' main menu reads just the three latest matching rows and returns to main',async()=>{
    const {request,call,records}=guidedSetup();
    let prompt=await call({pin:(await request({consent:true})).pin});
    const key=type==='expense'?'3':'4';
    prompt=await choose(call,prompt,key);
    assert.match(prompt,/אין .* להצגה/);
    prompt=await choose(call,prompt,'3');
    for(const i of [2,4,1,3,5])records['users/demo/householdTransactions/r'+i]={
      type:i===5?(type==='expense'?'income':'expense'):type,date:'2026-01-0'+i,amountAgorot:i*10000,
    };
    prompt=await choose(call,prompt,key);
    assert.match(prompt,/400 שקלים.*300 שקלים.*200 שקלים/);
    assert.doesNotMatch(prompt,/100 שקלים|500 שקלים/);
    assert.match(await choose(call,prompt,'3'),/התפריט הראשי/);
  });
}

test('recent activity uses date and id across ties, bounds sparse scans and forgets abandoned cursors',async()=>{
  const {request,call,records}=guidedSetup();
  const add=(n,type)=>records['users/demo/householdTransactions/r'+n]={
    type,date:'2026-01-01',amountAgorot:n*100,
  };
  for(let i=100;i<400;i++)add(i,[399,250,110,101].includes(i)?'income':'expense');
  let p=await call({pin:(await request({consent:true})).pin});
  const press=async key=>p=await choose(call,p,key);
  assert.match(await press('4'),/399 שקלים.*להמשך חיפוש תנועות קודמות הקישו ארבע/);
  assert.match(await press('4'),/250 שקלים.*להמשך חיפוש/);
  assert.match(await press('4'),/110 שקלים/);
  assert.doesNotMatch(p,/399 שקלים|101 שקלים|להמשך חיפוש/);
  await press('3');await press('4');await press('3');
  assert.match(await press('3'),/398 שקלים.*397 שקלים.*396 שקלים/);
  assert.doesNotMatch(p,/להמשך חיפוש/);
  await press('3');
  assert.match(await press('4'),/399 שקלים/);
});

test('recent business history never crosses accounts when continuing a sparse scan',async()=>{
  const {press,records}=await businessCall();
  for(let i=100;i<260;i++)records['users/demo/businessTransactions/r'+i]={
    type:'income',businessId:i<103?'b1':'main',amountAgorot:i*100,date:'2026-01-01',
  };
  assert.match(await press('3','4'),/להמשך חיפוש/);
  assert.match(await press('4'),/102 שקלים.*101 שקלים.*100 שקלים/);
  assert.match(await press('3','4','0','2','4'),/259 שקלים.*258 שקלים.*257 שקלים/);
});

const assert=require('node:assert/strict');
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('emulators required');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const app=initializeApp({projectId:'demo-family-finance'});
const db=require('firebase-admin/firestore').getFirestore(app);
const auth=require('firebase-admin/auth').getAuth(app);
const {phoneExpense,phoneTicket}=require('./phone/bridge')({region:'europe-west1'});
async function run(){
const uid='synthetic',cfg={initialized:true,guided:true,hook:'a'.repeat(64),did:'0700000000',token:'test',live:true};
await auth.createUser({uid});
await db.doc('phoneConfig/paired').set(cfg);
await db.doc('approvals/'+uid).set({status:'approved'});

let last='';
const times=[];
async function call(data){
 const start=performance.now();
 const res={type:()=>res,set:()=>res,send:x=>{last=x}};
 await phoneExpense({method:'POST',is:()=>true,rawBody:Buffer.alloc(12),body:{ApiPhone:'0500000000',ApiCallId:'sample',ApiDID:cfg.did,secret:cfg.hook,...data}},res);
 times.push(Math.round(performance.now()-start));
}
for(const type of ['expense','income']){
 for(let i=1;i<=21;i++)await db.doc('users/'+uid+'/categories/'+type+i).set({name:'פריט '+i,scope:'household',active:true,type,sortOrder:i});
 for(let i=1;i<=4;i++)await db.doc('users/'+uid+'/householdTransactions/'+type+i).set({type,date:'2025-01-0'+i,yearMonth:'2025-01',amountAgorot:10000*i+(type==='income'?100:0)});
}
const {pin,transcription}=await phoneTicket.run({auth:{uid},data:{consent:true}});
assert.equal(transcription,false);await call({pin});assert.match(last,/guided1/);
const fields={};
async function press(d){
 const key=last.split('=')[2].split(',')[0];
 assert.ok(key.startsWith('guided')&&!Object.hasOwn(fields,key),last);
 fields[key]=d;
 const payload={...fields};
 assert.ok(new URLSearchParams(payload).toString().length<7600);
 await call(payload);
 assert.doesNotMatch(last,/hangup/);
}
async function keys(...values){for(const d of values)await press(d)}
for(let round=1;round<=3;round++){
 for(const [key,title,re] of [['2','יתרת התנועות',/שקלים/],['3','הוצאות אחרונות',/400 שקלים.*300 שקלים.*200 שקלים/],['4','הכנסות אחרונות',/401 שקלים.*301 שקלים.*201 שקלים/]]){
  await press(key);assert.ok(last.includes(title));assert.match(last,re);await press('3');
 }
 for(const [action,type,options] of [['1','expense',5],['2','income',3]]){
  for(let n=1;n<=options;n++){
   await keys('1',action,'10','05','ok');
   assert.match(last,/עמוד 1 .*לקטגוריות נוספות הקישו שמונה/);
   await press('8');assert.match(last,/עמוד 2 .*לפריט 8 הקישו אחת.*הקישו שמונה.*הקישו תשע/);
   const same=last;await call({...fields});assert.equal(last,same);
   await press('8');assert.match(last,/עמוד 3 .*לפריט 15 הקישו אחת.*הקישו תשע/);
   await press('8');assert.match(last,/אין קטגוריות נוספות/);
   await keys('9','9','8','8','7',String(n));
   assert.match(last,/פריט 21/);
   await press(n===1?'1':'2');
   assert.match(last,n===1?/נשלחה להשלמה/:/בוטלה/);
   await press('3');
  }
 }
 for(const direction of ['1','2']){
  for(let n=1;n<=5;n++){
   await keys('1','3',direction,'97','20','ok',String(n),'2','3');
  }
  await keys('1','4',direction,'ok','ok','2','3');
 }
 for(const key of ['5','6']){
  await keys('1',key,'ok','2','2',key,'ok','2','3');
  await press(key);assert.match(last,/אין פריטים|אין משימות/);await keys('1','2');
 }
 const events=(await db.collection('users/'+uid+'/notificationEvents').get()).docs;
 assert.equal(events.length,2*round);
 for(const d of events){
   const draft=d.data().phoneDraft;
   assert.equal(draft.categoryId,draft.kind+'21');assert.equal(draft.amountText,'10.05');
 }
 console.log('Round passed',round,'all six actions, payments, directions, paging, history, empty lists, draft ids');
 // Start the next group of tests with only newly supplied fields.
 for(const k of Object.keys(fields))delete fields[k];
}
for(const key of ['2','3','4']){
 await press(key);assert.match(last,/^read=/);await press('3');assert.match(last,/התפריט הראשי/);
}
console.log('Verified 2-4 without AI');
const batchRows=db.batch();
for(let i=100;i<260;i++)batchRows.set(db.doc('users/'+uid+'/householdTransactions/s'+i),{type:i===259?'income':'expense',date:'2026-01-01',amountAgorot:i*100});
await batchRows.commit();
for(let run=1;run<=3;run++){
 await press('4');assert.match(last,/259 שקלים.*להמשך חיפוש/);
 await press('4');assert.match(last,/401 שקלים.*301 שקלים/);assert.doesNotMatch(last,/201 שקלים|259 שקלים/);
 await keys('3','3');assert.match(last,/258 שקלים.*257 שקלים.*256 שקלים/);await press('3');
 console.log('Verified sparse income cursor and expense dates',run);
}
for(const [col,flag,title,key] of [['shoppingItems','bought','name','5'],['tasks','done','title','6']]){
 const batch=db.batch(),expected=[];
 for(let i=0;i<185;i++){
   const value='מוצר '+(1000+i),closed=i<50||i%7===0;
   if(!closed)expected.push(value);
   batch.set(db.doc('users/'+uid+'/'+col+'/x'+(1000+i)),{scope:'household',[title]:value,[flag]:closed})
 }
 await batch.commit();
 const heard=[];let steps=0;
 await press(key);
 do{
   assert.match(last,/^read=/);
   assert.doesNotMatch(last,/להמשך הרשימה/);
   heard.push(...(last.match(/מוצר [0-9]+/gu)||[]));
   steps++;
   if(!last.endsWith('Ok,next'))break;
   await press('next');
 }while(steps<150);
 assert.deepEqual(heard,expected);
 console.log('Playback verified',key,heard.length,steps);
 await press('1');await press('next');
 assert.match(last,/מוצר 1050/);
 await press('3');assert.match(last,/מושהית/);
 await press('wait');assert.match(last,/מושהית/);
 await press('3');assert.match(last,/מוצר 1050/);
 await press('1');assert.match(last,/מוצר 1051/);
 const get=async i=>(await db.doc('users/'+uid+'/'+col+'/x'+i).get()).data()[flag];
 assert.equal(await get(1050),true);
 await press('2');assert.match(last,/מוצר 1052/);
 assert.equal(await get(1051),false);
 await press('3');await press('4');assert.match(last,/התפריט הראשי/);
 assert.equal(await get(1052),false);
 console.log('Playback verified all four keys',key);
}
for(const key of ['1','6','ok','1'])await press(key);
assert.match(last,/נשלחה להשלמה/);
const events=await db.collection('users/'+uid+'/notificationEvents').get();
assert.equal(events.size,7);assert.ok(events.docs.some(d=>d.data().phoneDraft.recordings.title));
console.log('Verified manual shopping draft without provider');
await press('3');
times.sort((a,b)=>a-b);
console.log('Timing ms median p95 max',times[Math.floor(times.length/2)],times[Math.floor(times.length*0.95)],times.at(-1));
await press('5');await press('next');
await auth.updateUser(uid,{disabled:true});
await call({[last.split('=')[2].split(',')[0]]:'1'});
assert.equal((await db.doc('users/'+uid+'/shoppingItems/x1051').get()).data().bought,false);
assert.match(last,/לא ניתן לאשר/);
}
run().finally(()=>deleteApp(app)).catch(e=>{console.error(e);process.exitCode=1});

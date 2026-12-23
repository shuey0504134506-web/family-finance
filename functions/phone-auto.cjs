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
const {pin,transcription}=await phoneTicket.run({auth:{uid},data:{consent:true}});
assert.equal(transcription,false);await call({pin});assert.match(last,/guided1/);
const press=d=>call({[last.split('=')[2].split(',')[0]]:d})
for(const key of ['2','3','4']){
 await press(key);assert.match(last,/^read=/);await press('3');assert.match(last,/התפריט הראשי/);
}
console.log('Verified 2-4 without AI');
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
assert.equal(events.size,1);assert.ok(events.docs[0].data().phoneDraft.recordings.title);
console.log('Verified manual shopping draft without provider');
await press('3');
times.sort((a,b)=>a-b);
console.log('Timing ms median p95 max',times[Math.floor(times.length/2)],times[Math.floor(times.length*0.95)],times.at(-1));
await press('5');await press('next');
await auth.updateUser(uid,{disabled:true});
await press('1');
assert.equal((await db.doc('users/'+uid+'/shoppingItems/x1051').get()).data().bought,false);
assert.match(last,/לא ניתן לאשר/);
}
run().finally(()=>deleteApp(app)).catch(e=>{console.error(e);process.exitCode=1});

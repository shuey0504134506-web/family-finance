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
await db.doc('aiAccess/'+uid).set({personal:true,providers:['groq'],actionsEnabled:true});
let last='';
const times=[];
async function call(data){
 const start=performance.now();
 const res={type:()=>res,set:()=>res,send:x=>{last=x}};
 await phoneExpense({method:'POST',is:()=>true,rawBody:Buffer.alloc(12),body:{ApiPhone:'0500000000',ApiCallId:'sample',ApiDID:cfg.did,secret:cfg.hook,...data}},res);
 times.push(Math.round(performance.now()-start));
}
const {pin}=await phoneTicket.run({auth:{uid},data:{consent:true}});
await call({pin});assert.match(last,/guided1/);
const press=d=>call({[last.split('=')[2].split(',')[0]]:d})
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
 }while(steps<30);
 assert.deepEqual(heard,expected);
 console.log('Playback verified',key,heard.length,steps);
 await press('1');assert.match(last,/Ok,next/);
 await press('2');assert.match(last,/התפריט הראשי/);
}
console.log('Response times ms',times.join(' '));
await press('5');
await press('next');
assert.match(last,/מספר 1 מוצר 1050/);
await press('4');await press('1');
assert.match(last,/לסמן כנקנה את מוצר 1050/);
await press('1');
assert.match(last,/סומן כנקנה.*מספר 2 מוצר 1051/);
const bought=await db.doc('users/'+uid+'/shoppingItems/x1050').get();
assert.equal(bought.data().bought,true);
await press('4');await press('2');
assert.match(last,/לסמן כנקנה את מוצר 1051/);
await auth.updateUser(uid,{disabled:true});
await press('1');
assert.equal((await db.doc('users/'+uid+'/shoppingItems/x1051').get()).data().bought,false);
console.log('Playback verified purchase and disabled user');
assert.match(last,/לא ניתן לאשר/);
}
run().finally(()=>deleteApp(app)).catch(e=>{console.error(e);process.exitCode=1});

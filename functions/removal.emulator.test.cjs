const test = require('node:test');
const assert = require('node:assert/strict');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {removeAccount,resumeRemoval,selfRemoval}=require('./account-removal');
const {requirePhoneIdentity,checkBusinessSession}=require('./phone/authorization');
const {accountMessage}=require('./phone/guided');

test('two accounts, two businesses, revocation, reassignment and retry',
  {skip:process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8181'}, async t=>{
  const projectId='demo-finance-removal';
  const app=initializeApp({projectId});
  t.after(()=>deleteApp(app));
  const db=getFirestore(app);
  const a='alice', b='bob';
  const put=(path,value)=>db.doc(path).set(value);
  const read=async path=>(await db.doc(path).get()).data();
  async function status(uid,path) {
    const now=Math.floor(Date.now()/1000);
    const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
    const token=enc({alg:'none',typ:'JWT'})+'.'+enc({sub:uid,user_id:uid,aud:projectId,
      iss:'https://securetoken.google.com/'+projectId,iat:now,exp:now+600,auth_time:now,
      firebase:{sign_in_provider:'password'}})+'.';
    return (await fetch('http://127.0.0.1:8181/v1/projects/'+projectId+'/databases/(default)/documents/'+path,
      {headers:{Authorization:'Bearer '+token}})).status;
  }
  for(const uid of [a,b]){
    await put('approvals/'+uid,{status:'approved'});
    for(const path of ['backupSecrets/key','businesses/main','notificationEvents/event'])
      await put('users/'+uid+'/'+path,{name:uid});
  }
  for(const path of ['backupSecrets/key','businesses/main']){
    assert.equal(await status(a,'users/alice/'+path),200);
    assert.equal(await status(b,'users/alice/'+path),403);
  }
  for(const [businessId,amountAgorot] of [['main',1100],['second',2200],['',3300]]){
    const col=businessId?'businessTransactions':'householdTransactions';
    await put('users/alice/'+col+'/'+(businessId||'home'),{yearMonth:'2026-01',type:'income',businessId,amountAgorot});
    const session=businessId?{business:{id:businessId,name:'demo'}}:{};
    checkBusinessSession({businessAccess:true},session);
    if(businessId)assert.throws(()=>checkBusinessSession({businessAccess:false},session));
    else checkBusinessSession({},session);
    const result=await db.runTransaction(tx=>accountMessage(tx,db,a,1,'2026-01-01',session));
    assert.ok(result.includes((amountAgorot/100)+' שקלים'));
  }
  await assert.rejects(requirePhoneIdentity({getUser:async()=>({uid:a,disabled:true})},a));
  await assert.rejects(requirePhoneIdentity({getUser:async()=>{throw Error('missing')}},a));
  await assert.rejects(selfRemoval({auth:{uid:a},data:{uid:b}}, {}, db, []),{code:'unauthenticated'});
  for(const path of ['phoneLinks/one','phoneLinks/two','phoneCodes/invite','phoneCalls/call','messages/m','aiUsage/alice/months/jan'])
    await put(path,{uid:a});
  await put('aiUsage/_global',{total:42,last:{uid:a,model:'synthetic'}});
  let deleted=false;
  const auth={updateUser:async()=>assert.equal((await read('approvals/alice')).status,'blocked'),
    revokeRefreshTokens:async()=>{},deleteUser:async uid=>{assert.equal(uid,a);deleted=true;}};
  const original=db.recursiveDelete.bind(db);
  db.recursiveDelete=async()=>{throw Error('interrupted')};
  await assert.rejects(removeAccount(db,auth,a),/interrupted/);
  assert.equal(deleted,false);
  assert.equal(await status(a,'users/alice/backupSecrets/key'),403);
  await put('phoneLinks/two',{uid:b});
  await put('phoneCodes/invite',{uid:b});
  db.recursiveDelete=original;
  const job = await read('accountRemovalJobs/alice');
  await resumeRemoval(db,auth,a,job.id);
  assert.equal(await read('accountRemovalJobs/alice'),undefined);
  await resumeRemoval(db,{updateUser:async()=>assert.fail('stale event')},a,job.id);
  assert.equal(deleted,true);
  for(const path of ['users/alice/notificationEvents/event','users/alice/backupSecrets/key','phoneLinks/one',
    'phoneCalls/call','messages/m','aiUsage/alice/months/jan'])assert.equal(await read(path),undefined,path);
  for(const path of ['phoneLinks/two','phoneCodes/invite'])assert.equal((await read(path)).uid,b);
  assert.equal((await read('aiUsage/_global')).total,42);
  assert.equal((await read('aiUsage/_global')).last,undefined);
  assert.equal(await status(b,'users/bob/backupSecrets/key'),200);
});

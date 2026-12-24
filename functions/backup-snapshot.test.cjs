'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {captureBackupSignature} = require('./backup-snapshot');

test('backup digest canonicalizes field and document order without losing array order', async () => {
  const {digestBackupRows}=await import('./backup-digest.mjs');
  const one=[{id:'b',nested:{z:2,a:1},list:['x','y']},{id:'a',amount:10}];
  const two=[{amount:10,id:'a'},{list:['x','y'],nested:{a:1,z:2},id:'b'}];
  assert.equal(await digestBackupRows(one),await digestBackupRows(two));
  assert.notEqual(await digestBackupRows(one),await digestBackupRows([{...one[0],list:['y','x']},one[1]]));
  await assert.rejects(digestBackupRows([{id:'dup'},{id:'dup'}]));
});

test('server signature uses one read-only transaction and excludes first run and unrequested images',async()=>{
  const {digestBackupRows,BACKUP_COLLECTIONS}=await import('./backup-digest.mjs');
  const calls=[];
  const data = {
    'approvals/synthetic':{status:'approved'},
    'settings':[{id:'firstRun',private:true},{id:'main',amount:2}],
    'householdTransactions':[{id:'entry',amountAgorot:10}],
  };
  const ref = path => ({path,collection:name=>ref(path+'/'+name),doc:name=>ref(path+'/'+name)});
  const db={collection:ref,runTransaction:async(job,options)=>{
    assert.deepEqual(options,{readOnly:true});
    calls.push('transaction');
    return job({getAll:async(...refs)=>refs.map(r=>({data:()=>data[r.path],get:key=>data[r.path]?.[key]})),
      get:async r=>{const name=r.path.split('/').pop();calls.push(name);return {docs:(data[name]??[]).map(({id,...row})=>({id,data:()=>row}))};}});
  }};
  const result=await captureBackupSignature(db,'synthetic',false);
  assert.equal(result.hashes.length,BACKUP_COLLECTIONS.length);
  assert.equal(result.hashes[BACKUP_COLLECTIONS.indexOf('settings')],await digestBackupRows([{id:'main',amount:2}]));
  assert.equal(calls.includes('attachments'),false);
  assert.equal(result.hashes[BACKUP_COLLECTIONS.indexOf('attachments')],await digestBackupRows([]));
  data['approvals/synthetic']={status:'blocked',deletionPending:true};
  calls.length=0;
  await assert.rejects(captureBackupSignature(db,'synthetic',true),{code:'permission-denied'});
  assert.deepEqual(calls,['transaction']);
});

test('real emulator proves mixed before/after collections cannot match the snapshot digest', {
  skip:process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8182'
},async t=>{
  const {initializeApp,deleteApp}=require('firebase-admin/app');
  const {getFirestore}=require('firebase-admin/firestore');
  const app=initializeApp({projectId:'demo-finance-snapshot'},'backup-digest-test');
  t.after(()=>deleteApp(app));
  const db=getFirestore(app),uid='synthetic-digest-owner';
  await db.doc('approvals/'+uid).set({status:'approved'});
  const src=db.doc('users/'+uid+'/householdTransactions/entry');
  const dst=db.doc('users/'+uid+'/businessTransactions/entry');
  const old={amountAgorot:10000,createdAt:1};
  await src.set(old);
  const before=await captureBackupSignature(db,uid,true);
  let moved=false;
  // Deliberately move the document between the two collection reads, while
  // the real read-only server transaction is still running.
  const wrapped={
    collection:db.collection.bind(db),
    runTransaction:(work,opts)=>db.runTransaction(async tx=>work({
      getAll:tx.getAll.bind(tx),
      get:async query=>{
        const result=await tx.get(query);
        if (!moved && query.path?.endsWith('/businessTransactions')) {
          moved=true;
          await db.runTransaction(async write=>{
            const row=await write.get(src);
            write.set(dst,{...row.data(),businessId:'synthetic-biz'});
            write.delete(src);
          });
        }
        return result;
      },
    }),opts),
  };
  const during=await captureBackupSignature(wrapped,uid,true);
  assert.equal(moved,true);
  assert.deepEqual(during.hashes,before.hashes);
  const after=await captureBackupSignature(db,uid,true);
  const {digestBackupRows,BACKUP_COLLECTIONS}=await import('./backup-digest.mjs');
  const h=BACKUP_COLLECTIONS.indexOf('householdTransactions'),b=BACKUP_COLLECTIONS.indexOf('businessTransactions');
  assert.equal(before.hashes[h],await digestBackupRows([{id:'entry',...old}]));
  assert.equal(before.hashes[b],await digestBackupRows([]));
  assert.equal(after.hashes[h],await digestBackupRows([]));
  assert.equal(after.hashes[b],await digestBackupRows([{id:'entry',...old,businessId:'synthetic-biz'}]));
  const mixed=[...after.hashes];mixed[h]=before.hashes[h];
  assert.notDeepEqual(mixed,before.hashes);
  assert.notDeepEqual(mixed,after.hashes);
  await db.doc('approvals/'+uid).set({status:'blocked',deletionPending:true});
  await assert.rejects(captureBackupSignature(db,uid,true),{code:'permission-denied'});
});

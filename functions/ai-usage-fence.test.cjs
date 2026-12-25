'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {takeAiQuota, recordAccountTokens} = require('./ai-runtime');
const {recordReviewUsage} = require('./review-usage');

function store(approval) {
  const uid='synthetic-user';
  const docs=new Map(approval ? [['approvals/'+uid,approval]] : []);
  const writes=[];
  const ref=path=>({path});
  const snapshot=r=>({
    exists: docs.has(r.path),
    data:()=>docs.get(r.path),
    get:key=>docs.get(r.path)?.[key],
  });
  return {uid,docs,writes,
    collection:name=>({doc:id=>ref(name+'/'+id)}),
    runTransaction:async job=>{
      const staged=[];
      const result=await job({
        get:async r=>snapshot(r),
        getAll:async (...refs)=>refs.map(snapshot),
        set:(r,data,options)=>staged.push({path:r.path,data,options}),
      });
      writes.push(...staged);
      return result;
    },
  };
}

test('quota is not recreated after deletion, including approval with a deletion flag',async()=>{
  for(const approval of [undefined,{status:'blocked',deletionPending:true},{status:'approved',deletionPending:true}]) {
    const db=store(approval);
    await assert.rejects(takeAiQuota(db.uid,{perUserDaily:10},db),{code:'permission-denied'});
    assert.equal(db.writes.length,0);
  }
});

test('approved accounts retain usage and quota; global costs survive deletion without personal metrics',async()=>{
  const db=store({status:'approved'});
  assert.deepEqual(await takeAiQuota(db.uid,{perUserDaily:10},db),{remaining:9});
  await recordAccountTokens(db,db.uid,12);
  assert.deepEqual(db.writes.map(w=>w.path),['aiUsage/'+db.uid,'aiUsage/'+db.uid,'aiUsage/_global']);
  db.writes.length=0;
  db.docs.set('approvals/'+db.uid,{status:'blocked',deletionPending:true});
  await recordReviewUsage({db,uid:db.uid,usedModel:'synthetic',finishReason:'stop',lastUsage:{promptTokenCount:12},startedMs:Date.now(),answerChars:0});
  assert.deepEqual(db.writes.map(w=>w.path),['aiUsage/_global']);
  assert.equal(db.writes[0].data.last,undefined);
});

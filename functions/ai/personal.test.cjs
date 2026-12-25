const test=require('node:test');
const assert=require('node:assert/strict');
const {seal,open,savePersonal,personalConfig,changes}=require('./personal');
const {recordProviderFailure,availableCandidate,candidatesFor}=require('./routing');
process.env.AI_VAULT_KEY=require('node:crypto').randomBytes(32).toString('base64');
const sample='synthetic-test-key-12345678';
function store(approvedUid){
  const docs=new Map();
  if(approvedUid)docs.set("approvals/"+approvedUid,{status:"approved"});
  return {docs,collection:name=>({doc:id=>{
    const path=name+'/'+id;
    return {path,get:async()=>({data:()=>docs.get(path),get:key=>docs.get(path)?.[key]})};
  }}),runTransaction:fn=>fn({get:r=>r.get(),getAll:(...refs)=>Promise.all(refs.map(r=>r.get())),set:(r,v)=>docs.set(r.path,v),delete:r=>docs.delete(r.path)})};
}
test('encrypted credentials cannot be read by another UID or changed silently',()=>{
  const record=seal('one',{key:sample});
  assert(!JSON.stringify(record).includes(sample));
  assert.equal(open('one',record).key,sample);
  assert.throws(()=>open('two',record));
  assert.throws(()=>open('one',{...record,tag:''}));
});
test('no owner fallback, no keys in status, explicit removal and conflict handling',async()=>{
  const db=store('one');
  db.docs.set('aiConfig/main',{apiKey:sample});
  await assert.rejects(personalConfig(db,'one'));
  const status=await savePersonal(db,'one',{revision:0,keys:{google:sample,groq:sample+'B'}});
  assert(!JSON.stringify(status).includes(sample));
  assert(!JSON.stringify(db.docs.get('aiAccess/one')).includes(sample));
  await assert.rejects(personalConfig(db,'two'));
  await assert.rejects(savePersonal(db,'one',{revision:0,keys:{google:null}}));
  const cfg=await personalConfig(db,'one');
  assert.deepEqual(candidatesFor(cfg,true,4).slice(0,2).map(c=>c.provider),['google','groq']);
  await savePersonal(db,'one',{revision:status.revision,keys:{google:null,groq:null}});
  await assert.rejects(personalConfig(db,'one'));
  await assert.rejects(changes({unknown:sample}));
  await assert.rejects(changes({groq:'short'}));
});
test('one rejected key cannot disable the same provider for other accounts',()=>{
  const c={provider:'google',model:'auto',apiKey:sample};
  recordProviderFailure(c,401,100);
  assert.equal(availableCandidate(c,101),false);
  assert.equal(availableCandidate({...c,apiKey:sample+'B'},101),true);
});
test('session keys belong to one uid, never touch storage and never use the owner key',async()=>{
  const db=store();
  const input={sessionOwner:'one',sessionKeys:{groq:sample},sessionRevision:32};
  const cfg=await personalConfig(db,'one',input);
  assert.deepEqual(Object.keys(cfg.providers),['groq']);
  assert.equal(cfg.reviewCacheEnabled,false);
  assert.equal(db.docs.size,0);
  await assert.rejects(personalConfig(db,'two',input));
  await assert.rejects(personalConfig(db,'one',{...input,sessionKeys:{groq:null}}));
  await assert.rejects(personalConfig(db,'one'));
});

const accountA='a'.repeat(32), accountB='b'.repeat(32);
const cloudflareBase='https://api.cloudflare.com/client/v4/accounts';
const providerReply=(result,more={})=>({ok:true,status:200,json:async()=>({success:true,result,...more})});

test('Cloudflare checks metadata for a unique discovered account without running inference',async t=>{
  const stub=t.mock.method(globalThis,'fetch',async url=>{
    if(url===cloudflareBase+'?per_page=50')return providerReply([{id:accountA,name:'Synthetic workspace'}]);
    if(url===cloudflareBase+'/'+accountA+'/ai/models/search?per_page=1')return providerReply([]);
    throw Error('unexpected endpoint');
  });
  const patch=await changes({cloudflare:sample});
  assert.equal(patch.cloudflare.accountId,accountA);
  assert.equal(stub.mock.callCount(),2);
  for(const {arguments:[,options]} of stub.mock.calls){
    assert.equal(options.redirect,'error');
    assert.equal(options.body,undefined);
    assert.equal(options.headers.Authorization,'Bearer '+sample);
  }
});

test('Cloudflare reports safe choices without guessing, even if a later page exists',async t=>{
  const stub=t.mock.method(globalThis,'fetch',async()=>providerReply([
    {id:accountA,name:'Demo',privateField:'does not belong in choices'},
  ],{result_info:{total_count:2}}));
  await assert.rejects(changes({cloudflare:sample}),e=>{
    assert.equal(e.code,'invalid-argument');
    assert.deepEqual(e.details,{reason:'choose',accounts:[{id:accountA,name:'Demo'}]});
    return true;
  });
  assert.equal(stub.mock.callCount(),1);
});

test('Explicit Cloudflare account stays in the temporary provider config for its owner only',async t=>{
  const db=store();
  const stub=t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,cloudflareBase+'/'+accountB+'/ai/models/search?per_page=1');
    return providerReply([]);
  });
  const input={sessionOwner:'one',sessionKeys:{cloudflare:sample},sessionRevision:32,cloudflareAccountId:accountB};
  assert.equal((await personalConfig(db,'one',input)).providers.cloudflare.accountId,accountB);
  assert.equal(db.docs.size,0);
  await assert.rejects(personalConfig(db,'two',input),{code:'permission-denied'});
  assert.equal(stub.mock.callCount(),1);
});

test('Cloudflare invalid selection and rejected metadata access leave configuration unchanged',async t=>{
  const db=store();
  const stub=t.mock.method(globalThis,'fetch',async()=>({ok:false,status:403}));
  await assert.rejects(savePersonal(db,'one',{revision:0,keys:{cloudflare:sample},cloudflareAccountId:'not-an-id'}),
    e=>e.details?.reason==='id');
  assert.equal(stub.mock.callCount(),0);
  await assert.rejects(savePersonal(db,'one',{revision:0,keys:{cloudflare:sample},cloudflareAccountId:accountB}),
    e=>e.details?.reason==='workers');
  assert.equal(stub.mock.callCount(),1);
  assert.equal(db.docs.size,0);
});

test('Cloudflare uses the exact selected account for a normal persistent save',async t=>{
  const db=store('one');
  const stub=t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,cloudflareBase+'/'+accountB+'/ai/models/search?per_page=1');
    return providerReply([]);
  });
  const status=await savePersonal(db,'one',{revision:0,keys:{cloudflare:sample},cloudflareAccountId:accountB});
  assert.deepEqual(status.providers,['cloudflare']);
  assert.equal(status.cloudflareAccountId,undefined);
  assert.equal((await personalConfig(db,'one')).providers.cloudflare.accountId,accountB);
  assert.equal(stub.mock.callCount(),1);
});

test('persistent key save rechecks approval after slow provider validation',async t=>{
  const db=store('one');
  let unblock,entered;
  const held=new Promise(resolve=>{unblock=resolve;});
  const started=new Promise(resolve=>{entered=resolve;});
  t.mock.method(globalThis,'fetch',async()=>{entered();await held;return providerReply([]);});
  const pending=savePersonal(db,'one',{revision:0,keys:{cloudflare:sample},cloudflareAccountId:accountA});
  await started;
  db.docs.set('approvals/one',{status:'blocked',deletionPending:true});
  db.docs.delete('aiVault/one');
  db.docs.delete('aiAccess/one');
  unblock();
  await assert.rejects(pending,{code:'permission-denied'});
  assert.equal(db.docs.has('aiVault/one'),false);
  assert.equal(db.docs.has('aiAccess/one'),false);
});
test('persistent AI keys cannot be recreated when deletion is pending',async()=>{
  const db=store('one');
  db.docs.set('approvals/one',{status:'approved',deletionPending:true});
  await assert.rejects(savePersonal(db,'one',{revision:0,keys:{google:sample}}),{code:'permission-denied'});
  assert.equal(db.docs.has('aiVault/one'),false);
  assert.equal(db.docs.has('aiAccess/one'),false);
});

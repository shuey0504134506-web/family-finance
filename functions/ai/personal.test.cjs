const test=require('node:test');
const assert=require('node:assert/strict');
const {seal,open,savePersonal,personalConfig,changes}=require('./personal');
const {recordProviderFailure,availableCandidate,candidatesFor}=require('./routing');
const {validateFile,download}=require('../notice-files');
process.env.AI_VAULT_KEY=require('node:crypto').randomBytes(32).toString('base64');
const sample='synthetic-test-key-12345678';
function store(){
  const docs=new Map();
  return {docs,collection:name=>({doc:id=>{
    const path=name+'/'+id;
    return {path,get:async()=>({data:()=>docs.get(path)})};
  }}),runTransaction:fn=>fn({get:r=>r.get(),set:(r,v)=>docs.set(r.path,v),delete:r=>docs.delete(r.path)})};
}
test('encrypted credentials cannot be read by another UID or changed silently',()=>{
  const record=seal('one',{key:sample});
  assert(!JSON.stringify(record).includes(sample));
  assert.equal(open('one',record).key,sample);
  assert.throws(()=>open('two',record));
  assert.throws(()=>open('one',{...record,tag:''}));
});
test('no owner fallback, no keys in status, explicit removal and conflict handling',async()=>{
  const db=store();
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
test('only addressed recipients can download an attachment',async()=>{
  const db=store(), id='A'.repeat(20);
  const file={name:'guide.pdf',mime:'application/pdf',data:Buffer.from('%PDF-1.7\n%%EOF').toString('base64')};
  db.docs.set('noticeFiles/'+id,file);
  db.docs.set('approvals/one',{noticeHistory:[{file:{id}}]});
  assert.deepEqual(await download(db,'one',id),file);
  await assert.rejects(download(db,'two',id));
  assert.throws(()=>validateFile({...file,mime:'image/png'}));
  assert.throws(()=>validateFile({...file,data:'X'.repeat(960001)}));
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

test('Cloudflare discovers a single account and encrypts the selection, without inference',async t=>{
  const id='1'.repeat(32),db=store(),requests=[];
  t.mock.method(global,'fetch',async(url,options)=>{
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,'Bearer '+sample);
    requests.push(url);
    return Response.json({success:true,result:[{id}]});
  });
  const status=await savePersonal(db,'one',{keys:{cloudflare:sample},revision:0});
  assert.deepEqual(requests,[
    'https://api.cloudflare.com/client/v4/accounts?per_page=50',
    'https://api.cloudflare.com/client/v4/accounts/'+id+'/ai/models/search?per_page=1']);
  assert.equal((await personalConfig(db,'one')).providers.cloudflare.accountId,id);
  assert(!JSON.stringify(status).includes(id));
  assert(!JSON.stringify(db.docs.get('aiVault/one')).includes(id));
});
test('Cloudflare never guesses between accounts; explicit choice only uses Workers AI',async t=>{
  const id='a'.repeat(32),other='b'.repeat(32),db=store();
  const request=t.mock.method(global,'fetch',async()=>Response.json({success:true,result:[{id,name:'A',extra:sample},{id:other,name:'B'}]}));
  await assert.rejects(changes({cloudflare:sample}),e=>e.details.reason==='choose'&&
    e.details.accounts.length===2&&!JSON.stringify(e.details).includes(sample));
  await assert.rejects(changes({cloudflare:sample},'../bad'),e=>e.details.reason==='id');
  assert.equal(request.mock.callCount(),1);
  request.mock.mockImplementation(async url=>url.includes('/'+other+'/ai/models/search')?
    Response.json({success:true,result:[]}):new Response(null,{status:403}));
  await assert.rejects(changes({cloudflare:sample}),e=>e.details.reason==='discovery');
  await assert.rejects(changes({cloudflare:sample},id),e=>e.details.reason==='workers');
  const session=await personalConfig(db,'one',{sessionOwner:'one',sessionKeys:{cloudflare:sample},cloudflareAccountId:other});
  assert.equal(session.providers.cloudflare.accountId,other);
  request.mock.mockImplementation(async()=>{throw Error(sample);});
  await assert.rejects(changes({cloudflare:sample}),e=>e.code==='unavailable'&&!e.message.includes(sample));
});

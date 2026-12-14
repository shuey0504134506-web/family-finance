const test=require('node:test'),assert=require('node:assert/strict');
const {pilot,parse}=require('./pilot.cjs');
const {audio}=require('./server.cjs');
const env={HOOK:'x'.repeat(40),PHONE:'0500000000',DID:'0700000000',PIN:'000000'};
const call={secret:env.HOOK,ApiPhone:env.PHONE,ApiDID:env.DID,ApiCallId:'abc'};
const example='הוצאתי 250 שקל ברמי לוי בדיירקט';
test('merchant and payment',()=>{
  const d=parse(example);
  assert.deepEqual([d.counterparty,d.payment,d.amountText],['רמי לוי','direct','250']);
});
test('reject income, multiple, USD, ambiguous',()=>{
  for(const line of ['קיבלתי 100','שילמתי 12 ועוד 13','שילמתי 52 USD','אולי']) assert.equal(parse(line),null);
});
test('readback and replay',async()=>{
  const run=pilot(env,async file=>{assert.match(file,/^[a-f0-9]{24}$/);return example.replace('250','250.15')});
  const step=b=>run({...call,...b});
  assert.match(await step({}),/=pin/);
  assert.match(await step({pin:env.PIN}),/=agree/);
  assert.match(await step({agree:'1'}),/record/);
  assert.match(await step({clip:'ok'}),/250 שקלים ועוד 15 אגורות רמי לוי דיירקט/);
  assert.match(await step({confirm:'1'}),/הניסוי אושר/);
  assert.doesNotMatch(await step({confirm:'1'}),/אושר/);
});
test('wrong secret, caller, pin and stale sessions',async()=>{
  let time=0;
  const run=pilot(env,assert.fail,()=>time);
  for(const b of [{secret:''},{ApiPhone:''}]) assert.match(await run({...call,...b}),/לא ניתן/);
  await run(call);
  assert.match(await run({...call,pin:'111111'}),/לא ניתן/);
  time+=200000;
  assert.match(await run({...call,pin:env.PIN}),/לא ניתן/);
});
test('reject invalid download before Groq',async()=>{
  let count=0;
  await assert.rejects(audio('abc',{},async()=>{count++;return new Response('error')}));
  assert.equal(count,1);
});
test('mocked provider pipeline',async()=>{
  const wav=Buffer.alloc(80);wav.write('RIFF');wav.write('WAVE',8);
  const text=await audio('abc',{},async(url,options)=>{
    if(url.includes('DownloadFile')){
      assert.equal(options.body.get('path'),'ivr2:9/abc.wav');
      return new Response(wav);
    }
    assert.equal(options.body.get('language'),'he');
    assert.equal(options.body.get('file').type,'audio/wav');
    return Response.json({text:example});
  });
  assert.equal(text,example);
});

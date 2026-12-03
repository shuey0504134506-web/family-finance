const {test}=require('node:test');
const assert=require('node:assert/strict');
const {decodeDrafts,canDraftActions}=require('./action-drafts');
test('action creation requires explicit independent user and global grants',()=>{
  assert.equal(canDraftActions(undefined,{actionsEnabled:true}),false);
  assert.equal(canDraftActions({enabled:true},{enabled:true,actionsEnabled:true}),false);
  assert.equal(canDraftActions({actionsEnabled:true},{enabled:true}),false);
  assert.equal(canDraftActions({actionsEnabled:true},{actionsEnabled:false}),false);
  assert.equal(canDraftActions({actionsEnabled:true,enabled:false},{actionsEnabled:true,enabled:false}),true);
});
const categories=[{type:'expense',id:'food'}];
const payments=[{type:'expense',key:'cash'}];
test('supports a mixed list of editable proposals',()=>{
  const rows=decodeDrafts(JSON.stringify([
    {kind:'transaction',type:'expense',amount:350,date:'2026-11-27',categoryId:'food',payment:'cash',currency:'ILS'},
    {kind:'standing',type:'expense',amount:99,categoryId:'food',payment:'cash'},
    {kind:'debt',direction:'owe',amount:50,payment:'cash'},
    {kind:'task',title:'call',remind:'date',remindDate:'2026-12-01'},
    {kind:'shopping',title:'milk'}
  ]),categories,payments);
  assert.deepEqual(rows.map(r=>r.kind),['transaction','standing','debt','task','shopping']);
  assert.equal(rows[0].amountText,'350');
  assert.equal(rows[0].categoryId,'food');
  assert.equal(rows[2].payment,'cash');
});
test('does not accept invented categories, payment keys, or action types',()=>{
  const [row]=decodeDrafts(JSON.stringify([{kind:'transaction',type:'expense',categoryId:'fake',payment:'fake',currency:'BTC'}]),categories,payments);
  assert.equal(row.categoryId,'');assert.equal(row.payment,'');assert.equal(row.currency,'');
  assert.throws(()=>decodeDrafts('[{"kind":"delete"}]',categories,payments));
  assert.throws(()=>decodeDrafts(JSON.stringify(Array(21).fill({kind:'task'})),categories,payments));
});

const { prepareActionInput, requestDrafts, validDate } = require('./action-drafts');
const input = {
  text: '', date:'2026-12-03', currency:'ILS',
  categories:[{id:'income-work',type:'income',name:'עבודה'},{id:'expense-food',type:'expense',name:'מזון'}],
  payments:[{key:'cash',type:'income',name:'מזומן'},{key:'transfer',type:'income',name:'העברה'},{key:'direct',type:'expense',name:'דיירקט'}],
};

test('recognizes several Hebrew incomes, including one sentence, and a direct-card expense locally', () => {
  const result = prepareActionInput({...input,text:'קיבלתי 500 מיוסי בהעברה ועוד 700 מדני במזומן\nשילמתי 1,250.50 לרמי לוי בדיירקט'});
  assert.deepEqual(result.segments, []);
  assert.deepEqual(result.drafts.map(d=>[d.type,d.amountText,d.counterparty,d.payment]), [
    ['income','500','יוסי','transfer'], ['income','700','דני','cash'], ['expense','1250.5','רמי לוי','direct'],
  ]);
});

test('recognizes straightforward English transactions without a provider, preserving names and currency', () => {
  const text = 'I received 500 from Alex by transfer and received 700 from Sam in cash\nI paid $250 to Market by debit card';
  const result = prepareActionInput({...input,text});
  assert.deepEqual(result.segments, []);
  assert.deepEqual(result.drafts.map(d=>[d.type,d.amountText,d.currency,d.counterparty,d.payment]), [
    ['income','500','ILS','Alex','transfer'], ['income','700','ILS','Sam','cash'], ['expense','250','USD','Market','direct'],
  ]);
  assert.equal(prepareActionInput({...input,text:'I paid 20 to Market yesterday'}).segments.length,1);
  assert.equal(prepareActionInput({...input,text:'I received 500 from Alex and another 700 from Sam'}).segments.length,1);
});

test('never guesses a malformed amount, an unclear date, or category or payment', () => {
  const result=prepareActionInput({...input,text:'קיבלתי 1,500 מאת יוסי\nקיבלתי 1.500 מדני\nשילמתי 40 לרמי לוי אתמול'});
  assert.equal(result.drafts[0].amountText,'1500');
  assert.equal(result.drafts[0].payment,'');
  assert.equal(result.drafts[0].categoryId,'');
  assert.equal(result.segments.length,2);
  assert.equal(validDate('2026-02-29'),'');
  assert.equal(validDate('2028-02-29'),'2028-02-29');
  assert.equal(prepareActionInput({...input,text:Array(21).fill('קיבלתי 500').join('\n')}).overLimit,true);
});

test('validates provider evidence, preserves usable rows, and clears an unsupported numeric amount', () => {
  const segments=[{id:1,text:'קיבלתי 500 מיוסי ועוד 700 מדני'},{id:2,text:'משימה לדבר עם יוסי'}];
  const make=(evidence,amount)=>({ sourceId:1,evidence,kind:'transaction',type:'income',amount,date:'2026-12-03',categoryId:'c0',payment:'transfer',currency:'ILS'});
  const rows=decodeDrafts(JSON.stringify({drafts:[
    make('קיבלתי 500 מיוסי','500'),
    make('קיבלתי 500 מיוסי','500'),
    make('700 מדני','70'),
    make('999 מאלי','999'),
    make('מיוסי','99'),
    {sourceId:2,evidence:'משימה לדבר עם יוסי',kind:'delete',title:'bad'},
  ]}),[{...input.categories[0],alias:'c0'}],input.payments,segments);
  assert.equal(rows.length,3);
  assert.deepEqual(rows.map(r=>[r.amountText,r.categoryId,r.sourceId]),[['500','income-work',1],['','income-work',1],['','income-work',1]]);
});

test('requests strict Groq schema and flags an omitted coordinated income on the same line', async t => {
  const mock = t.mock.method(globalThis,'fetch',async (_url,options) => {
    const req=JSON.parse(options.body);
    assert.equal(req.stream,false);
    assert.equal(req.response_format.json_schema.strict,true);
    assert.equal(req.response_format.json_schema.schema.properties.drafts.items.additionalProperties,false);
    const body = JSON.parse(req.messages[1].content);
    assert.deepEqual(body.categories[0],['c0','income','עבודה']);
    return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({ drafts:[
      {sourceId:1,evidence:'קיבלתי 500 מיוסי',kind:'transaction',type:'income',amount:'500',categoryId:'c0'},
    ],unresolved:[] })}}]}));
  });
  const result=await requestDrafts({provider:'groq',apiKey:'test-key',model:'openai/gpt-oss-120b'},
    {...input,segments:[{id:1,text:'קיבלתי 500 מיוסי ועוד 700 מדני'}]},undefined);
  assert.equal(mock.mock.callCount(),1);
  assert.equal(result.drafts[0].categoryId,'income-work');
  assert.equal(result.unresolved.length,1);
});

test('uses a Gemini JSON schema and reports malformed output without losing usage metrics', async t => {
  t.mock.method(globalThis,'fetch',async (url,options) => {
    assert.match(url,/:generateContent$/);
    const req=JSON.parse(options.body);
    assert.equal(req.generationConfig.responseMimeType,'application/json');
    assert.deepEqual(req.generationConfig.responseJsonSchema.required,['drafts','unresolved']);
    return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'invalid JSON'}]}}],usageMetadata:{totalTokenCount:12}}));
  });
  const result=await requestDrafts({provider:'google',apiKey:'test-key',model:'gemini-2.5-flash'},{...input,text:'הכנסה'},undefined);
  assert.deepEqual(result,{status:422,usage:{totalTokenCount:12}});
});

test('recognizes a commonly spoken Hebrew amount and preserves the original wording', () => {
  const text = 'קיבלתי אלף מאתיים וחמישים מיוסי בהעברה';
  const {drafts,segments} = prepareActionInput({...input,text});
  assert.deepEqual(segments,[]);
  assert.equal(drafts[0].amountText,'1250');
  assert.equal(drafts[0].evidence,text);
});

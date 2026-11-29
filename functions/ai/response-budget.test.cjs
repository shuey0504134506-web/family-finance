const {test}=require('node:test');
const assert=require('node:assert/strict');
const {responseBudget,attemptBudget}=require('./response-budget');
test('normal questions have a short first-answer budget and bounded sequential attempts',()=>{
  assert.deepEqual(responseBudget(false,1000),{deadline:26000,firstAnswerMs:10000,maxAttempts:5});
  assert.ok(responseBudget(true,1000).firstAnswerMs>10000);
});
test('a stalled first provider yields to a responsive backup without racing or extending the total budget',async()=>{
  const budget={deadline:Date.now()+200,firstAnswerMs:10};
  const calls=[];
  for(const name of ['primary','backup']) {
    const attempt=attemptBudget(budget); calls.push(name);
    if(name==='primary') { await new Promise(resolve=>attempt.signal.addEventListener('abort',resolve,{once:true})); attempt.close(); continue; }
    assert.equal(attempt.signal.aborted,false); attempt.answered(); attempt.close(); break;
  }
  assert.deepEqual(calls,['primary','backup']);
});
test('silent stream is aborted; a visible answer clears only the first-answer timer',async()=>{
  const silent=attemptBudget({deadline:Date.now()+1000,firstAnswerMs:5});
  await new Promise(resolve=>silent.signal.addEventListener('abort',resolve,{once:true}));
  silent.close();
  const active=attemptBudget({deadline:Date.now()+1000,firstAnswerMs:5});
  active.answered();
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(active.signal.aborted,false); active.close();
});

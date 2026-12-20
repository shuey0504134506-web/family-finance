const test = require('node:test');
const assert = require('node:assert/strict');
const {vote} = require('./notice-polls');
const id = '12345678901234567890';

function fixture(status = 'approved', delivered = true) {
  const account = {status, noticeHistory: delivered ? [{id,content:{poll:{}}}] : []};
  const survey = {counts:[0,0]};
  const db = {
    collection: name => ({doc: key => name+'/'+key}),
    runTransaction: fn => fn({
      getAll: async (ref, poll) => {
        assert.equal(ref, 'approvals/test');
        assert.equal(poll, 'noticePolls/'+id);
        return [{ref,data:()=>account},{data:()=>structuredClone(survey)}];
      },
      set: (_,data) => Object.assign(account,data),
      update: (_,data) => Object.assign(survey,data)
    })
  };
  return {db,survey};
}
test('one response per recipient, retries return original choice',async ()=>{
  const {db,survey} = fixture();
  assert.deepEqual(await vote(db,'test',id,0),{choice:0});
  assert.deepEqual(await vote(db,'test',id,1),{choice:0});
  assert.deepEqual(survey.counts,[1,0]);
});
test('reject missing auth, blocked accounts, non-recipients and invalid options',async ()=>{
  await assert.rejects(vote(fixture().db,null,id,1),{code:'unauthenticated'});
  for(const {db} of [fixture('blocked'),fixture('approved',false)])
    await assert.rejects(vote(db,'test',id,1),{code:'permission-denied'});
  for(const value of [-1,2,'1',0.5])
    await assert.rejects(vote(fixture().db,'test',id,value),{code:'invalid-argument'});
});

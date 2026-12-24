const test = require('node:test');
const assert = require('node:assert/strict');
const {verifySession} = require('./current-session');

test('denies missing headers, changed identity and inactive sessions before approval checks', async () => {
  const request = {auth:{uid:'u'}, rawRequest:{get:()=> 'Bearer test'}};
  await assert.rejects(verifySession({auth:request.auth}, () => ({})), {code:'unauthenticated'});
  for (const code of ['auth/user-disabled', 'auth/id-token-revoked', 'auth/user-not-found', 'other']) {
    await assert.rejects(verifySession(request, () => ({verifyIdToken: async (token, revoked) => {
      assert.equal(token,'test');
      assert.equal(revoked,true);
      throw Object.assign(Error(),{code});
    }})), {code:code === 'other' ? 'unavailable' : 'unauthenticated'});
  }
  await assert.rejects(verifySession(request, () => ({verifyIdToken:async()=>({uid:'other'})})), {code:'unauthenticated'});
});

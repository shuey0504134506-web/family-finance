const test = require('node:test');
const assert = require('node:assert/strict');
const { noticeVoteHandler } = require('./notice-polls');

const id = '0123456789abcdefghij';
const priorId = 'abcdefghij0123456789';
const uid = 'fixture-recipient';

function fixture({ status = 'approved', delivered = true, authError, verifiedUid = uid } = {}) {
  const account = {
    status,
    noticeHistory: delivered ? [{ id, content: { poll: { question: 'Fixture question', options: ['A', 'B'] } } }] : [],
    noticeVotes: { [priorId]: 1 },
  };
  const survey = { counts: [0, 0] };
  const sessionChecks = [];
  let writes = 0;
  let transactions = 0;
  const vote = noticeVoteHandler({
    getAuth: () => ({
      verifyIdToken: async (token, checkRevoked) => {
        sessionChecks.push([token, checkRevoked]);
        if (authError) throw Object.assign(new Error('Fixture Auth response'), { code: authError });
        return { uid: verifiedUid };
      },
    }),
    getFirestore: () => ({
      collection: name => ({ doc: key => name + '/' + key }),
      runTransaction: async action => {
        transactions++;
        const pending = [];
        const result = await action({
          getAll: async (recipient, poll) => {
            assert.equal(recipient, 'approvals/' + uid);
            assert.equal(poll, 'noticePolls/' + id);
            return [{ data: () => structuredClone(account) }, { data: () => structuredClone(survey) }];
          },
          set: (ref, data, options) => {
            assert.equal(ref, 'approvals/' + uid);
            assert.deepEqual(options, { merge: true });
            pending.push(() => Object.assign(account.noticeVotes, data.noticeVotes));
          },
          update: (ref, data) => {
            assert.equal(ref, 'noticePolls/' + id);
            pending.push(() => Object.assign(survey, data));
          },
        });
        for (const apply of pending) { apply(); writes++; }
        return result;
      },
    }),
  });
  const request = {
    data: { id, choice: 0 },
    auth: { uid },
    rawRequest: { get: field => field === 'Authorization' ? 'Bearer fixture-session' : undefined },
  };
  return { account, survey, vote, request, sessionChecks, writes: () => writes, transactions: () => transactions };
}

test('active recipient votes once; retry returns stored choice without changing another poll', async () => {
  const f = fixture();
  assert.deepEqual(await f.vote(f.request), { choice: 0 });
  assert.deepEqual(await f.vote({ ...f.request, data: { id, choice: 1 } }), { choice: 0 });
  assert.deepEqual(f.sessionChecks, [['fixture-session', true], ['fixture-session', true]]);
  assert.deepEqual(f.survey.counts, [1, 0]);
  assert.deepEqual(f.account.noticeVotes, { [priorId]: 1, [id]: 0 });
  assert.equal(f.writes(), 2);
});

test('requires a current signed-in account before accessing poll storage', async () => {
  for (const authError of ['auth/id-token-revoked', 'auth/user-disabled', 'auth/user-not-found']) {
    const f = fixture({ authError });
    await assert.rejects(f.vote(f.request), { code: 'unauthenticated' });
    assert.equal(f.transactions(), 0);
  }
  const f = fixture();
  await assert.rejects(f.vote({ ...f.request, auth: undefined }), { code: 'unauthenticated' });
  await assert.rejects(f.vote({ ...f.request, rawRequest: undefined }), { code: 'unauthenticated' });
  assert.equal(f.transactions(), 0);
});

test('denies a changed account and handles an Auth outage without writing', async () => {
  const changed = fixture({ verifiedUid: 'another-fixture-account' });
  await assert.rejects(changed.vote(changed.request), { code: 'unauthenticated' });
  assert.equal(changed.transactions(), 0);
  const f = fixture({ authError: 'app/network-error' });
  await assert.rejects(f.vote(f.request), { code: 'unavailable' });
  assert.equal(f.transactions(), 0);
});

test('requires delivery to a currently approved recipient', async () => {
  for (const data of [{ delivered: false }, { status: 'pending' }, { status: 'blocked' }]) {
    const f = fixture(data);
    await assert.rejects(f.vote(f.request), { code: 'permission-denied' });
    assert.equal(f.writes(), 0);
  }
});

test('rejects invalid options and leaves malformed stored results unchanged', async () => {
  const f = fixture();
  for (const choice of [2, -1, 7, 1.3, '0']) {
    await assert.rejects(f.vote({ ...f.request, data: { id, choice } }), { code: 'invalid-argument' });
  }
  f.survey.counts = [Number.MAX_SAFE_INTEGER, 0];
  await assert.rejects(f.vote(f.request), { code: 'failed-precondition' });
  assert.equal(f.writes(), 0);
});

test('an account switch does not vote for the newly signed-in recipient', async () => {
  const f = fixture();
  await assert.rejects(f.vote({ ...f.request, data: { id, choice: 0, recipientUid: 'previous-demo' } }),
    { code: 'permission-denied' });
  assert.equal(f.transactions(), 0);
  assert.deepEqual(await f.vote({ ...f.request, data: { id, choice: 0, recipientUid: uid } }), { choice: 0 });
});

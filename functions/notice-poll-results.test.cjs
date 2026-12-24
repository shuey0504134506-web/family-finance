const test = require('node:test');
const assert = require('node:assert/strict');
const { HttpsError } = require('firebase-functions/v2/https');
const { noticePollResultsHandler } = require('./notice-poll-results');
const request = { auth: { uid: 'fixture-admin' }, data: { adminUid: 'fixture-admin' } };
const id = '0123456789abcdefghij';
const row = { id: 'field-not-doc-id', title: 'Title', question: 'Question', options: ['A', 'B'],
  counts: [0, 2], createdAt: 1700000000000, contacts: ['fixture-only'], noticeVotes: { example: 0 } };

function fixture({ docs = [row], requireAdmin } = {}) {
  const trace = [];
  const handler = noticePollResultsHandler({
    requireAdmin: async value => {
      trace.push('authorize');
      assert.equal(value, request);
      await requireAdmin?.();
    },
    getFirestore: () => ({ collection: name => {
      trace.push(name);
      return {
        orderBy: (...args) => {
          trace.push(args);
          return { limit: cap => {
            trace.push(cap);
            return { select: (...fields) => {
              trace.push(fields);
              return { get: async () => ({ docs: docs.map(item => ({ id, data: () => item })) }) };
            } };
          } };
        },
      };
    } }),
  });
  return { handler, trace };
}

test('waits for verified admin authorization, reads only aggregate fields and excludes recipient information', async () => {
  let authorize;
  const permission = new Promise(resolve => { authorize = resolve; });
  const f = fixture({ requireAdmin: () => permission });
  const read = f.handler(request);
  assert.deepEqual(f.trace, ['authorize']);
  authorize();

  assert.deepEqual(await read, [{ id, title: 'Title', question: 'Question', options: ['A', 'B'],
    counts: [0, 2], createdAt: 1700000000000 }]);
  assert.deepEqual(f.trace, ['authorize', 'noticePolls', ['createdAt', 'desc'], 50,
    ['title', 'question', 'options', 'counts', 'createdAt']]);
});

test('touches no poll storage if fresh admin verification fails', async () => {
  for (const code of ['permission-denied', 'unavailable']) {
    const f = fixture({ requireAdmin: async () => { throw new HttpsError(code, 'Fixture denial'); } });
    await assert.rejects(f.handler(request), { code });
    assert.deepEqual(f.trace, ['authorize']);
  }
});

test('distinguishes a zero-response poll from malformed aggregate documents', async () => {
  const f = fixture({ docs: [{ ...row, counts: [0, 0], title: '' },
    { ...row, counts: [1] }, { ...row, counts: [-1, 0] }, { ...row, createdAt: Number.MAX_SAFE_INTEGER },
    { ...row, question: '' }] });
  assert.deepEqual(await f.handler(request), [{ id, title: '', question: 'Question',
    options: ['A', 'B'], counts: [0, 0], createdAt: 1700000000000 }]);
});

test('the administrator account shown must still match the authenticated account', async () => {
  const handler = noticePollResultsHandler({
    requireAdmin: async () => {},
    getFirestore: () => assert.fail('must not access poll storage after account change'),
  });
  await assert.rejects(handler({ auth: { uid: 'another-admin' }, data: { adminUid: 'previous-admin' } }),
    { code: 'permission-denied' });
});

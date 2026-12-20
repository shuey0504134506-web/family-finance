'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { structuredNoticeDelivery } = require('./structured-notice-delivery');

const id = 'A'.repeat(20);
const dst = 'approvals/test-recipient';
const receipt = `noticeDeliveries/${id}`;
const poll = `noticePolls/${id}`;
const file = `noticeFiles/${id}`;
const attachment = { name: 'help guide.pdf', mime: 'application/pdf',
  data: Buffer.from('%PDF-1.7\n%%EOF').toString('base64') };

function request(overrides = {}) {
  return { auth: { uid: 'test-admin' }, data: {
    adminUid: 'test-admin', uid: 'test-recipient', operationId: id, title: ' Notice ', text: ' Please choose ',
    content: { buttons: [{ label: ' Help ', target: '/help' }], poll: { question: 'Continue?', options: ['Yes', 'No'] } },
    ...overrides,
  } };
}

function fixture({ rejectCommit = false, authCode } = {}) {
  const docs = new Map([[dst, { status: 'approved', notice: { id: 'old', oldField: true }, noticeHistory: [{ id: 'old' }] }]]);
  const calls = [];
  const db = {
    collection: name => ({ doc: key => `${name}/${key}` }),
    runTransaction: async callback => {
      calls.push('transaction');
      const writes = [];
      const result = await callback({
        get: async key => ({ data: () => docs.get(key) }),
        set: (key, data, opts) => {
          assert.deepEqual(opts.mergeFields, ['notice', 'noticeHistory']);
          writes.push(() => {
            const previous = docs.get(key) ?? {};
            docs.set(key, { ...previous, ...data,
              noticeHistory: [...(previous.noticeHistory ?? []), data.noticeHistory.add] });
          });
        },
        create: (key, data) => {
          assert.equal(docs.has(key), false);
          writes.push(() => docs.set(key, data));
        },
      });
      if (rejectCommit) throw Error('synthetic interrupted commit');
      writes.forEach(write => write());
      return result;
    },
  };
  const deliver = structuredNoticeDelivery({
    getAuth: () => ({ getUser: async uid => {
      calls.push(`auth:${uid}`);
      if (authCode) throw Object.assign(Error('synthetic account lookup'), { code: authCode });
      return { email: 'synthetic@example.test' };
    } }),
    getFirestore: () => db,
    FieldValue: { arrayUnion: add => ({ add }) },
    logAction: async (...args) => { calls.push(args); },
  });
  return { docs, calls, deliver };
}

test('publishes normalized recipient notice, attachment and zero poll totals in one commit', async () => {
  const { docs, calls, deliver } = fixture();
  assert.deepEqual(await deliver(request({ file: attachment })), { sent: 1 });
  const { status, notice, noticeHistory } = docs.get(dst);
  assert.equal(status, 'approved');
  assert.equal(notice.text, 'Please choose');
  assert.equal(notice.title, 'Notice');
  assert.deepEqual(notice.content.buttons, [{ label: 'Help', target: '/help' }]);
  assert.equal(notice.oldField, undefined);
  assert.deepEqual(noticeHistory, [{ id: 'old' }, notice]);
  assert.deepEqual(notice.file, { id, name: 'help-guide.pdf' });
  assert.deepEqual(docs.get(file), { ...attachment, name: 'help-guide.pdf', createdAt: notice.createdAt });
  assert.deepEqual(docs.get(poll), { ...notice.content.poll, title: 'Notice', counts: [0, 0], createdAt: notice.createdAt });
  assert.deepEqual(docs.get(receipt), { adminUid: 'test-admin', recipientUid: 'test-recipient', createdAt: notice.createdAt });
  assert.deepEqual(calls, ['auth:test-recipient', 'transaction', ['notice:one', 'test-recipient', 'synthetic@example.test', '']]);
});

test('interrupted commit publishes nothing and logs no completed delivery', async () => {
  const { docs, calls, deliver } = fixture({ rejectCommit: true });
  await assert.rejects(deliver(request({ file: attachment })), /interrupted commit/);
  assert.deepEqual([...docs.keys()], [dst]);
  assert.equal(docs.get(dst).notice.id, 'old');
  assert.deepEqual(calls, ['auth:test-recipient', 'transaction']);
});

test('retry acknowledges original delivery without resetting votes or replacing newer notices', async () => {
  const { docs, calls, deliver } = fixture();
  await deliver(request());
  const newer = { id: 'newer' };
  docs.get(dst).notice = newer;
  docs.get(poll).counts[1] = 3;
  assert.deepEqual(await deliver(request()), { sent: 1 });
  assert.deepEqual(docs.get(dst).notice, newer);
  assert.equal(docs.get(dst).noticeHistory.length, 2);
  assert.deepEqual(docs.get(poll).counts, [0, 3]);
  assert.equal(calls.filter(Array.isArray).length, 1);
  await assert.rejects(deliver(request({ uid: 'another-recipient' })), { code: 'already-exists' });
  assert.equal(docs.has('approvals/another-recipient'), false);
});

test('button-only delivery creates no file or poll', async () => {
  const { docs, deliver } = fixture();
  await deliver(request({ content: { buttons: [{ label: 'Help', target: '/help' }] } }));
  assert.deepEqual([...docs.keys()], [dst, receipt]);
  assert.equal(docs.get(dst).notice.file, null);
  assert.equal(docs.get(dst).notice.content.poll, undefined);
});

test('rejects incomplete, malformed and group requests before lookup or storage', async () => {
  const { docs, calls, deliver } = fixture();
  for (const overrides of [{ uid: 'all' }, { uids: ['test-recipient'] }, { text: ' ' }, { operationId: 'short' },
    { content: { poll: { question: 'Ready?', options: ['Yes', ' Yes '] } } }, { file: {} }]) {
    await assert.rejects(deliver(request(overrides)), { code: 'invalid-argument' });
  }
  await assert.rejects(deliver(request({ adminUid: 'prior-admin' })), { code: 'permission-denied' });
  assert.deepEqual(calls, []);
  assert.deepEqual([...docs.keys()], [dst]);
});

test('distinguishes nonexistent recipient from account directory unavailable and writes neither', async () => {
  for (const [authCode, expected] of [['auth/user-not-found', 'not-found'], ['auth/internal-error', 'unavailable']]) {
    const { docs, calls, deliver } = fixture({ authCode });
    await assert.rejects(deliver(request()), { code: expected });
    assert.deepEqual(calls, ['auth:test-recipient']);
    assert.deepEqual([...docs.keys()], [dst]);
  }
});

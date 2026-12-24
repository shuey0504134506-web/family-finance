'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { structuredNoticeDelivery, broadcastScope } = require('./structured-notice-delivery');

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

function fixture({ rejectCommit = false, authCode, groupUsers = new Map(), failLookup = false,
  approvals = {}, beforeTransaction } = {}) {
  const docs = new Map([[dst, { status: 'approved', notice: { id: 'old', oldField: true }, noticeHistory: [{ id: 'old' }] }]]);
  for (const [uid, status] of Object.entries(approvals)) docs.set(`approvals/${uid}`, { status });
  const calls = [];
  const state = { staleGroupReceipt: false };
  const db = {
    collection: name => ({
      where: (...predicate) => {
        assert.equal(name, 'approvals');
        assert.deepEqual(predicate, ['status', '==', 'approved']);
        return { select: (...projection) => {
          assert.deepEqual(projection, []);
          return { limit: max => ({
            get: async () => {
              calls.push(['read-approved', max]);
              return { docs: [...docs].filter(([path, data]) => path.startsWith('approvals/') && data.status === 'approved')
                .slice(0, max).map(([path]) => ({ id: path.substring('approvals/'.length) })) };
            },
          }) };
        } };
      },
      doc: key => {
        const path = `${name}/${key}`;
        return { path, get: async () => ({
          data: () => state.staleGroupReceipt && path === receipt ? undefined : docs.get(path),
        }) };
      },
    }),
    runTransaction: async callback => {
      calls.push('transaction');
      beforeTransaction?.(docs);
      const writes = [];
      const result = await callback({
        get: async ({ path: key }) => ({ data: () => docs.get(key) }),
        getAll: async (...args) => {
          assert.deepEqual(args.pop(), { fieldMask: ['status', 'deletionPending'] });
          calls.push(['recheck-approved', args.map(({ path }) => path)]);
          return args.map(({ path }) => ({
            id: path.substring('approvals/'.length), data: () => docs.has(path) ? { status: docs.get(path).status, deletionPending: docs.get(path).deletionPending } : undefined,
          }));
        },
        set: ({ path: key }, data, opts) => {
          assert.deepEqual(opts.mergeFields, ['notice', 'noticeHistory']);
          writes.push(() => {
            const previous = docs.get(key) ?? {};
            docs.set(key, { ...previous, ...data,
              noticeHistory: [...(previous.noticeHistory ?? []), data.noticeHistory.add] });
          });
        },
        create: ({ path: key }, data) => {
          assert.equal(docs.has(key), false);
          writes.push(() => docs.set(key, data));
        },
      });
      if (rejectCommit) throw Error('synthetic interrupted commit');
      writes.forEach(write => write());
      return result;
    },
  };
  const dependencies = {
    getAuth: () => ({ getUser: async uid => {
      calls.push(`auth:${uid}`);
      if (authCode) throw Object.assign(Error('synthetic account lookup'), { code: authCode });
      return { email: 'synthetic@example.test' };
    }, getUsers: async identifiers => {
      const ids = identifiers.map(({ uid }) => uid);
      calls.push(['lookup-group', ids]);
      if (failLookup) throw Error('synthetic lookup unavailable');
      return { users: ids.flatMap(uid => groupUsers.has(uid) ? [groupUsers.get(uid)] : []),
        notFound: identifiers.filter(({ uid }) => !groupUsers.has(uid)) };
    } }),
    getFirestore: () => db,
    adminEmails: ['other-admin@example.test'],
    FieldValue: { arrayUnion: add => ({ add }) },
    logAction: async (...args) => { calls.push(args); },
  };
  const scope = broadcastScope(dependencies);
  const deliver = structuredNoticeDelivery({ ...dependencies, broadcastScope: scope });
  return { docs, calls, deliver, state, prepare: scope.prepare };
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

test('rejects incomplete, malformed and ambiguous requests before lookup or storage', async () => {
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

function groupRequest(uids, more = {}) {
  return request({ uid: undefined, uids, ...more });
}

const selectable = (uid, more = {}) => ({ uid, disabled: false, ...more });

test('deduplicates group audience, skips unavailable and administrator accounts, and commits one poll and attachment', async () => {
  const { docs, calls, deliver } = fixture({ groupUsers: new Map([
    ['one', selectable('one')], ['two', selectable('two')],
    ['disabled', selectable('disabled', { disabled: true })],
    ['other-admin', selectable('other-admin', { email: 'Other-Admin@example.test' })],
    ['out-of-scope', selectable('outside')],
  ]) });
  const selected = ['one', 'test-admin', 'two', 'one', 'disabled', 'missing', 'other-admin', 'out-of-scope'];
  assert.deepEqual(await deliver(groupRequest(selected, { file: attachment })), { requested: 7, sent: 2, skipped: 5 });
  assert.deepEqual(calls, [['lookup-group', ['disabled', 'missing', 'one', 'other-admin', 'out-of-scope', 'two']],
    'transaction', ['recheck-approved', ['approvals/one','approvals/two']], ['notice:group', '', '', '2 חשבונות']]);
  assert.equal(docs.get('approvals/one').noticeHistory.length, 1);
  assert.deepEqual(docs.get('approvals/one').notice, docs.get('approvals/two').notice);
  for (const uid of ['test-admin', 'disabled', 'missing', 'other-admin', 'out-of-scope', 'outside']) {
    assert.equal(docs.has(`approvals/${uid}`), false);
  }
  assert.equal(docs.get('approvals/one').notice.file.id, id);
  assert.deepEqual(docs.get(poll).counts, [0, 0]);
  assert.equal(docs.get(file).name, 'help-guide.pdf');
  const stored = docs.get(receipt);
  assert.deepEqual(Object.keys(stored).sort(), ['adminUid', 'audienceKey', 'createdAt', 'kind', 'sent']);
  assert.equal(stored.sent, 2);
});

test('group retry reports the committed outcome without rechecking or widening the group', async () => {
  const groupUsers = new Map([['one', selectable('one')]]);
  const { docs, calls, deliver } = fixture({ groupUsers });
  assert.deepEqual(await deliver(groupRequest(['one', 'two'])), { requested: 2, sent: 1, skipped: 1 });
  docs.get(poll).counts[0] = 9;
  docs.get('approvals/one').notice = { id: 'later' };
  groupUsers.set('two', selectable('two'));
  groupUsers.delete('one');
  assert.deepEqual(await deliver(groupRequest(['two', 'one', 'one'])), { requested: 2, sent: 1, skipped: 1 });
  assert.equal(docs.has('approvals/two'), false);
  assert.deepEqual(docs.get('approvals/one').notice, { id: 'later' });
  assert.deepEqual(docs.get(poll).counts, [9, 0]);
  assert.equal(calls.filter(call => Array.isArray(call) && call[0] === 'lookup-group').length, 1);
  await assert.rejects(deliver(groupRequest(['one', 'three'])), { code: 'already-exists' });
  await assert.rejects(deliver(request({ uid: 'one' })), { code: 'already-exists' });
});

test('empty, failed and interrupted group delivery do not leave a poll, file, receipt or audit', async () => {
  for (const [opts, code] of [
    [{}, { code: 'failed-precondition', details: { reason: 'no-eligible-recipients' } }],
    [{ failLookup: true }, { code: 'unavailable' }],
    [{ rejectCommit: true, groupUsers: new Map([['one', selectable('one')]]) }, /interrupted commit/],
  ]) {
    const { docs, calls, deliver } = fixture(opts);
    await assert.rejects(deliver(groupRequest(['one'], { file: attachment })), code);
    assert.deepEqual([...docs.keys()], [dst]);
    assert.equal(calls.some(call => Array.isArray(call) && call[0] === 'notice:group'), false);
  }
});

test('uses supported bounded directory batches and refuses oversize or ambiguous audiences before lookup', async () => {
  const audience = Array.from({ length: 500 }, (_, i) => `test-${String(i).padStart(3, '0')}`);
  const groupUsers = new Map(audience.map(uid => [uid, selectable(uid)]));
  const { docs, calls, deliver } = fixture({ groupUsers });
  for (const payload of [groupRequest([]), groupRequest(['one', 'all']), groupRequest(['one', 'slash/value']),
    groupRequest([...audience, 'too-many']), groupRequest(Array(501).fill('one')),
    request({ uids: ['one'] })]) {
    await assert.rejects(deliver(payload), { code: 'invalid-argument' });
  }
  assert.deepEqual(calls, []);
  assert.deepEqual(await deliver(groupRequest(audience)), { requested: 500, sent: 500, skipped: 0 });
  assert.deepEqual(calls.filter(call => Array.isArray(call) && call[0] === 'lookup-group').map(call => call[1].length),
    [100, 100, 100, 100, 100]);
  assert.equal([...docs.keys()].filter(key => key.startsWith('approvals/')).length, 501);
});

test('rechecks the receipt inside the transaction if a competing request committed first', async () => {
  const groupUsers = new Map([['one', selectable('one')]]);
  const { docs, calls, state, deliver } = fixture({ groupUsers });
  const audience = groupRequest(['one', 'two']);
  assert.deepEqual(await deliver(audience), { requested: 2, sent: 1, skipped: 1 });
  state.staleGroupReceipt = true;
  groupUsers.set('two', selectable('two'));
  assert.deepEqual(await deliver(audience), { requested: 2, sent: 1, skipped: 1 });
  assert.equal(docs.has('approvals/two'), false);
  assert.equal(docs.get('approvals/one').noticeHistory.length, 1);
  assert.equal(calls.filter(call => Array.isArray(call) && call[0] === 'notice:group').length, 1);
});

function broadcastRequest(more = {}) {
  return request({ uid: undefined, broadcast: true, ...more });
}

test('broadcast scope is explicit, exclusive, and cannot be inferred from the legacy all alias', async () => {
  const { docs, calls, deliver } = fixture();
  for (const payload of [request({ uid: 'all' }), broadcastRequest({ uid: 'all' }),
    broadcastRequest({ uids: ['one'] }), broadcastRequest({ broadcast: false }),
    broadcastRequest({ broadcast: 'true' }), broadcastRequest(), request({ audienceKey: 'a'.repeat(64) }),
    broadcastRequest({ content: undefined, audienceKey: 'a'.repeat(64) })]) {
    await assert.rejects(deliver(payload), { code: 'invalid-argument' });
  }
  assert.deepEqual(calls, []);
  assert.deepEqual([...docs.keys()], [dst]);
});

test('broadcast uses the bounded approved directory, rechecks approval and excludes unavailable accounts', async () => {
  const { docs, calls, deliver, prepare } = fixture({
    approvals: { good: 'approved', pending: 'pending', blocked: 'blocked', disabled: 'approved',
      administrator: 'approved', changed: 'approved', 'test-admin': 'approved' },
    groupUsers: new Map([
      ['test-recipient', selectable('test-recipient')],
      ['good', selectable('good')], ['pending', selectable('pending')], ['blocked', selectable('blocked')],
      ['disabled', selectable('disabled', { disabled: true })], ['changed', selectable('changed')],
      ['administrator', selectable('administrator', { email: 'OTHER-ADMIN@example.test' })],
    ]),
    beforeTransaction(docs) {
      docs.set('approvals/changed', { status: 'blocked' });
      docs.set('approvals/pending', { status: 'approved' });
    },
  });
  const plan = await prepare(broadcastRequest());
  assert.deepEqual(Object.keys(plan).sort(), ['audienceKey', 'eligible', 'requested']);
  assert.equal(plan.requested, 6);
  assert.equal(plan.eligible, 3);
  assert.match(plan.audienceKey, /^[0-9a-f]{64}$/);
  assert.equal(docs.has(receipt) || docs.has(poll) || docs.has(file), false);
  assert.equal(calls.includes('transaction'), false);
  calls.length = 0;
  assert.deepEqual(await deliver(broadcastRequest({ file: attachment, audienceKey: plan.audienceKey })),
    { requested: 6, sent: 2, skipped: 4 });
  assert.deepEqual(calls, [['read-approved', 501],
    ['lookup-group', ['administrator', 'changed', 'disabled', 'good', 'test-recipient']],
    'transaction', ['recheck-approved', ['approvals/changed', 'approvals/good', 'approvals/test-recipient']],
    ['notice:all', '', '', '2 חשבונות']]);
  assert.equal(docs.get('approvals/good').notice.id, id);
  assert.equal(docs.get(dst).notice.id, id);
  for (const other of ['pending', 'blocked', 'changed', 'disabled', 'administrator', 'test-admin']) {
    assert.equal(docs.get(`approvals/${other}`).notice, undefined);
  }
  assert.equal(docs.get(file).name, 'help-guide.pdf');
  assert.deepEqual(docs.get(poll).counts, [0, 0]);
  const stored = docs.get(receipt);
  assert.deepEqual(Object.keys(stored).sort(), ['adminUid', 'audienceKey', 'createdAt', 'kind', 'requested', 'sent']);
  assert.equal(stored.requested, 6);
});

test('broadcast retry returns original counts without another approval query or re-creating delivery', async () => {
  const groupUsers = new Map([['test-recipient', selectable('test-recipient')]]);
  const { docs, calls, deliver, prepare } = fixture({ groupUsers });
  const { audienceKey } = await prepare(broadcastRequest());
  const original = { requested: 1, sent: 1, skipped: 0 };
  assert.deepEqual(await deliver(broadcastRequest({ audienceKey })), original);
  docs.set('approvals/another', { status: 'approved' });
  groupUsers.set('another', selectable('another'));
  docs.get(poll).counts[0] = 2;
  assert.deepEqual(await deliver(broadcastRequest({ audienceKey })), original);
  assert.equal(calls.filter(call => Array.isArray(call) && call[0] === 'read-approved').length, 2);
  await assert.rejects(deliver(broadcastRequest({ audienceKey: 'a'.repeat(64) })), { code: 'already-exists' });
  assert.equal(docs.get('approvals/another').notice, undefined);
  assert.deepEqual(docs.get(poll).counts, [2, 0]);
  await assert.rejects(deliver(groupRequest(['test-recipient'])), { code: 'already-exists' });
  await assert.rejects(deliver(request()), { code: 'already-exists' });
});

test('broadcast above capacity or empty after eligibility writes no delivery artifacts', async () => {
  const approvals = Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`test-${i}`, 'approved']));
  const oversized = fixture({ approvals });
  await assert.rejects(oversized.prepare(broadcastRequest()), {
    code: 'resource-exhausted', details: { reason: 'broadcast-capacity', max: 500 },
  });
  assert.deepEqual(oversized.calls, [['read-approved', 501]]);
  const unavailable = fixture();
  await assert.rejects(unavailable.prepare(broadcastRequest()), {
    code: 'failed-precondition', details: { reason: 'no-eligible-recipients' },
  });
  for (const { docs } of [oversized, unavailable]) {
    assert.equal(docs.has(poll) || docs.has(receipt) || docs.has(file), false);
    assert.equal(docs.get(dst).notice.id, 'old');
  }
});

test('interrupted broadcast leaves the previous notices and no new resources or audit', async () => {
  const { docs, calls, deliver, prepare } = fixture({ rejectCommit: true, groupUsers: new Map([
    ['test-recipient', selectable('test-recipient')],
  ]) });
  const { audienceKey } = await prepare(broadcastRequest());
  await assert.rejects(deliver(broadcastRequest({ audienceKey, file: attachment })), /interrupted commit/);
  assert.deepEqual([...docs.keys()], [dst]);
  assert.equal(docs.get(dst).notice.id, 'old');
  assert.equal(calls.some(call => Array.isArray(call) && call[0] === 'notice:all'), false);
});

test('prepare binds the snapshot to the displayed administrator and operation without writes', async () => {
  const { docs, calls, prepare, deliver } = fixture({ groupUsers: new Map([
    ['test-recipient', selectable('test-recipient')],
  ]) });
  await assert.rejects(prepare(broadcastRequest({ adminUid: 'prior-account' })), { code: 'permission-denied' });
  await assert.rejects(prepare(broadcastRequest({ operationId: 'short' })), { code: 'invalid-argument' });
  assert.deepEqual(calls, []);
  const original = await prepare(broadcastRequest());
  const repeated = await prepare(broadcastRequest());
  assert.deepEqual(repeated, original);
  const another = 'B'.repeat(20);
  const changed = await prepare(broadcastRequest({ operationId: another }));
  assert.notEqual(changed.audienceKey, original.audienceKey);
  await assert.rejects(deliver(broadcastRequest({ operationId: another, audienceKey: original.audienceKey })), {
    code: 'failed-precondition', details: { reason: 'broadcast-scope-changed' },
  });
  assert.deepEqual([...docs.keys()], [dst]);
});

test('same-count approval replacement requires fresh confirmation and leaves no writes', async () => {
  const groupUsers = new Map([['test-recipient', selectable('test-recipient')], ['other', selectable('other')]]);
  const { docs, prepare, deliver, calls } = fixture({ groupUsers, approvals: { other: 'pending' } });
  const { audienceKey } = await prepare(broadcastRequest());
  docs.get(dst).status = 'blocked';
  docs.get('approvals/other').status = 'approved';
  await assert.rejects(deliver(broadcastRequest({ audienceKey, file: attachment })), {
    code: 'failed-precondition', details: { reason: 'broadcast-scope-changed' },
  });
  assert.deepEqual([...docs.keys()], [dst, 'approvals/other']);
  assert.equal(docs.get(dst).notice.id, 'old');
  assert.equal(calls.some(call => Array.isArray(call) && call[0] === 'notice:all'), false);
  const refreshed = await prepare(broadcastRequest());
  assert.equal(refreshed.eligible, 1);
  assert.notEqual(refreshed.audienceKey, audienceKey);
  assert.deepEqual(await deliver(broadcastRequest({ audienceKey: refreshed.audienceKey })), { requested: 1, sent: 1, skipped: 0 });
  assert.equal(docs.get('approvals/other').notice.id, id);
});

test('an account newly enabled in Auth cannot widen a previously confirmed broadcast', async () => {
  const groupUsers = new Map([['test-recipient', selectable('test-recipient')],
    ['other', selectable('other', { disabled: true })]]);
  const { docs, prepare, deliver } = fixture({ groupUsers, approvals: { other: 'approved' } });
  const plan = await prepare(broadcastRequest());
  assert.equal(plan.requested, 2);
  assert.equal(plan.eligible, 1);
  groupUsers.get('other').disabled = false;
  await assert.rejects(deliver(broadcastRequest({ audienceKey: plan.audienceKey })), {
    code: 'failed-precondition', details: { reason: 'broadcast-scope-changed' },
  });
  assert.deepEqual([...docs.keys()], [dst, 'approvals/other']);
});

test('a full installed-client audience shares one receipt, one file and one poll after a retry', async () => {
  const ids = Array.from({ length: 500 }, (_, i) => 'recipient-' + i);
  const groupUsers = new Map(ids.map(uid => [uid, selectable(uid)]));
  const { docs, deliver } = fixture({ groupUsers });
  const message = groupRequest(ids, { file: attachment });
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await deliver(message), { requested: 500, sent: 500, skipped: 0 });
  }
  assert.ok(docs.has(receipt) && docs.has(poll) && docs.has(file));
  for (const uid of ids) {
    const record = docs.get('approvals/' + uid);
    assert.equal(record.noticeHistory.length, 1);
    assert.equal(record.notice.id, id);
    assert.equal(record.notice.file.id, id);
  }
});

test('cannot recreate personal notice history after the deletion barrier was set', async () => {
  const {docs, deliver}=fixture({beforeTransaction: docs=>docs.set(dst,{status:'blocked',deletionPending:true})});
  await assert.rejects(deliver(request({file:attachment})),{code:'failed-precondition'});
  assert.deepEqual(docs.get(dst),{status:'blocked',deletionPending:true});
  assert.equal(docs.has(receipt),false);
  assert.equal(docs.has(file),false);
  assert.equal(docs.has(poll),false);
});
test('group delivery excludes a recipient deleted after the directory lookup', async () => {
  const {docs, deliver}=fixture({groupUsers:new Map([['one',selectable('one')],['two',selectable('two')]]),
    beforeTransaction:docs=>docs.set('approvals/one',{status:'blocked',deletionPending:true})});
  assert.deepEqual(await deliver(groupRequest(['one','two'])),{requested:2,sent:1,skipped:1});
  assert.deepEqual(docs.get('approvals/one'),{status:'blocked',deletionPending:true});
  assert.equal(docs.get('approvals/two').noticeHistory.length,1);
});

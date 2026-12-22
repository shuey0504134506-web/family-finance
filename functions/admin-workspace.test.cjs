const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { workspace, withdrawal } = require('./admin-workspace');

test('withdraw only the requested system notice, preserve the newer popup and replies', () => {
  const next = { id: 'next' },
    reply = { id: 'reply-123' };
  const account = { notice: next, noticeHistory: [{ id: 'old' }, next, reply], noticeVotes: { old: 0, next: 1 } };
  assert.deepEqual(withdrawal(account, 'old', null), { noticeHistory: [next, reply], 'noticeVotes.old': null });
  assert.equal(withdrawal(account, 'reply-123', null), null);
  assert.equal(withdrawal(account, 'missing', null), null);
});
test('invalid records cannot trigger writes', async () => {
  const db = { collection: () => ({}) };
  for (const input of [
    { area: 'development', action: 'save', value: { text: 'note', image: 'https://example.com' } },
    {
      area: 'drafts',
      action: 'save',
      value: { title: '', text: 'draft', content: { buttons: [{ label: 'test', target: 'javascript:test' }] } },
    },
    { area: 'sent', action: 'remove', id: 'reply-123' },
    { area: 'development', action: 'remove', ids: ['a/b'] },
  ])
    await assert.rejects(workspace(db, input, FieldValue), { code: 'invalid-argument' });
});
test(
  'store admin notes and drafts separately, page and remove them, withdraw across recipients',
  { skip: process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' },
  async (t) => {
    const app = initializeApp({ projectId: 'demo-family-finance' });
    t.after(() => deleteApp(app));
    const db = getFirestore(app);
    const call = (area, action, args = {}) => workspace(db, { area, action, ...args }, FieldValue);
    const value = { title: 'demo', text: 'draft', content: { buttons: [] } };
    await call('drafts', 'save', { value });
    const [draft] = await call('drafts', 'list');
    assert.equal(draft.text, 'draft');
    await call('drafts', 'save', { id: draft.id, value: { ...value, text: 'edited' } });
    assert.equal((await call('drafts', 'list'))[0].text, 'edited');
    assert.deepEqual(await call('sent', 'list'), []);
    for (let i = 0; i < 7; i++)
      await call('development', 'save', { value: { text: 'note' + i, image: 'data:image/jpeg;base64,/9j/2Q==' } });
    const first = await call('development', 'list');
    assert.equal(first.length, 6);
    const last = await call('development', 'list', { cursor: first.at(-1) });
    assert.equal(last.length, 1);
    await call('development', 'remove', { ids: first.map((n) => n.id) });
    assert.deepEqual(await call('development', 'list'), last);
    const old = { id: 'old', text: 'test', createdAt: 1, file: { id: 'testfile' } };
    await db.doc('noticeFiles/testfile').set({ name: 'demo' });
    await db.doc('noticePolls/old').set({ counts: [0, 1] });
    const recent = { id: 'recent', text: 'test2', createdAt: 2 };
    const a = db.doc('approvals/a'),
      b = db.doc('approvals/b');
    await a.set({ notice: old, noticeHistory: [old], noticeVotes: { old: 0 } });
    await b.set({ notice: recent, noticeHistory: [old, recent] });
    assert.deepEqual(
      (await call('sent', 'list')).map((n) => n.count),
      [1, 2],
    );
    assert.equal(await call('sent', 'remove', { id: 'old' }), 2);
    assert.equal(await call('sent', 'remove', { id: 'old' }), 0);
    assert.equal((await db.doc('noticeFiles/testfile').get()).exists, false);
    assert.equal((await db.doc('noticePolls/old').get()).exists, false);
    assert.equal((await a.get()).get('notice'), undefined);
    assert.equal((await a.get()).get('noticeVotes.old'), undefined);
    assert.deepEqual((await b.get()).data(), { notice: recent, noticeHistory: [recent] });
  },
);

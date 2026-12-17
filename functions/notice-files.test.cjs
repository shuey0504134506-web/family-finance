'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { attach, download, validateFile } = require('./notice-files');

const id = 'A'.repeat(20);
const file = {
  name: 'guide.pdf',
  mime: 'application/pdf',
  data: Buffer.from('%PDF-1.7\n%%EOF').toString('base64'),
};

function fixture(records) {
  const docs = new Map(Object.entries(records));
  const reads = [];
  const db = {
    collection: name => ({
      doc: (documentId = id) => {
        const path = `${name}/${documentId}`;
        return {
          id: documentId,
          get: async () => { reads.push(path); return { data: () => docs.get(path) }; },
          create: async data => {
            assert.equal(docs.has(path), false);
            docs.set(path, data);
          },
        };
      },
    }),
  };
  return { db, reads, docs };
}

test('validates attachment type and size against the existing contract', () => {
  assert.deepEqual(validateFile(file), file);
  assert.throws(() => validateFile({ ...file, mime: 'image/png' }), { code: 'invalid-argument' });
  assert.throws(() => validateFile({ ...file, data: 'X'.repeat(960001) }), { code: 'invalid-argument' });
  assert.throws(() => validateFile({ ...file, data: Buffer.alloc(700 * 1024 + 1).toString('base64') }),
    { code: 'invalid-argument' });
});

test('stores an attachment once and exposes only its ID and normalized name at creation', async () => {
  const { db, docs } = fixture({});
  assert.equal(await attach(db, null), null);
  assert.equal(docs.size, 0);
  const result = await attach(db, { ...file, name: 'help guide.pdf' });
  assert.deepEqual(result, { id, name: 'help-guide.pdf' });
  const { createdAt, ...saved } = docs.get(`noticeFiles/${id}`);
  assert.equal(typeof createdAt, 'number');
  assert.deepEqual(saved, { ...file, name: result.name });
});

test('addressed recipients can read a current or archived attachment', async () => {
  const notice = { file: { id } };
  const { db, reads } = fixture({
    'approvals/active-recipient': { notice },
    'approvals/history-recipient': { noticeHistory: [notice] },
    [`noticeFiles/${id}`]: file,
  });
  assert.deepEqual(await download(db, 'active-recipient', id), file);
  assert.deepEqual(await download(db, 'history-recipient', id), file);
  assert.deepEqual(reads, ['approvals/active-recipient', `noticeFiles/${id}`,
    'approvals/history-recipient', `noticeFiles/${id}`]);
});

test('an account without a matching notice cannot read attachment bytes', async () => {
  const { db, reads } = fixture({
    'approvals/another-recipient': { notice: { file: { id: 'B'.repeat(20) } } },
    [`noticeFiles/${id}`]: file,
  });
  await assert.rejects(download(db, 'another-recipient', id), { code: 'permission-denied' });
  assert.deepEqual(reads, ['approvals/another-recipient']);
});

test('an addressed recipient receives a not-found result after attachment removal', async () => {
  const { db } = fixture({ 'approvals/recipient': { notice: { file: { id } } } });
  await assert.rejects(download(db, 'recipient', id), { code: 'not-found' });
});

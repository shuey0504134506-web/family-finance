'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { noticeHandler, installedNotice } = require('./notice-contract');

function fixture() {
  const writes = [];
  const db = {
    collection: (name) => ({
      doc: (id = 'demo0000000000000001') => ({
        id,
        create: async (value) => writes.push({ name, id, value }),
      }),
    }),
  };
  return { db, writes };
}

test('installed one, group and all requests reach the compatible handler only after admin authorization', async () => {
  const calls = [];
  const run = noticeHandler({
    requireAdmin: async (request) => {
      if (!request.auth) throw Error('no admin');
      calls.push('authorized');
    },
    deliverInstalled: (data) => calls.push(data),
    deliverStructured: () => assert.fail('unexpected protocol'),
  });
  for (const address of [{ uid: 'demo' }, { uid: 'all' }, { uids: ['a', 'b'] }]) {
    const data = { ...address, title: '', text: 'demo', file: null, content: { buttons: [] } };
    await assert.rejects(run({ data }), /no admin/);
    await run({ auth: { uid: 'owner' }, data });
    assert.deepEqual(calls.splice(0), ['authorized', data]);
  }
});

test('partial or malformed operation metadata cannot fall back to the installed path', async () => {
  const run = noticeHandler({
    requireAdmin: async () => {},
    deliverInstalled: () => assert.fail('downgraded'),
    deliverStructured: (request) => request,
  });
  for (const key of ['operationId', 'adminUid', 'broadcast', 'audienceKey']) {
    const request = { data: { uid: 'all', content: { buttons: [] }, [key]: null } };
    assert.equal(await run(request), request);
  }
});

test('installed poll, attachment and notice remain linked, including empty plain content', async () => {
  const { db, writes } = fixture();
  const content = {
    buttons: [{ label: 'Home', target: 'home' }],
    poll: { question: 'Choose', options: ['A', 'B'] },
  };
  const file = {
    name: 'demo.pdf',
    mime: 'application/pdf',
    data: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
  };
  const notice = await installedNotice(db, { title: 'Title', text: 'T', content, file });
  assert.deepEqual(notice.content, content);
  assert.equal(writes[0].name, 'noticeFiles');
  assert.equal(writes[0].id, notice.file.id);
  assert.deepEqual(writes[1], {
    name: 'noticePolls',
    id: notice.id,
    value: {
      ...content.poll,
      title: 'Title',
      createdAt: notice.createdAt,
      counts: [0, 0],
    },
  });
  assert.deepEqual((await installedNotice(db, { title: '', text: 'T', content: { buttons: [] } })).content, {
    buttons: [],
  });
  assert.equal(writes.length, 2);
});

test('invalid content is rejected before writing any attachment or poll', async () => {
  const { db, writes } = fixture();
  await assert.rejects(
    installedNotice(db, { content: { poll: { question: 'x', options: ['a', 'a'] } }, file: {} }),
    { code: 'invalid-argument' },
  );
  assert.deepEqual(writes, []);
});

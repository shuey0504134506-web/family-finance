'use strict';
const { HttpsError } = require('firebase-functions/v2/https');
const { validateFile } = require('./notice-files');
const invalid = () => {
  throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
};
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
function notices(data) {
  return [
    ...new Map(
      [...(data?.noticeHistory || []), data?.notice]
        .filter((n) => n && validId(n.id) && !n.id.startsWith('reply-'))
        .map((n) => [n.id, n]),
    ).values(),
  ];
}
function withdrawal(data, id, remove) {
  if (!notices(data).some((n) => n.id === id)) return null;
  const patch = { noticeHistory: (data.noticeHistory || []).filter((n) => n?.id !== id) };
  if (data.notice?.id === id) patch.notice = remove;
  if (data.noticeVotes?.[id] !== undefined) patch['noticeVotes.' + id] = remove;
  return patch;
}
async function sentMessages(db, id, FieldValue) {
  if (id !== undefined && (!validId(id) || id.startsWith('reply-'))) invalid();
  const result = new Map();
  let count = 0;
  const files = new Set();
  const accounts = db.collection('approvals').select('notice', 'noticeHistory').stream();
  for await (const account of accounts) {
    for (const n of notices(account.data())) {
      if (id === undefined) {
        const row = result.get(n.id) || {
          id: n.id,
          title: n.title || '',
          text: n.text,
          createdAt: n.createdAt,
          content: n.content || null,
          file: n.file?.name || null,
          count: 0,
        };
        row.count++;
        result.set(n.id, row);
      } else if (n.id === id) {
        if (validId(n.file?.id)) files.add(n.file.id);
        count += await db.runTransaction(async (tx) => {
          const current = (await tx.get(account.ref)).data();
          const patch = withdrawal(current, id, FieldValue.delete());
          if (!patch) return 0;
          tx.update(account.ref, patch);
          return 1;
        });
      }
    }
  }
  // Each send creates its own file and poll. Clean them up only after
  // withdrawal completes, never when just one recipient has been processed.
  if (count > 0) {
    const cleanup = db.batch();
    cleanup.delete(db.collection('noticePolls').doc(id));
    for (const file of files) cleanup.delete(db.collection('noticeFiles').doc(file));
    await cleanup.commit();
  }
  return id === undefined ? [...result.values()].sort((a, b) => b.createdAt - a.createdAt) : count;
}
async function workspace(db, input, FieldValue) {
  const { area, action, id, ids, value, cursor } = input || {};
  if (area === 'sent') {
    if (action === 'list') return sentMessages(db, undefined, FieldValue);
    if (action === 'remove' && validId(id)) return sentMessages(db, id, FieldValue);
    invalid();
  }
  if (!['development', 'drafts'].includes(area)) invalid();
  const col = db.collection(area === 'development' ? 'adminDevelopment' : 'adminDrafts');
  if (action === 'list') {
    let query = col
      .orderBy('updatedAt', 'desc')
      .orderBy(require('firebase-admin/firestore').FieldPath.documentId(), 'desc');
    if (cursor) {
      if (!Number.isSafeInteger(cursor.updatedAt) || !validId(cursor.id)) invalid();
      query = query.startAfter(cursor.updatedAt, cursor.id);
    }
    const page = await query.limit(6).get();
    return page.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  if (action === 'remove') {
    if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every(validId)) invalid();
    const batch = db.batch();
    ids.forEach((key) => batch.delete(col.doc(key)));
    await batch.commit();
    return true;
  }
  if (action !== 'save' || (id != null && !validId(id))) invalid();
  if (typeof value?.text !== 'string' || !value.text.trim()) invalid();
  const record = { text: value.text.trim(), updatedAt: Date.now() };
  if (area === 'drafts') {
    const { parseContent } = await import('./notice-content.mjs');
    if (typeof value.title !== 'string' || value.title.length > 80 || record.text.length > 1000) invalid();
    record.title = value.title;
    try {
      record.content = parseContent(value.content);
    } catch {
      invalid();
    }
    record.file = value.file ? validateFile(value.file) : null;
  } else {
    if (record.text.length > 5000) invalid();
    if (
      value.image != null &&
      (typeof value.image !== 'string' ||
        value.image.length > 900000 ||
        !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(value.image))
    )
      invalid();
    record.image = value.image || null;
  }
  if (id) await col.doc(id).update(record);
  else await col.add(record);
  return true;
}
module.exports = { workspace, withdrawal, notices };

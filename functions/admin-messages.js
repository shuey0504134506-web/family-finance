'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { requireAdmin, REGION } = require('./access');

const { attach } = require('./notice-files');
const { requireNotDeleting } = require('./notice-recipient');

async function emailsFor(uids) {
  const out = new Map();
  for (let i = 0; i < uids.length; i += 100) {
    const res = await getAuth().getUsers(uids.slice(i, i + 100).map((uid) => ({ uid })));
    res.users.forEach((u) => out.set(u.uid, u.email ?? ''));
  }
  return out;
}

/** הודעות ממשתמשים (200 האחרונות), עם האימייל של השולח. */
exports.adminListMessages = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const snap = await getFirestore().collection('messages').orderBy('createdAt', 'desc').limit(200).get();
  const emails = await emailsFor([...new Set(snap.docs.map((d) => d.data().uid))]);
  return {
    messages: snap.docs.map((d) => {
      const m = d.data();
      return {
        id: d.id,
        uid: m.uid,
        email: emails.get(m.uid) ?? '',
        text: m.text ?? '',
        createdAt: m.createdAt ?? 0,
        reply: m.reply ?? '',
        repliedAt: m.repliedAt ?? null,
      };
    }),
  };
});

/** מענה להודעה: נשמר בהודעה, ובנוסף קופץ אצל המשתמש כשהוא פותח את האפליקציה. */
exports.adminReplyMessage = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { id, text } = request.data ?? {};
  const reply = typeof text === 'string' ? text.trim().slice(0, 1000) : '';
  if (typeof id !== 'string' || !id || !reply) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  const db = getFirestore();
  const ref = db.collection('messages').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'ההודעה לא נמצאה.');
  const now = Date.now();
  const approvalRef = db.collection('approvals').doc(snap.data().uid);
  const file = await attach(db, request.data.file);
  const notice = { id: 'reply-' + id + '-' + now, title: 'תשובה מהמנהל', text: reply, createdAt: now, file };
  await db.runTransaction(async (tx) => {
    const [approval, message] = await tx.getAll(approvalRef, ref);
    if (!message.exists || message.data()?.uid !== snap.data().uid || approval.data()?.deletionPending === true)
      throw new HttpsError('not-found', 'ההודעה לא נמצאה.');
    tx.update(ref, { reply, repliedAt: now, file });
    if (approval.exists) tx.update(approvalRef, { notice, noticeHistory: FieldValue.arrayUnion(notice) });
  });
  return { ok: true };
});

exports.adminDeleteMessage = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { id } = request.data ?? {};
  if (typeof id !== 'string' || !id) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  await getFirestore().collection('messages').doc(id).delete();
  return { ok: true };
});

/** הערה פרטית של המנהל על חשבון. טקסט ריק מוחק. */
exports.adminSetNote = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { uid, text } = request.data ?? {};
  if (typeof uid !== 'string' || !uid) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  const body = typeof text === 'string' ? text.trim().slice(0, 500) : '';
  const db = getFirestore();
  const ref = db.collection('adminNotes').doc(uid);
  if (!body) await ref.delete();
  else await db.runTransaction(async tx => {
    await requireNotDeleting(tx, db.collection('approvals').doc(uid));
    tx.set(ref, { text: body, updatedAt: Date.now() });
  });
  return { ok: true };
});

/** יומן פעולות המנהל (100 האחרונות). */
exports.adminListLog = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const snap = await getFirestore().collection('adminLog').orderBy('at', 'desc').limit(100).get();
  return { entries: snap.docs.map((d) => ({ id: d.id, ...d.data() })) };
});

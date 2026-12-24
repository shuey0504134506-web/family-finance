'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { requireAdmin, requireActiveAccount, logAction, ADMIN_EMAILS, REGION } = require('./access');

/**
 * הודעה שקופצת אצל המשתמש ברגע שהוא פותח את האפליקציה (או מיד, אם היא פתוחה).
 * uid = 'all' שולח לכל החשבונות המאושרים. text ריק = הסרת ההודעה מחשבון אחד.
 */
const { noticeHandler, installedNotice } = require('./notice-contract');
const { download } = require('./notice-files');
const { availableRecipients, requireNotDeleting } = require('./notice-recipient');
exports.downloadNoticeFile = onCall({ region: REGION }, async (request) => {
  const uid = await requireActiveAccount(request);
  return download(getFirestore(), uid, request.data?.id);
});
const { noticeVoteHandler } = require('./notice-polls');
exports.voteNotice = onCall({ region: REGION }, noticeVoteHandler({ getAuth, getFirestore }));
const { noticePollResultsHandler } = require('./notice-poll-results');
exports.adminNoticePolls = onCall({ region: REGION }, noticePollResultsHandler({ requireAdmin, getFirestore }));

const { structuredNoticeDelivery, broadcastScope } = require('./structured-notice-delivery');
const noticeBroadcast = broadcastScope({ getAuth, getFirestore, adminEmails: ADMIN_EMAILS });
exports.adminPrepareNoticeBroadcast = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  return noticeBroadcast.prepare(request);
});
const deliverStructuredNotice = structuredNoticeDelivery({
  getAuth,
  getFirestore,
  FieldValue,
  logAction,
  adminEmails: ADMIN_EMAILS,
  broadcastScope: noticeBroadcast,
});
// A distinct callable prevents a new client from inadvertently invoking a
// legacy handler that sends before returning an incompatible acknowledgement.
exports.adminSendNoticeV2 = onCall({ region: REGION, timeoutSeconds: 120 }, async request => {
  await requireAdmin(request);
  return deliverStructuredNotice(request);
});
exports.adminSendNotice = onCall(
  { region: REGION, timeoutSeconds: 120 },
  noticeHandler({ requireAdmin, deliverStructured: deliverStructuredNotice, deliverInstalled }),
);

async function deliverInstalled({ uid, uids, title, text, content, file }) {
  const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const body = clean(text, 1000);
  const db = getFirestore();

  const makeNotice = () => installedNotice(db, { title: clean(title, 80), text: body, content, file });
  const update = (notice) => ({ notice, noticeHistory: FieldValue.arrayUnion(notice) });
  const options = { mergeFields: ['notice', 'noticeHistory'] };
  async function deliverBatch(refs, action) {
    const excluded = new Set();
    for (const email of ADMIN_EMAILS) {
      const user = await getAuth()
        .getUserByEmail(email)
        .catch(() => null);
      if (user) excluded.add(user.uid);
    }
    const targets = [...new Map(refs.filter(ref => !excluded.has(ref.id)).map(ref => [ref.id, ref])).values()];
    const notice = await makeNotice();
    let sent = 0;
    for (let i = 0; i < targets.length; i += 400) {
      const refs = targets.slice(i, i + 400);
      sent += await db.runTransaction(async tx => {
        const available = await availableRecipients(tx, refs);
        for (const ref of available) tx.set(ref, update(notice), options);
        return available.length;
      });
    }
    if (sent) await logAction(action, '', '', `${sent} חשבונות`);
    return { sent };
  }

  // קבוצה נבחרת (למשל אחרי סינון ברשימת החשבונות): רשימת מזהים
  if (Array.isArray(uids)) {
    if (!body) throw new HttpsError('invalid-argument', 'יש לכתוב הודעה.');
    const list = uids.filter((x) => typeof x === 'string' && x).slice(0, 500);
    if (list.some((id) => id.includes('/'))) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
    return deliverBatch(
      list.map((id) => db.collection('approvals').doc(id)),
      'notice:group',
    );
  }
  if (typeof uid !== 'string' || !uid || uid.includes('/'))
    throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');

  if (uid !== 'all') {
    const target = await getAuth()
      .getUser(uid)
      .catch(() => null);
    if (!target) throw new HttpsError('not-found', 'החשבון לא נמצא.');
    const ref = db.collection('approvals').doc(uid);
    if (!body) {
      await db.runTransaction(async tx => {
        const current = await tx.get(ref);
        if (current.exists && current.data()?.deletionPending !== true)
          tx.update(ref, { notice: FieldValue.delete() });
      });
      return { sent: 0 };
    }
    const notice = await makeNotice();
    await db.runTransaction(async tx => {
      await requireNotDeleting(tx, ref);
      tx.set(ref, update(notice), options);
    });
    await logAction('notice:one', uid, target.email, '');
    return { sent: 1 };
  }

  if (!body) throw new HttpsError('invalid-argument', 'יש לכתוב הודעה.');
  const snap = await db.collection('approvals').where('status', '==', 'approved').get();
  return deliverBatch(
    snap.docs.map((doc) => doc.ref),
    'notice:all',
  );
}

exports.adminWorkspace = onCall({ region: REGION, timeoutSeconds: 300 }, async (request) => {
  await requireAdmin(request);
  const result = await require('./admin-workspace').workspace(getFirestore(), request.data, FieldValue);
  if (request.data?.area === 'sent' && request.data.action === 'remove') {
    await logAction('notice:withdraw', '', '', String(result));
  }
  return result;
});

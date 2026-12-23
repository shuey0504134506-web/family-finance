'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { requireAdmin, requireActiveAccount, logAction, ADMIN_EMAILS, REGION } = require('./access');

/**
 * הודעה שקופצת אצל המשתמש ברגע שהוא פותח את האפליקציה (או מיד, אם היא פתוחה).
 * uid = 'all' שולח לכל החשבונות המאושרים. text ריק = הסרת ההודעה מחשבון אחד.
 */
const { attach, download } = require('./notice-files');
exports.downloadNoticeFile = onCall({ region: REGION }, async (request) => {
  const uid = await requireActiveAccount(request);
  return download(getFirestore(), uid, request.data?.id);
});
const { noticeVoteHandler } = require('./notice-polls');
exports.voteNotice = onCall({ region: REGION }, noticeVoteHandler({ getAuth, getFirestore }));
const { noticePollResultsHandler } = require('./notice-poll-results');
exports.adminNoticePolls = onCall(
  { region: REGION },
  noticePollResultsHandler({ requireAdmin, getFirestore }),
);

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
exports.adminSendNotice = onCall({ region: REGION, timeoutSeconds: 120 }, async (request) => {
  await requireAdmin(request);
  if (
    request.data?.content != null ||
    request.data?.broadcast !== undefined ||
    request.data?.audienceKey !== undefined
  ) {
    return deliverStructuredNotice(request);
  }
  const { uid, uids, title, text } = request.data ?? {};
  const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const body = clean(text, 1000);
  const db = getFirestore();

  async function makeNotice() {
    const id = db.collection('approvals').doc().id;
    const notice = { id, title: clean(title, 80), text: body, createdAt: Date.now() };
    // Structured messages are handled before entering the plain-text path.
    notice.file = await attach(db, request.data.file);
    return notice;
  }

  // קבוצה נבחרת (למשל אחרי סינון ברשימת החשבונות): רשימת מזהים
  if (Array.isArray(uids)) {
    if (!body) throw new HttpsError('invalid-argument', 'יש לכתוב הודעה.');
    const list = uids.filter((x) => typeof x === 'string' && x).slice(0, 500);
    const adminUids = new Set();
    for (const email of ADMIN_EMAILS) {
      const u = await getAuth()
        .getUserByEmail(email)
        .catch(() => null);
      if (u) adminUids.add(u.uid);
    }
    const targets = list.filter((x) => !adminUids.has(x));
    const notice = await makeNotice();
    for (let i = 0; i < targets.length; i += 400) {
      const batch = db.batch();
      targets
        .slice(i, i + 400)
        .forEach((x) =>
          batch.set(
            db.collection('approvals').doc(x),
            { notice, noticeHistory: FieldValue.arrayUnion(notice) },
            { mergeFields: ['notice', 'noticeHistory'] },
          ),
        );
      await batch.commit();
    }
    await logAction('notice:group', '', '', `${targets.length} חשבונות`);
    return { sent: targets.length };
  }
  if (typeof uid !== 'string' || !uid) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');

  if (uid !== 'all') {
    const target = await getAuth()
      .getUser(uid)
      .catch(() => null);
    if (!target) throw new HttpsError('not-found', 'החשבון לא נמצא.');
    const ref = db.collection('approvals').doc(uid);
    if (!body) {
      await ref.set({ notice: FieldValue.delete() }, { merge: true });
      return { sent: 0 };
    }
    const notice = await makeNotice();
    await ref.set(
      { notice, noticeHistory: FieldValue.arrayUnion(notice) },
      { mergeFields: ['notice', 'noticeHistory'] },
    );
    await logAction('notice:one', uid, target.email, '');
    return { sent: 1 };
  }

  if (!body) throw new HttpsError('invalid-argument', 'יש לכתוב הודעה.');
  const adminUids = new Set();
  for (const email of ADMIN_EMAILS) {
    const u = await getAuth()
      .getUserByEmail(email)
      .catch(() => null);
    if (u) adminUids.add(u.uid);
  }
  const snap = await db.collection('approvals').where('status', '==', 'approved').get();
  const notice = await makeNotice();
  const docs = snap.docs.filter((d) => !adminUids.has(d.id));
  for (let i = 0; i < docs.length; i += 400) {
    const batch = db.batch();
    docs
      .slice(i, i + 400)
      .forEach((d) =>
        batch.set(
          d.ref,
          { notice, noticeHistory: FieldValue.arrayUnion(notice) },
          { mergeFields: ['notice', 'noticeHistory'] },
        ),
      );
    await batch.commit();
  }
  await logAction('notice:all', '', '', `${docs.length} חשבונות`);
  return { sent: docs.length };
});

exports.adminWorkspace = onCall({region: REGION, timeoutSeconds: 300}, async request => {
  await requireAdmin(request);
  const result = await require('./admin-workspace').workspace(getFirestore(),request.data,FieldValue);
  if(request.data?.area==='sent' && request.data.action==='remove'){
    await logAction('notice:withdraw','','',String(result));
  }
  return result;
});

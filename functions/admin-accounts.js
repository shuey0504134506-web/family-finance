'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { bulkApprovalUpdate } = require('./security');
const { requireAdmin, logAction, ADMIN_EMAILS, REGION } = require('./access');
const { requireNotDeleting } = require('./notice-recipient');

const STATUSES = ['approved', 'pending', 'blocked'];

/**
 * אישור, חסימה או החזרה להמתנה של חשבון. הכתיבה לרשומת האישור נעשית בשרת בלבד
 * (כללי Firestore אוסרים על המשתמש לשנות אותה). חסימה גם משביתה את הכניסה ומנתקת מכשירים מחוברים.
 */
exports.adminSetStatus = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { uid, status } = request.data ?? {};
  if (typeof uid !== 'string' || !uid || !STATUSES.includes(status)) {
    throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  }
  const target = await getAuth()
    .getUser(uid)
    .catch(() => null);
  if (!target) throw new HttpsError('not-found', 'החשבון לא נמצא.');
  if (uid === request.auth.uid || ADMIN_EMAILS.includes(String(target.email ?? '').toLowerCase())) {
    throw new HttpsError('failed-precondition', 'אי אפשר לשנות את חשבון המנהל.');
  }
  const db = getFirestore(),
    ref = db.collection('approvals').doc(uid);
  await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).get('deletionPending') === true)
      throw new HttpsError('failed-precondition', 'מחיקת החשבון החלה');
    tx.set(ref, { status, createdAt: Date.now(), decidedAt: Date.now() }, { merge: true });
  });
  await getAuth().updateUser(uid, { disabled: status === 'blocked' });
  if (status === 'blocked') await getAuth().revokeRefreshTokens(uid);
  await logAction(`status:${status}`, uid, target.email, '');
  return { ok: true };
});

/**
 * חד-פעמי, לפני הפעלת דרישת האישור: מאשר את כל החשבונות שעדיין בלי החלטה (קיימים מלפני הכלל),
 * ואת אלה שממתינים. חשבונות חסומים לא משתנים.
 */
exports.adminApproveExisting = onCall({ region: REGION, timeoutSeconds: 300 }, async (request) => {
  await requireAdmin(request);
  const users = [];
  let pageToken;
  do {
    const page = await getAuth().listUsers(1000, pageToken);
    users.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken);
  const db = getFirestore();
  const refs = users.filter((u) => !u.disabled).map((u) => db.collection('approvals').doc(u.uid));
  let approved = 0;
  for (let i = 0; i < refs.length; i += 200) {
    const chunk = refs.slice(i, i + 200);
    approved += await db.runTransaction(async (tx) => {
      const snapshots = await tx.getAll(...chunk);
      const now = Date.now();
      let changed = 0;
      for (const snapshot of snapshots) {
        const update = bulkApprovalUpdate(snapshot.data(), now);
        if (!update) continue;
        tx.set(snapshot.ref, update, { merge: true });
        changed += 1;
      }
      return changed;
    });
  }
  await logAction('approve-existing', '', '', `${approved} חשבונות`);
  return { approved };
});

/**
 * דרישת תשלום לחשבון: מועד (נעילה אוטומטית אחריו), סכום, קישור ומלל חופשי.
 * הכללים בשרת חוסמים את הגישה לנתונים אחרי המועד. dueAt = null מסיר את הדרישה.
 */
exports.adminSetPayment = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { uid, dueAt, amountText, url, message } = request.data ?? {};
  if (typeof uid !== 'string' || !uid) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  const target = await getAuth()
    .getUser(uid)
    .catch(() => null);
  if (!target) throw new HttpsError('not-found', 'החשבון לא נמצא.');
  if (uid === request.auth.uid || ADMIN_EMAILS.includes(String(target.email ?? '').toLowerCase())) {
    throw new HttpsError('failed-precondition', 'אי אפשר להגדיר תשלום לחשבון המנהל.');
  }
  const db = getFirestore();
  const ref = db.collection('approvals').doc(uid);
  if (dueAt === null) {
    await db.runTransaction(async tx => {
      await requireNotDeleting(tx, ref);
      tx.set(ref, { payment: FieldValue.delete() }, { merge: true });
    });
    await logAction('payment:remove', uid, target.email, '');
    return { ok: true };
  }
  if (!Number.isSafeInteger(dueAt) || dueAt <= 0 || dueAt > Date.UTC(10000, 0, 1) - 1) {
    throw new HttpsError('invalid-argument', 'מועד לא תקין.');
  }
  const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const link = text(url, 500);
  if (link) {
    let ok = false;
    try {
      ok = new URL(link).protocol === 'https:';
    } catch {
      ok = false;
    }
    if (!ok) throw new HttpsError('invalid-argument', 'קישור התשלום חייב להתחיל ב-https://');
  }
  const payment = {
    dueAt,
    amountText: text(amountText, 60),
    url: link,
    message: text(message, 1000),
  };
  await db.runTransaction(async tx => {
    await requireNotDeleting(tx, ref);
    tx.set(ref, { payment }, { merge: true });
  });
  await logAction(
    'payment:set',
    uid,
    target.email,
    `${payment.amountText} עד ${new Date(payment.dueAt).toISOString().slice(0, 10)}`,
  );
  return { ok: true };
});
/**
 * מחיקת חשבון משאירה רשומת חסימה מינימלית למניעת גישה מסשן ישן.
 */
const { removeAccount, selfRemoval, resumeRemoval } = require('./account-removal');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
exports.resumeAccountRemoval = onDocumentCreated(
  {document:'accountRemovalJobs/{uid}', region:REGION, retry:true, timeoutSeconds:300},
  event => resumeRemoval(getFirestore(), getAuth(), event.params.uid, event.data.get('id')),
);
exports.deleteOwnAccount = onCall({ region: REGION, timeoutSeconds: 300 }, (request) =>
  selfRemoval(request, getAuth(), getFirestore(), ADMIN_EMAILS),
);

exports.adminDeleteAccount = onCall({ region: REGION, timeoutSeconds: 300 }, async (request) => {
  await requireAdmin(request);
  const { uid } = request.data ?? {};
  if (typeof uid !== 'string' || !uid) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  const target = await getAuth()
    .getUser(uid)
    .catch(() => null);
  if (!target) throw new HttpsError('not-found', 'החשבון לא נמצא.');
  if (uid === request.auth.uid || ADMIN_EMAILS.includes(String(target.email ?? '').toLowerCase())) {
    throw new HttpsError('failed-precondition', 'אי אפשר למחוק את חשבון המנהל.');
  }
  const db = getFirestore();
  await removeAccount(db, getAuth(), uid);
  await logAction('delete-account', uid, target.email, '');
  return { ok: true };
});

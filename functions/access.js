'use strict';
const { HttpsError } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { verifySession } = require('./current-session');
const { requirePhoneIdentity } = require('./phone/authorization');
const { verifiedAdminSession } = require('./security');

/**
 * מסך המנהל: פונקציות שרת בלבד. כל פונקציה בודקת בשרת שהקורא הוא המנהל.
 * הנתונים המוחזרים כלליים בלבד (מספרים ותאריכים): בלי סכומים, שמות עסקים או תוכן פעולות.
 */
const REGION = 'europe-west1';
const ADMIN_EMAILS = ['shuey0504134506@gmail.com'];

async function requireAdmin(request) {
  const auth = request.auth;
  if (
    !auth?.uid ||
    auth.token?.email_verified !== true ||
    !ADMIN_EMAILS.includes(String(auth.token.email ?? '').toLowerCase())
  ) {
    throw new HttpsError('permission-denied', 'אין הרשאה.');
  }
  let current;
  try {
    current = await getAuth().getUser(auth.uid);
  } catch (error) {
    if (error?.code === 'auth/user-not-found') throw new HttpsError('permission-denied', 'אין הרשאה.');
    throw new HttpsError('unavailable', 'לא ניתן לאמת הרשאת מנהל כרגע.');
  }
  if (!verifiedAdminSession(auth.token, current, ADMIN_EMAILS)) {
    throw new HttpsError('permission-denied', 'אין הרשאה.');
  }
}

/** יומן פעולות מנהל: נכתב בשרת בלבד (הכללים חוסמים כל גישה ישירה). לא נכשל אם הכתיבה נכשלת. */
async function logAction(action, uid, email, detail) {
  try {
    await getFirestore()
      .collection('adminLog')
      .add({ at: Date.now(), action, uid: uid ?? '', email: email ?? '', detail: detail ?? '' });
  } catch {
    // היומן הוא עזר בלבד
  }
}

const TZ = 'Asia/Jerusalem';
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
const dayKey = (ms) => dayFormat.format(new Date(ms));

async function requireActiveAccount(request) {
  const uid = await verifySession(request, getAuth);
  if (request.data?.uid !== undefined && request.data.uid !== uid)
    throw new HttpsError('permission-denied', 'החשבון התחלף.');
  return checkApproval(uid);
}

// Only server-side bridge callbacks receive this function.
async function requirePhoneAccount(request) {
  const uid = request.auth.uid;
  await requirePhoneIdentity(getAuth(), uid);
  return checkApproval(uid);
}

async function checkApproval(uid) {
  const db = getFirestore();
  const [approval, config] = await Promise.all([
    db.collection('approvals').doc(uid).get(),
    db.collection('config').doc('approval').get(),
  ]);
  const account = approval.data();
  const allowed =
    account?.status === 'approved' || (account?.status === 'pending' && config.get('required') !== true);
  if (!allowed || (account.payment && !(account.payment.dueAt > Date.now()))) {
    throw new HttpsError('permission-denied', 'אין הרשאה.');
  }
  return uid;
}

module.exports = { requirePhoneAccount, requireAdmin, requireActiveAccount, logAction, ADMIN_EMAILS, REGION, dayKey };

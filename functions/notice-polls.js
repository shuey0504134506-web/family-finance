'use strict';
const { HttpsError } = require('firebase-functions/v2/https');

const INACTIVE_SESSION = new Set([
  'auth/id-token-revoked', 'auth/user-disabled', 'auth/user-not-found',
  'auth/id-token-expired', 'auth/invalid-id-token', 'auth/argument-error',
]);

async function verifyVoter(request, getAuth) {
  const uid = request.auth?.uid;
  const authorization = request.rawRequest?.get('Authorization');
  const token = typeof authorization === 'string' ? /^Bearer ([^\s]+)$/i.exec(authorization)?.[1] : undefined;
  if (!uid || !token) throw new HttpsError('unauthenticated', 'נדרשת כניסה');
  let decoded;
  try {
    // The callable's initial token check does not check current disablement or revocation.
    decoded = await getAuth().verifyIdToken(token, true);
  } catch (error) {
    if (INACTIVE_SESSION.has(error?.code)) throw new HttpsError('unauthenticated', 'יש להתחבר מחדש');
    throw new HttpsError('unavailable', 'לא ניתן לאמת את החשבון כרגע');
  }
  if (decoded.uid !== uid) throw new HttpsError('unauthenticated', 'יש להתחבר מחדש');
  return uid;
}

function noticeVoteHandler({ getAuth, getFirestore }) {
  return async request => {
    const { id, choice, recipientUid } = request.data ?? {};
    if (typeof id !== 'string' || !/^[a-zA-Z0-9]{20}$/.test(id) || !Number.isInteger(choice) || choice < 0 || choice >= 6) {
      throw new HttpsError('invalid-argument', 'בחירה לא תקינה');
    }
    const uid = await verifyVoter(request, getAuth);
    // New clients bind the vote to the account shown at selection time.
    if (recipientUid !== undefined && recipientUid !== uid) {
      throw new HttpsError('permission-denied', 'החשבון התחלף');
    }
    const db = getFirestore();
    const poll = db.collection('noticePolls').doc(id);
    const recipient = db.collection('approvals').doc(uid);
    return db.runTransaction(async tx => {
      const [account, survey] = await tx.getAll(recipient, poll);
      const user = account.data();
      if (user?.status !== 'approved' || !Array.isArray(user.noticeHistory) ||
          !user.noticeHistory.some(notice => notice?.id === id && notice.content?.poll)) {
        throw new HttpsError('permission-denied', 'אין גישה לסקר');
      }
      const counts = survey.data()?.counts;
      if (!Array.isArray(counts) || counts.length < 2 || counts.length > 6 || choice >= counts.length ||
          !counts.every(count => Number.isSafeInteger(count) && count >= 0)) {
        throw new HttpsError('invalid-argument', 'בחירה לא תקינה');
      }
      const previous = user.noticeVotes?.[id];
      if (Number.isInteger(previous) && previous >= 0 && previous < counts.length) return { choice: previous };
      if (previous !== undefined || counts[choice] === Number.MAX_SAFE_INTEGER) {
        throw new HttpsError('failed-precondition', 'לא ניתן לעדכן את הסקר');
      }

      const next = counts.slice();
      next[choice]++;
      tx.set(recipient, { noticeVotes: { [id]: choice } }, { merge: true });
      tx.update(poll, { counts: next });
      return { choice };
    });
  };
}

module.exports = { noticeVoteHandler };

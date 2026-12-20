'use strict';
const { HttpsError } = require('firebase-functions/v2/https');

async function vote(db, uid, id, choice) {
  if (!uid) throw new HttpsError('unauthenticated', 'נדרשת כניסה');
  if (typeof id !== 'string' || !/^[a-zA-Z0-9]{20}$/.test(id) || !Number.isInteger(choice))
    throw new HttpsError('invalid-argument', 'בחירה לא תקינה');
  const poll = db.collection('noticePolls').doc(id);
  return db.runTransaction(async tx => {
    const [account, survey] = await tx.getAll(db.collection('approvals').doc(uid), poll);
    const user = account.data();
    if (user?.status !== 'approved' || !user.noticeHistory?.some(n => n.id === id && n.content?.poll))
      throw new HttpsError('permission-denied', 'אין גישה לסקר');
    const counts = survey.data()?.counts;
    if (!counts || choice < 0 || choice >= counts.length)
      throw new HttpsError('invalid-argument', 'בחירה לא תקינה');
    const previous = user.noticeVotes?.[id];
    if (Number.isInteger(previous)) return { choice: previous };
    counts[choice]++;
    tx.set(account.ref, { noticeVotes: { [id]: choice } }, { merge: true });
    tx.update(poll, { counts });
    return { choice };
  });
}
module.exports = { vote };

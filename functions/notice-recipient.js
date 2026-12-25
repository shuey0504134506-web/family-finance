'use strict';
const { HttpsError } = require('firebase-functions/v2/https');

// Deletion retains a durable approval barrier. Read it in the same transaction
// as the recipient-specific write so an in-flight write cannot recreate history.
async function availableRecipients(tx, refs, requireApproved = false) {
  if (!refs.length) return [];
  const snapshots = await tx.getAll(...refs, { fieldMask: ['status', 'deletionPending'] });
  return snapshots.flatMap((snapshot, index) => {
    const data = snapshot.data();
    return data?.deletionPending !== true && (!requireApproved || data?.status === 'approved')
      ? [refs[index]] : [];
  });
}

async function requireNotDeleting(tx, ref) {
  const snapshot = await tx.get(ref);
  if (snapshot.data()?.deletionPending === true) throw new HttpsError('not-found', 'החשבון לא נמצא.');
  return snapshot;
}

module.exports = { availableRecipients, requireNotDeleting };

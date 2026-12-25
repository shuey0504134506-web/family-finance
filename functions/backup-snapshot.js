'use strict';
const {onCall, HttpsError} = require('firebase-functions/v2/https');
const {getFirestore} = require('firebase-admin/firestore');
const {requireActiveAccount, checkApproval, REGION} = require('./access');

// Only hashes leave the server. The client already reads its own backup data
// under security rules; this independent read-only transaction proves the
// exported content matches one consistent committed snapshot.
async function captureBackupSignature(db, uid, withAttachments) {
  const {BACKUP_COLLECTIONS, BACKUP_DIGEST_VERSION, digestBackupRows} = await import('./backup-digest.mjs');
  return db.runTransaction(async tx => {
    await checkApproval(uid, db, tx);
    const hashes = [];
    for (const name of BACKUP_COLLECTIONS) {
      if (name === 'attachments' && !withAttachments) {
        hashes.push(await digestBackupRows([]));
        continue;
      }
      const snapshot = await tx.get(db.collection('users').doc(uid).collection(name));
      const rows = snapshot.docs
        .filter(d => name !== 'settings' || d.id !== 'firstRun')
        .map(d => ({...d.data(),id:d.id}));
      hashes.push(await digestBackupRows(rows));
    }
    return {version:BACKUP_DIGEST_VERSION,hashes};
  }, {readOnly:true});
}

exports.backupSnapshotSignature = onCall({region:REGION,timeoutSeconds:180,memory:'512MiB',maxInstances:5}, async request => {
  const uid = await requireActiveAccount(request);
  const {withAttachments} = request.data ?? {};
  if (typeof withAttachments !== 'boolean') throw new HttpsError('invalid-argument','בקשה לא תקינה.');
  const result = await captureBackupSignature(getFirestore(), uid, withAttachments);
  // Do not return even the signature if the account was revoked during the read.
  if (await requireActiveAccount(request) !== uid) throw new HttpsError('permission-denied','אין הרשאה.');
  return result;
});
exports.captureBackupSignature = captureBackupSignature;

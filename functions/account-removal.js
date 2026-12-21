'use strict';
const {createHmac} = require('node:crypto');
const {HttpsError} = require('firebase-functions/v2/https');

async function removeAccount(db, auth, uid) {
  if (!uid || uid.includes('/') || uid === '_global') throw new HttpsError('invalid-argument','Invalid account');
  const approval = db.doc('approvals/'+uid);
  // Replace private notice history with a minimal durable access barrier.
  // Retain it after Auth deletion so old tokens cannot recreate a pending account.
  await approval.set({status:'blocked', deletionPending:true});
  await auth.updateUser(uid,{disabled:true});
  await auth.revokeRefreshTokens(uid);

  // The invitation slot or number may change owners between query and deletion.
  for (const name of ['phoneLinks','phoneCodes','phoneCalls','phoneSessions','messages']) {
    for (;;) {
      const page = await db.collection(name).where('uid','==',uid).limit(100).get();
      if (page.empty) break;
      await db.runTransaction(async tx => {
        const current = await tx.getAll(...page.docs.map(d=>d.ref));
        for (const row of current) if (row.get('uid') === uid) tx.delete(row.ref);
      });
    }
  }
  const hook = (await db.doc('phoneConfig/paired').get()).get('hook');
  if (hook) {
    const hash = value => createHmac('sha256',hook).update(value).digest('hex');
    await db.doc('phoneOwners/'+hash('uid:'+uid)).delete();
    for (const name of ['phoneInquiryPins','phoneInquiryAttempts','phoneSessions']) {
      const ref = db.doc(name+'/'+hash(uid));
      await db.runTransaction(async tx => {
        const row = await tx.get(ref);
        if (row.exists && (!row.get('uid') || row.get('uid') === uid)) tx.delete(ref);
      });
    }
  }
  for (const name of ['users','usage','adminNotes','aiAccess','aiVault','aiUsage']) {
    await db.recursiveDelete(db.collection(name).doc(uid));
  }
  await auth.deleteUser(uid);
}

async function selfRemoval(request, auth, db, protectedEmails) {
  const uid = request.auth?.uid;
  const bearer = /^Bearer (\S+)$/i.exec(request.rawRequest?.get('Authorization') || '');
  if (!uid || request.data?.uid !== uid || !bearer) throw new HttpsError('unauthenticated','יש להתחבר מחדש');
  const token = await auth.verifyIdToken(bearer[1],true);
  const age = Date.now()/1000 - token.auth_time;
  if (token.uid !== uid || !Number.isInteger(token.auth_time) || age < -60 || age > 300)
    throw new HttpsError('unauthenticated','נדרש אימות מחדש');
  const current = await auth.getUser(uid);
  if (protectedEmails.includes(String(current.email || '').toLowerCase()))
    throw new HttpsError('failed-precondition','אי אפשר למחוק את חשבון המנהל.');
  await removeAccount(db,auth,uid);
  return {ok:true};
}
module.exports = {removeAccount,selfRemoval};

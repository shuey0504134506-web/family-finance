'use strict';
const { HttpsError } = require('firebase-functions/v2/https');
const { validateFile } = require('./notice-files');

function structuredNoticeDelivery({ getAuth, getFirestore, FieldValue, logAction }) {
  // Called only after the existing, fresh admin check in adminSendNotice.
  return async request => {
    const { uid, uids, title = '', text, content, operationId, adminUid, file: input } = request.data;
    if (adminUid !== request.auth.uid) throw new HttpsError('permission-denied', 'החשבון התחלף');
    if (typeof uid !== 'string' || !uid || uid === '.' || uid === '..' || uid.includes('/') ||
        uid.length > 128 || uid === 'all' || uids !== undefined ||
        typeof operationId !== 'string' || !/^[a-zA-Z0-9]{20}$/.test(operationId) ||
        typeof title !== 'string' || title.length > 80 ||
        typeof text !== 'string' || !text.trim() || text.trim().length > 1000) {
      throw new HttpsError('invalid-argument', 'נדרשת הודעה תקינה לנמען יחיד');
    }

    const { parseContent } = await import('./notice-content.mjs');
    let parsed;
    try { parsed = parseContent(content); }
    catch { throw new HttpsError('invalid-argument', 'תוכן הודעה לא תקין'); }
    const attachment = input == null ? null : validateFile(input);
    let target;
    try {
      target = await getAuth().getUser(uid);
    } catch (error) {
      if (error?.code === 'auth/user-not-found') throw new HttpsError('not-found', 'החשבון לא נמצא.');
      throw new HttpsError('unavailable', 'לא ניתן לבדוק את הנמען כרגע');
    }

    const db = getFirestore();
    const recipient = db.collection('approvals').doc(uid);
    const receipt = db.collection('noticeDeliveries').doc(operationId);
    const createdAt = Date.now();
    const titleText = title.trim();
    const notice = {
      id: operationId, title: titleText, text: text.trim(), createdAt, content: parsed,
      file: attachment ? { id: operationId, name: attachment.name } : null,
    };
    const created = await db.runTransaction(async tx => {
      const original = (await tx.get(receipt)).data();
      if (original) {
        if (original.recipientUid !== uid || original.adminUid !== adminUid) {
          throw new HttpsError('already-exists', 'מזהה השליחה כבר בשימוש');
        }
        return false;
      }

      // Replacing the complete notice keeps optional fields from the previous notice out.
      tx.set(recipient, { notice, noticeHistory: FieldValue.arrayUnion(notice) },
        { mergeFields: ['notice', 'noticeHistory'] });
      if (attachment) tx.create(db.collection('noticeFiles').doc(operationId), { ...attachment, createdAt });
      if (parsed.poll) tx.create(db.collection('noticePolls').doc(operationId), {
        ...parsed.poll, title: titleText, createdAt, counts: parsed.poll.options.map(() => 0),
      });
      tx.create(receipt, { recipientUid: uid, adminUid, createdAt });
      return true;
    });

    if (created) await logAction('notice:one', uid, target.email, '');
    return { sent: 1 };
  };
}

module.exports = { structuredNoticeDelivery };

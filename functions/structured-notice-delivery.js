'use strict';
const { createHash } = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { validateFile } = require('./notice-files');

const AUTH_LOOKUP_BATCH = 100;

function isRecipient(uid) {
  return typeof uid === 'string' && uid.length > 0 && uid.length <= 128 &&
    uid !== '.' && uid !== '..' && uid !== 'all' && !uid.includes('/');
}

function groupAudience(uid, uids, maxGroupInput, maxAtomicGroup) {
  if (uids === undefined) return null;
  if (uid !== undefined || !Array.isArray(uids) || !uids.length || uids.length > maxGroupInput ||
      !Array.from(uids).every(isRecipient)) {
    throw new HttpsError('invalid-argument', 'נדרשת רשימת נמענים תקינה');
  }
  const ids = [...new Set(uids)].sort();
  if (ids.length > maxAtomicGroup) {
    throw new HttpsError('invalid-argument', `אפשר לשלוח לקבוצה של עד ${maxAtomicGroup} חשבונות`);
  }
  // Compare retry scope without storing the selected group in the operation receipt.
  return { kind: 'group', ids, key: createHash('sha256').update(JSON.stringify(ids)).digest('hex') };
}

async function resolveAvailableRecipients(auth, ids, administrator, adminEmails) {
  const selected = ids.filter(uid => uid !== administrator);
  const recipients = [];
  for (let i = 0; i < selected.length; i += AUTH_LOOKUP_BATCH) {
    const chunk = selected.slice(i, i + AUTH_LOOKUP_BATCH);
    const allowed = new Set(chunk);
    try {
      const { users } = await auth.getUsers(chunk.map(uid => ({ uid })));
      for (const user of users) {
        if (user.disabled === false && !adminEmails.has(String(user.email ?? '').toLowerCase()) &&
            allowed.delete(user.uid)) recipients.push(user.uid);
      }
    } catch {
      throw new HttpsError('unavailable', 'לא ניתן לבדוק את הנמענים כרגע');
    }
  }
  return recipients;
}

async function approvedBroadcastAudience(db, max) {
  const found = await db.collection('approvals').where('status', '==', 'approved').select().limit(max + 1).get();
  if (found.docs.length > max) {
    throw new HttpsError('resource-exhausted', 'קבוצת החשבונות המאושרים גדולה מדי לשליחה אחת',
      { reason: 'broadcast-capacity', max });
  }
  return found.docs.map(doc => doc.id).filter(isRecipient);
}

async function stillApproved(tx, db, targets) {
  if (!targets.length) return targets;
  const selected = new Set(targets);
  const refs = targets.map(uid => db.collection('approvals').doc(uid));
  const snapshot = await tx.getAll(...refs, { fieldMask: ['status'] });
  return snapshot.flatMap(doc => doc.data()?.status === 'approved' && selected.delete(doc.id) ? [doc.id] : []);
}

function multiResult(original, scope, adminUid, max) {
  if (!original) return null;
  if (original.kind !== scope.kind || original.adminUid !== adminUid ||
      (scope.kind === 'group' && original.audienceKey !== scope.key)) {
    throw new HttpsError('already-exists', 'מזהה השליחה כבר בשימוש');
  }
  const requested = scope.kind === 'group' ? scope.ids.length : original.requested;
  if (!Number.isInteger(requested) || requested < 1 || requested > max ||
      !Number.isInteger(original.sent) || original.sent < 1 || original.sent > requested) {
    throw new HttpsError('failed-precondition', 'לא ניתן לאמת את תוצאת השליחה');
  }
  return { requested, sent: original.sent, skipped: requested - original.sent };
}

function structuredNoticeDelivery({ getAuth, getFirestore, FieldValue, logAction, adminEmails = [] }) {
  const protectedEmails = new Set(adminEmails.map(email => email.toLowerCase()));

  // Called only after the existing, fresh admin check in adminSendNotice.
  return async request => {
    const { uid, uids, broadcast, title = '', text, content, operationId, adminUid, file: input } = request.data;
    if (adminUid !== request.auth.uid) throw new HttpsError('permission-denied', 'החשבון התחלף');
    const { parseContent, MAX_ATOMIC_NOTICE_GROUP, MAX_NOTICE_GROUP_SELECTION } = await import('./notice-content.mjs');
    if (broadcast !== undefined && (broadcast !== true || uid !== undefined || uids !== undefined)) {
      throw new HttpsError('invalid-argument', 'שליחה לכולם דורשת בחירה נפרדת');
    }
    const scope = broadcast === true ? { kind: 'broadcast' } :
      groupAudience(uid, uids, MAX_NOTICE_GROUP_SELECTION, MAX_ATOMIC_NOTICE_GROUP);
    if ((!scope && !isRecipient(uid)) ||
        typeof operationId !== 'string' || !/^[a-zA-Z0-9]{20}$/.test(operationId) ||
        typeof title !== 'string' || title.length > 80 ||
        typeof text !== 'string' || !text.trim() || text.trim().length > 1000) {
      throw new HttpsError('invalid-argument', 'נדרשת הודעה תקינה');
    }

    let parsed;
    try { parsed = parseContent(content); }
    catch { throw new HttpsError('invalid-argument', 'תוכן הודעה לא תקין'); }
    const attachment = input == null ? null : validateFile(input);
    const db = getFirestore();
    const receipt = db.collection('noticeDeliveries').doc(operationId);
    const createdAt = Date.now();
    const titleText = title.trim();
    const notice = {
      id: operationId, title: titleText, text: text.trim(), createdAt, content: parsed,
      file: attachment ? { id: operationId, name: attachment.name } : null,
    };

    function writeDelivery(tx, targets, receiptFields) {
      const update = { notice, noticeHistory: FieldValue.arrayUnion(notice) };
      for (const target of targets) {
        const recipient = db.collection('approvals').doc(target);
        // Replace the complete notice so the previous optional fields are not merged in.
        tx.set(recipient, update, { mergeFields: ['notice', 'noticeHistory'] });
      }
      if (attachment) tx.create(db.collection('noticeFiles').doc(operationId), { ...attachment, createdAt });
      if (parsed.poll) tx.create(db.collection('noticePolls').doc(operationId), {
        ...parsed.poll, title: titleText, createdAt, counts: parsed.poll.options.map(() => 0),
      });
      tx.create(receipt, { ...receiptFields, adminUid, createdAt });
    }

    if (scope) {
      // Completed retries acknowledge the original commit without re-resolving the audience.
      const savedResult = original => multiResult(original, scope, adminUid, MAX_ATOMIC_NOTICE_GROUP);
      const prior = savedResult((await receipt.get()).data());
      if (prior) return prior;
      const ids = scope.kind === 'broadcast' ? await approvedBroadcastAudience(db, MAX_ATOMIC_NOTICE_GROUP) : scope.ids;
      const candidates = await resolveAvailableRecipients(getAuth(), ids, adminUid, protectedEmails);
      const { result, created } = await db.runTransaction(async tx => {
        const existing = savedResult((await tx.get(receipt)).data());
        if (existing) return { result: existing, created: false };
        const targets = scope.kind === 'broadcast' ? await stillApproved(tx, db, candidates) : candidates;
        if (!targets.length) throw new HttpsError('failed-precondition', 'אין נמענים זמינים',
          { reason: 'no-eligible-recipients' });
        const sent = targets.length;
        const requested = ids.length;
        const receiptFields = scope.kind === 'group' ? { kind: 'group', audienceKey: scope.key, sent } :
          { kind: 'broadcast', requested, sent };
        writeDelivery(tx, targets, receiptFields);
        return { result: { requested, sent, skipped: requested - sent }, created: true };
      });
      if (created) await logAction(scope.kind === 'group' ? 'notice:group' : 'notice:all', '', '', `${result.sent} חשבונות`);
      return result;
    }

    let target;
    try {
      target = await getAuth().getUser(uid);
    } catch (error) {
      if (error?.code === 'auth/user-not-found') throw new HttpsError('not-found', 'החשבון לא נמצא.');
      throw new HttpsError('unavailable', 'לא ניתן לבדוק את הנמען כרגע');
    }

    const created = await db.runTransaction(async tx => {
      const original = (await tx.get(receipt)).data();
      if (original) {
        if (original.recipientUid !== uid || original.adminUid !== adminUid) {
          throw new HttpsError('already-exists', 'מזהה השליחה כבר בשימוש');
        }
        return false;
      }
      writeDelivery(tx, [uid], { recipientUid: uid });
      return true;
    });

    if (created) await logAction('notice:one', uid, target.email, '');
    return { sent: 1 };
  };
}

module.exports = { structuredNoticeDelivery };

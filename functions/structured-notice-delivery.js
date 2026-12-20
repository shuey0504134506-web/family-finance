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
  return { ids, key: createHash('sha256').update(JSON.stringify(ids)).digest('hex') };
}

async function resolveGroupRecipients(auth, audience, administrator, adminEmails) {
  const selected = audience.ids.filter(uid => uid !== administrator);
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

function groupResult(original, audience, adminUid) {
  if (!original) return null;
  if (original.kind !== 'group' || original.adminUid !== adminUid || original.audienceKey !== audience.key) {
    throw new HttpsError('already-exists', 'מזהה השליחה כבר בשימוש');
  }
  if (!Number.isInteger(original.sent) || original.sent < 1 || original.sent > audience.ids.length) {
    throw new HttpsError('failed-precondition', 'לא ניתן לאמת את תוצאת השליחה');
  }
  return { requested: audience.ids.length, sent: original.sent, skipped: audience.ids.length - original.sent };
}

function structuredNoticeDelivery({ getAuth, getFirestore, FieldValue, logAction, adminEmails = [] }) {
  const protectedEmails = new Set(adminEmails.map(email => email.toLowerCase()));

  // Called only after the existing, fresh admin check in adminSendNotice.
  return async request => {
    const { uid, uids, title = '', text, content, operationId, adminUid, file: input } = request.data;
    if (adminUid !== request.auth.uid) throw new HttpsError('permission-denied', 'החשבון התחלף');
    const { parseContent, MAX_ATOMIC_NOTICE_GROUP, MAX_NOTICE_GROUP_SELECTION } = await import('./notice-content.mjs');
    const audience = groupAudience(uid, uids, MAX_NOTICE_GROUP_SELECTION, MAX_ATOMIC_NOTICE_GROUP);
    if ((!audience && !isRecipient(uid)) ||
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

    if (audience) {
      // Completed retry uses the original count even when accounts later become ineligible.
      const prior = groupResult((await receipt.get()).data(), audience, adminUid);
      if (prior) return prior;
      const targets = await resolveGroupRecipients(getAuth(), audience, adminUid, protectedEmails);
      const { result, created } = await db.runTransaction(async tx => {
        const existing = groupResult((await tx.get(receipt)).data(), audience, adminUid);
        if (existing) return { result: existing, created: false };
        if (!targets.length) throw new HttpsError('failed-precondition', 'אין נמענים זמינים בקבוצה',
          { reason: 'no-eligible-recipients' });
        const sent = targets.length;
        const requested = audience.ids.length;
        writeDelivery(tx, targets, { kind: 'group', audienceKey: audience.key, sent });
        return { result: { requested, sent, skipped: requested - sent }, created: true };
      });
      if (created) await logAction('notice:group', '', '', `${result.sent} חשבונות`);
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

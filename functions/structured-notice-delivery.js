'use strict';
const { createHash } = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { validateFile } = require('./notice-files');

const AUTH_LOOKUP_BATCH = 100;
const isOperationId = value => typeof value === 'string' && /^[a-zA-Z0-9]{20}$/.test(value);
const isAudienceKey = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

function noEligibleRecipients() {
  return new HttpsError('failed-precondition', 'אין נמענים זמינים', { reason: 'no-eligible-recipients' });
}

function isRecipient(uid) {
  return typeof uid === 'string' && uid.length > 0 && uid.length <= 128 &&
    uid !== '.' && uid !== '..' && uid !== 'all' && !uid.includes('/');
}

function groupAudience(uid, uids, maxGroupInput) {
  if (uids === undefined) return null;
  if (uid !== undefined || !Array.isArray(uids) || !uids.length || uids.length > maxGroupInput ||
      !Array.from(uids).every(isRecipient)) {
    throw new HttpsError('invalid-argument', 'נדרשת רשימת נמענים תקינה');
  }
  const ids = [...new Set(uids)].sort();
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

async function stillAvailable(tx, db, targets, requireApproved) {
  if (!targets.length) return targets;
  const selected = new Set(targets);
  const refs = targets.map(uid => db.collection('approvals').doc(uid));
  const snapshot = await tx.getAll(...refs, { fieldMask: ['status', 'deletionPending'] });
  return snapshot.flatMap(doc => {
    const data = doc.data();
    return data?.deletionPending !== true && (!requireApproved || data?.status === 'approved') && selected.delete(doc.id)
      ? [doc.id] : [];
  });
}

function multiResult(original, scope, adminUid, max) {
  if (!original) return null;
  if (original.kind !== scope.kind || original.adminUid !== adminUid || original.audienceKey !== scope.key) {
    throw new HttpsError('already-exists', 'מזהה השליחה כבר בשימוש');
  }
  const requested = scope.kind === 'group' ? scope.ids.length : original.requested;
  if (!Number.isInteger(requested) || requested < 1 || requested > max ||
      !Number.isInteger(original.sent) || original.sent < 1 || original.sent > requested) {
    throw new HttpsError('failed-precondition', 'לא ניתן לאמת את תוצאת השליחה');
  }
  return { requested, sent: original.sent, skipped: requested - original.sent };
}

function broadcastScope({ getAuth, getFirestore, adminEmails = [] }) {
  const protectedEmails = new Set(adminEmails.map(email => email.toLowerCase()));

  async function capture({ adminUid, operationId }, max) {
    const ids = (await approvedBroadcastAudience(getFirestore(), max)).sort();
    const candidates = (await resolveAvailableRecipients(getAuth(), ids, adminUid, protectedEmails)).sort();
    // A snapshot binding, not a credential: fresh administrator authorization is independent.
    const key = createHash('sha256').update(JSON.stringify(['broadcast-v1', adminUid, operationId, ids, candidates]))
      .digest('hex');
    return { ids, candidates, key };
  }

  // Called only after the same fresh admin check used to send.
  async function prepare(request) {
    const { adminUid, operationId } = request.data ?? {};
    if (adminUid !== request.auth.uid) throw new HttpsError('permission-denied', 'החשבון התחלף');
    if (!isOperationId(operationId)) throw new HttpsError('invalid-argument', 'מזהה שליחה לא תקין');
    const { MAX_NOTICE_GROUP_SELECTION } = await import('./notice-content.mjs');
    const { ids, candidates, key } = await capture({ adminUid, operationId }, MAX_NOTICE_GROUP_SELECTION);
    if (!candidates.length) throw noEligibleRecipients();
    return { requested: ids.length, eligible: candidates.length, audienceKey: key };
  }

  return { capture, prepare };
}

function structuredNoticeDelivery({ getAuth, getFirestore, FieldValue, logAction, adminEmails = [], broadcastScope }) {
  const protectedEmails = new Set(adminEmails.map(email => email.toLowerCase()));

  // Called only after the existing, fresh admin check in adminSendNotice.
  return async request => {
    const { uid, uids, broadcast, audienceKey, title = '', text, content, operationId, adminUid, file: input } = request.data;
    if (adminUid !== request.auth.uid) throw new HttpsError('permission-denied', 'החשבון התחלף');
    const { parseContent, MAX_NOTICE_GROUP_SELECTION } = await import('./notice-content.mjs');
    if (broadcast === true ? (uid !== undefined || uids !== undefined || !isAudienceKey(audienceKey)) :
      (broadcast !== undefined || audienceKey !== undefined)) {
      throw new HttpsError('invalid-argument', 'שליחה לכולם דורשת בחירה נפרדת');
    }
    const scope = broadcast === true ? { kind: 'broadcast', key: audienceKey } :
      groupAudience(uid, uids, MAX_NOTICE_GROUP_SELECTION);
    if ((!scope && !isRecipient(uid)) ||
        !isOperationId(operationId) ||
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
      const savedResult = original => multiResult(original, scope, adminUid, MAX_NOTICE_GROUP_SELECTION);
      const prior = savedResult((await receipt.get()).data());
      if (prior) return prior;
      let current;
      try {
        current = scope.kind === 'broadcast' ? await broadcastScope.capture({ adminUid, operationId }, MAX_NOTICE_GROUP_SELECTION) :
          { ids: scope.ids, candidates: await resolveAvailableRecipients(getAuth(), scope.ids, adminUid, protectedEmails) };
      } catch (error) {
        // A concurrent identical send may have committed while the directory was being checked.
        const completed = savedResult((await receipt.get()).data());
        if (completed) return completed;
        throw error;
      }
      const { ids, candidates } = current;
      const { result, created } = await db.runTransaction(async tx => {
        const existing = savedResult((await tx.get(receipt)).data());
        if (existing) return { result: existing, created: false };
        if (scope.kind === 'broadcast' && current.key !== scope.key) {
          throw new HttpsError('failed-precondition', 'קבוצת הנמענים השתנתה. נדרש אישור מחדש',
            { reason: 'broadcast-scope-changed' });
        }
        const targets = await stillAvailable(tx, db, candidates, scope.kind === 'broadcast');
        if (!targets.length) throw noEligibleRecipients();
        const sent = targets.length;
        const requested = ids.length;
        const receiptFields = scope.kind === 'group' ? { kind: 'group', audienceKey: scope.key, sent } :
          { kind: 'broadcast', audienceKey: scope.key, requested, sent };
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
      const approval = (await tx.get(db.collection('approvals').doc(uid))).data();
      if (approval?.deletionPending === true) throw noEligibleRecipients();
      writeDelivery(tx, [uid], { recipientUid: uid });
      return true;
    });

    if (created) await logAction('notice:one', uid, target.email, '');
    return { sent: 1 };
  };
}

module.exports = { structuredNoticeDelivery, broadcastScope };

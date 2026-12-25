'use strict';
const { getAuth } = require('firebase-admin/auth');
const { verifySession } = require('../current-session');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { randomInt } = require('node:crypto');
const { linesOf, linkedState, display } = require('./lines');
const { build, notice } = require('./actions');
const { fail, payments } = require('./core');
const { businesses } = require('./spaces');
const { independent, config, access, category, random, allowsBusinesses } = require('./session');
const { download } = require('./recording');
const vaultEnabled = require('../ai/vault-mode');

module.exports = function installTicket(opts) {
  return onCall(opts, async (req) => {
    await verifySession(req, getAuth);
    const uid = req.auth.uid,
      b = req.data || {};
    const { db, c, hash } = await config();
    const owner = db.doc('phoneOwners/' + hash('uid:' + uid));
    if (b.playRecording !== undefined) {
      const { playRecording: id, field } = b;
      if (
        typeof id !== 'string' ||
        !/^tel_[a-f0-9]{32}$/.test(id) ||
        !['category', 'counterparty', 'title'].includes(field) ||
        c.live !== true
      )
        fail();
      const file = await db.runTransaction(async (t) => {
        await access(t, db, uid, c.guided === false);
        const draft = (await t.get(db.doc('users/' + uid + '/notificationEvents/' + id))).data()?.phoneDraft;
        const name = draft?.recordings?.[field];
        if (typeof name !== 'string' || !/^[a-f0-9]{32}$/.test(name)) fail();
        return name;
      });
      const audio = await download(file, c.token);
      return { audio };
    }
    return db.runTransaction(async (t) => {
      const old = (await t.get(owner)).data();
      const stored = linesOf(old);
      // A direct invitation is indexed by the caller hash. An expired slot
      // may already belong to another user; never delete its replacement.
      const pendingRef = old?.pending ? db.doc('phoneCodes/' + old.pending) : null;
      const ownedLinks = new Set();
      if (b.cancel === true || b.consent === true) {
        for (const line of stored) {
          const link = (await t.get(db.doc('phoneLinks/' + line.number))).data();
          if (link?.uid === uid && link.epoch === old.epoch) ownedLinks.add(line.number);
        }
      }
      let ownsPending = false;
      if (pendingRef) {
        const invite = (await t.get(pendingRef)).data();
        ownsPending = invite?.uid === uid && invite.directId === old.directId;
      }
      if (b.cancel === true) {
        // Old clients can only see the primary number. Never remove hidden siblings.
        const target =
          b.lineId === undefined ? stored[0] : stored.find((line) => display(line, uid, hash).id === b.lineId);
        if (b.lineId !== undefined && !target) fail();
        if (target && ownedLinks.has(target.number)) t.delete(db.doc('phoneLinks/' + target.number));
        if (ownsPending) t.delete(pendingRef);
        const keep = stored.filter((line) => line !== target);
        if (keep.length) t.set(owner, linkedState(keep, old.epoch, old.defaults || {}));
        else {
          t.delete(owner);
          t.delete(db.doc('phoneInquiryPins/' + hash(uid)));
          t.delete(db.doc('phoneInquiryAttempts/' + hash(uid)));
        }
        t.delete(db.doc('phoneSessions/' + hash(uid)));
        return { cancelled: true };
      }
      if (b.cancelCode === true) {
        if (old?.pending) {
          if (ownsPending) t.delete(pendingRef);
          if (stored.length) t.set(owner, linkedState(stored, old.epoch, old.defaults || {}));
          else t.delete(owner);
        }
        return { cancelled: true };
      }
      if (b.resolve) {
        await access(t, db, uid, c.guided === false);
        if (!/^tel_[a-f0-9]{32}$/.test(b.resolve) || c.live !== true) fail();
        const base = 'users/' + uid + '/',
          ref = db.doc(base + 'notificationEvents/' + b.resolve);
        const n = (await t.get(ref)).data();
        if (!n?.phoneDraft) fail();
        if (b.discard !== true) {
          const businessId = n.phoneDraft.businessId;
          if (businessId && !(await businesses(t, db, uid)).some((item) => item.id === businessId)) fail();
          const d = { ...b, kind: b.kind || n.phoneDraft.kind || 'expense', date: n.phoneDraft.date };
          const cat = d.categoryId ? await category(t, db, uid, d.categoryId, businessId) : null;
          const row = build(d, cat, b.resolve, Date.now(), businessId);
          if (!row) fail();
          const { collection, event } = notice(d.kind, row, Date.now());
          t.create(db.doc(base + collection + '/' + b.resolve), row);
          t.set(ref, event);
        } else t.delete(ref);
        return { resolved: true };
      }
      const guidedMode = c.guided !== false;
      const speech = await access(t, db, uid, guidedMode ? 'optional' : true);
      const valid = old && ((guidedMode && independent(old)) || (speech !== null && old.epoch === speech));
      const epoch = valid ? old.epoch : guidedMode ? 'phone:' + random() : speech;
      const transcription = vaultEnabled && speech !== null;
      if (b.businessAccess !== undefined) {
        if (typeof b.businessAccess !== 'boolean' || old?.epoch !== epoch || c.guided === false) fail();
        const line = stored.find((item) => display(item, uid, hash).id === b.lineId);
        if (!line) fail();
        const ref = db.doc('phoneLinks/' + line.number);
        const link = (await t.get(ref)).data();
        if (link?.uid !== uid || link.epoch !== epoch) fail();
        line.businessAccess = b.businessAccess;
        t.set(ref, { ...link, businessAccess: b.businessAccess, version: random() });
        t.set(owner, { ...old, lines: stored });
        return { updated: true };
      }
      const defaults = old?.defaults || {};
      const direct = b.addNumber !== undefined;
      let number, slot;
      if (direct) {
        if (
          b.consent !== true ||
          b.additional !== true ||
          b.status ||
          typeof b.addNumber !== 'string' ||
          !/^0(?:[57]\d{8}|[23489]\d{7})$/.test(b.addNumber) ||
          b.addNumber === c.did
        )
          fail();
        number = hash('number:' + b.addNumber);
        slot = hash('invite:' + number);
        const link = (await t.get(db.doc('phoneLinks/' + number))).data();
        const current = (await t.get(db.doc('phoneCodes/' + slot))).data();
        if (
          (link && (link.uid !== uid || link.epoch === epoch)) ||
          (current?.until > Date.now() && current.uid !== uid)
        )
          throw new HttpsError('failed-precondition', 'Number unavailable');
      }
      if (b.defaults) {
        for (const type of ['expense', 'income']) {
          if (!Object.hasOwn(b.defaults, type) || (b.seed === true && Object.hasOwn(defaults, type))) continue;
          const value = b.defaults[type];
          if (value === '') {
            delete defaults[type];
            continue;
          }
          if (
            typeof value !== 'string' ||
            !Object.hasOwn(payments, value) ||
            (type === 'income' && !['cash', 'transfer', 'check'].includes(value))
          )
            fail();
          defaults[type] = value;
        }
        if (!direct && ((old?.linked && old.epoch === epoch) || old?.pending)) t.set(owner, { ...old, defaults });
      }
      const lines = old?.epoch === epoch ? stored : [];
      const waiting = ownsPending && old.epoch === epoch && old.until > Date.now();
      const info = {
        directSupported: true,
        directLast: waiting && old.directId ? old.directLast : '',
        businessDefault: false,
        linked: lines.length > 0,
        last: lines[0]?.last || '',
        did: c.did,
        lines: lines.map((line) => ({ ...display(line, uid, hash), businessAccess: allowsBusinesses(line) })),
        guided: c.guided !== false,
        transcription,
        dry: c.live !== true,
        pending: waiting,
        until: old?.until || 0,
      };
      if (b.status) return info;
      if (b.consent !== true) fail();
      if (lines.length && b.additional !== true) return info;
      if (old?.epoch !== epoch)
        for (const line of stored) if (ownedLinks.has(line.number)) t.delete(db.doc('phoneLinks/' + line.number));
      if (old?.issued > Date.now() - 10000) throw new HttpsError('resource-exhausted', 'Please wait');
      const until = Date.now() + 300000;
      if (direct) {
        const directId = random(),
          directLast = b.addNumber.slice(-4);
        if (ownsPending && old.pending !== slot) t.delete(pendingRef);
        t.set(db.doc('phoneCodes/' + slot), {
          uid,
          epoch,
          speechEpoch: transcription ? speech : null,
          directId,
          until,
          expiresAt: new Date(until),
        });
        t.set(owner, {
          ...linkedState(lines, epoch, defaults),
          pending: slot,
          until,
          issued: Date.now(),
          directId,
          directLast,
        });
        return { ...info, pending: true, directLast, until };
      }
      const pin = String(randomInt(1000000000, 10000000000));
      const pending = hash('code:' + pin);
      if (ownsPending) t.delete(pendingRef);
      t.create(db.doc('phoneCodes/' + pending), {
        uid,
        epoch,
        speechEpoch: transcription ? speech : null,
        until,
        expiresAt: new Date(until),
      });
      t.set(owner, { ...linkedState(lines, epoch, defaults), pending, until, issued: Date.now() });
      return { ...info, directLast: '', pending: true, pin, until, dry: c.live !== true };
    });
  });
};

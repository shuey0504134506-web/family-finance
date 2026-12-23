'use strict';
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { randomBytes, createHmac } = require('node:crypto');
const { fail } = require('./core');
const { matchesCategory } = require('./spaces');
const { requirePhoneIdentity } = require('./authorization');
const vaultEnabled = require('../ai/vault-mode');

// Household access is the default; access to businesses requires per-line approval.
const allowsBusinesses = (line) => line.businessAccess === true;
const digits = (x) => typeof x === 'string' && /^0[2-9]\d{7,8}$/.test(x);
const catOK = (c) => c?.scope === 'household' && c.active === true && ['income', 'expense'].includes(c.type);
const random = () => randomBytes(16).toString('hex');
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem' }).format(new Date());
async function config() {
  const db = getFirestore(),
    c = (await db.doc('phoneConfig/paired').get()).data();
  if (!c?.initialized || !c.token || !digits(c.did) || !/^[a-f0-9]{64}$/.test(c.hook)) fail();
  const hash = (x) => createHmac('sha256', c.hook).update(x).digest('hex');
  return { db, c, hash };
}
async function access(t, db, uid, ai = true) {
  const get = (p) => t.get(db.doc(p)).then((d) => d.data());
  // Revalidate the account and grants on each transaction attempt.
  const refs = [db.doc('approvals/' + uid)];
  if (ai) refs.push(db.doc('aiAccess/' + uid));
  const [[approval,permission]]=await Promise.all([t.getAll(...refs),requirePhoneIdentity(getAuth(),uid)]);
  const a=approval.data();
  if (
    !a ||
    (a.status !== 'approved' &&
      !(a.status === 'pending' && (await get('config/approval'))?.required !== true)) ||
    (a.payment && !(a.payment.dueAt > Date.now()))
  )
    fail();
  // Older clients can remove Auth without removing approvals.
  if (!ai) return;
  const grant = permission.data();
  if (grant?.actionsEnabled !== true) fail();
  if (grant.personal === true) {
    if (!grant.providers?.includes('groq')) fail();
  } else {
    // Session-only deployments cannot store a key. Honor BOTH existing
    // permissions and the original revocation epoch, only for guided IVR.
    if (
      vaultEnabled ||
      (await get('phoneConfig/paired'))?.guided === false ||
      (await get('aiConfig/main'))?.actionsEnabled !== true
    )
      fail();
  }
  return grant.actionsAt || 0;
}
async function category(t, db, uid, id, businessId) {
  if (typeof id !== 'string' || !id || id.length > 120 || id.includes('/')) fail();
  const cat = (await t.get(db.doc('users/' + uid + '/categories/' + id))).data();
  return matchesCategory(cat, businessId) && cat.active === true && ['expense', 'income'].includes(cat.type)
    ? { ...cat, id }
    : null;
}

module.exports = { config, access, category, digits, random, today, catOK, allowsBusinesses };

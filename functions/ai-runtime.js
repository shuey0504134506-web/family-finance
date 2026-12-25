'use strict';
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { dayKey, checkApproval } = require('./access');

const vaultEnabled = require('./ai/vault-mode');
const secrets = vaultEnabled ? ['AI_VAULT_KEY'] : [];
const { createProviderMeter } = require('./ai/meter');

const providerMeter = () => createProviderMeter(getFirestore(), FieldValue.increment, dayKey);
const usageTokens = (usage = {}) =>
  Number(usage.totalTokenCount ?? usage.total_tokens) ||
  (Number(usage.promptTokenCount ?? usage.prompt_tokens) || 0) +
    (Number(usage.candidatesTokenCount ?? usage.completion_tokens) || 0) +
    (Number(usage.thoughtsTokenCount) || 0);

/** לוקח בקשה אחת מהמכסה היומית של המשתמש. זורק resource-exhausted אם המכסה נגמרה. */
async function takeAiQuota(uid, cfg, db = getFirestore()) {
  const today = dayKey(Date.now());
  const uRef = db.collection('aiUsage').doc(uid);
  return db.runTransaction(async (tx) => {
    await checkApproval(uid, db, tx);
    const u = await tx.get(uRef);
    const used = u.exists && u.data().day === today ? Number(u.data().count) || 0 : 0;
    if (used >= cfg.perUserDaily) {
      throw new HttpsError(
        'resource-exhausted',
        `הגעת למכסה היומית (${cfg.perUserDaily} שאלות). אפשר להמשיך מחר.`,
      );
    }

    const now = Date.now();
    const ym = today.slice(0, 7);
    const inc = FieldValue.increment(1);
    // מונים לחיוב והאחראיות: שאלות החודש, סך הכול, וטוקנים (נוספים אחרי התשובה)
    tx.set(
      uRef,
      { day: today, count: used + 1, updatedAt: now, total: inc, months: { [ym]: inc } },
      { merge: true },
    );
    return { remaining: cfg.perUserDaily - used - 1 };
  });
}


// Provider costs remain aggregate even if an account was deleted while a
// request was in flight. Never recreate its personal usage record.
async function recordAccountTokens(db, uid, tokens) {
  if (!(tokens > 0) || !Number.isFinite(tokens)) return;
  const ym = dayKey(Date.now()).slice(0, 7);
  const add = FieldValue.increment(tokens);
  await db.runTransaction(async tx => {
    let active = false;
    try {
      await checkApproval(uid, db, tx);
      active = true;
    } catch (error) {
      if (error?.code !== 'permission-denied') throw error;
    }
    if (active) tx.set(db.collection('aiUsage').doc(uid), { tokens: { [ym]: add } }, { merge: true });
    tx.set(db.collection('aiUsage').doc('_global'), { tokens: { [ym]: add } }, { merge: true });
  });
}

const cleanText = (value, max) =>
  typeof value === 'string'
    ? value
        .replace(/\u0000/g, '')
        .trim()
        .slice(0, max)
    : '';

module.exports = { vaultEnabled, secrets, providerMeter, usageTokens, takeAiQuota, recordAccountTokens, cleanText };

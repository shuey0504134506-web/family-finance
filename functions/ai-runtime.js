'use strict';
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { dayKey } = require('./access');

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
async function takeAiQuota(uid, cfg) {
  const db = getFirestore();
  const today = dayKey(Date.now());
  const uRef = db.collection('aiUsage').doc(uid);
  return db.runTransaction(async (tx) => {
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

const cleanText = (value, max) =>
  typeof value === 'string'
    ? value
        .replace(/\u0000/g, '')
        .trim()
        .slice(0, max)
    : '';

module.exports = { vaultEnabled, secrets, providerMeter, usageTokens, takeAiQuota, cleanText };

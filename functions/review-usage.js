'use strict';
const { getFirestore } = require('firebase-admin/firestore');
const { checkApproval } = require('./access');
const { recordAccountTokens } = require('./ai-runtime');
/** שגיאת המודל האחרונה, לאבחון במסך הניהול (בלי תוכן הנתונים). */
async function saveAiLast(last, db = getFirestore()) {
  const ref = db.collection('aiUsage').doc('_global');
  try {
    await db.runTransaction(async tx => {
      await checkApproval(last.uid, db, tx);
      // Replace the entire diagnostic field, including any older UID and error.
      tx.set(ref, { last }, { mergeFields: ['last'] });
    });
  } catch {
    // Diagnostics are auxiliary; never resurrect a deleted user's UID.
  }
}

async function recordAiError(uid, model, message) {
  console.error('aiAsk error', model, message);
  await saveAiLast({ at: Date.now(), uid, model, error: String(message).slice(0, 400) });
}

async function recordReviewUsage({ db, uid, usedModel, finishReason, lastUsage, startedMs, answerChars }) {
  // צריכת טוקנים לפי משתמש וחודש, כדי שאפשר יהיה לדעת מי גרם לעלות
  try {
    const usage = (await Promise.resolve(lastUsage)) ?? {};
    const tokens =
      (Number(usage.promptTokenCount) || 0) +
      (Number(usage.candidatesTokenCount) || 0) +
      (Number(usage.thoughtsTokenCount) || 0);
    // אבחון השאלה האחרונה (מוצג במסך הניהול): למה תשובה קצרה, האם נחתכה, כמה חשב
    const metrics = {
      at: Date.now(),
      model: usedModel,
      finish: finishReason,
      promptTokens: Number(usage.promptTokenCount) || 0,
      thoughtTokens: Number(usage.thoughtsTokenCount) || 0,
      outputTokens: Number(usage.candidatesTokenCount) || 0,
      answerChars,
      ms: Date.now() - startedMs,
    };
    console.log('aiAsk', JSON.stringify(metrics));
    await saveAiLast({ ...metrics, uid }, db);
    await recordAccountTokens(db, uid, tokens);
  } catch {
    // המונה הוא עזר בלבד
  }
}
module.exports = { recordReviewUsage, recordAiError };

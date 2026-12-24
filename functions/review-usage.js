'use strict';
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { dayKey } = require('./access');
/** שגיאת המודל האחרונה, לאבחון במסך הניהול (בלי תוכן הנתונים). */
async function saveAiLast(last) {
  const ref = getFirestore().collection('aiUsage').doc('_global');
  try {
    // update מחליף את כל השדה (set עם merge היה משאיר שדות ישנים, למשל שגיאה קודמת)
    await ref.update({ last });
  } catch {
    try {
      await ref.set({ last }, { merge: true });
    } catch {
      // האבחון הוא עזר בלבד
    }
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
    await saveAiLast({ ...metrics, uid });
    if (tokens > 0) {
      const ym = dayKey(Date.now()).slice(0, 7);
      const add = FieldValue.increment(tokens);
      await Promise.all([
        db
          .collection('aiUsage')
          .doc(uid)
          .set({ tokens: { [ym]: add } }, { merge: true }),
        db
          .collection('aiUsage')
          .doc('_global')
          .set({ tokens: { [ym]: add } }, { merge: true }),
      ]);
    }
  } catch {
    // המונה הוא עזר בלבד
  }
}
module.exports = { recordReviewUsage, recordAiError };

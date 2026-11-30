'use strict';

function createProviderMeter(db, increment, dayKey) {
  function refs(provider, now) {
    const day = dayKey(now);
    return [
      db.collection('aiProviderDays').doc(provider + '_' + day),
      db.collection('aiProviderMonths').doc(provider + '_' + day.slice(0, 7)),
    ];
  }

  async function run(candidate, send) {
    const [day, month] = refs(candidate.provider, Date.now());
    const allowed = await db.runTransaction(async (tx) => {
      const limits = [[await tx.get(day), candidate.dailyLimit], [await tx.get(month), candidate.monthlyLimit]];
      if (limits.some(([snap, limit]) => limit != null && (snap.data()?.requests ?? 0) >= limit)) return false;
      for (const [snap] of limits) tx.set(snap.ref, { requests: increment(1) }, { merge: true });
      return true;
    });
    if (!allowed) return null;

    const startedAt = Date.now();
    const report = async (ok, tokens, status, reported = {}) => {
      const values = { [ok ? 'successes' : 'failures']: increment(1), lastStatus: status, lastAt: Date.now() };
      if (Number.isSafeInteger(tokens) && tokens > 0) values.tokens = increment(tokens);
      const actual = {};
      for (const field of ['inputTokens', 'outputTokens', 'cachedTokens']) {
        if (Number.isSafeInteger(reported[field]) && reported[field] >= 0) actual[field] = increment(reported[field]);
      }
      Object.assign(values, actual);
      values.completed = increment(1);
      values.totalMs = increment(Date.now() - startedAt);
      if (candidate.model) {
        values.models = { [candidate.model]: {
          [ok ? 'successes' : 'failures']: increment(1),
          completed: values.completed,
          ...(values.tokens ? { tokens: values.tokens } : {}),
          ...actual,
        } };
      }
      const batch = db.batch();
      for (const ref of [day, month]) batch.set(ref, values, { merge: true });
      await batch.commit().catch(() => console.warn('AI provider metrics write failed'));
    };
    try {
      return { result: await send(), report };
    } catch (error) {
      await report(false, 0, 'network');
      throw error;
    }
  }

  async function read(provider) {
    const [day, month] = await db.getAll(...refs(provider, Date.now()));
    return { day: day.data() ?? {}, month: month.data() ?? {} };
  }
  return { run, read };
}

module.exports = { createProviderMeter };

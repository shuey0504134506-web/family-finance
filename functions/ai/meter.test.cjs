'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createProviderMeter } = require('./meter');

test('enforces daily and monthly reservations and records attempts and provider tokens', async () => {
  const docs = new Map();
  const snapshot = (ref) => ({ ref, data: () => docs.get(ref) });
  const writes = () => {
    const pending = [];
    return {
      set(ref, values) { pending.push([ref, values]); },
      async commit() {
        for (const [ref, values] of pending) {
          const current = { ...docs.get(ref) };
          for (const [field, value] of Object.entries(values)) {
            current[field] = typeof value === 'object' ? (current[field] ?? 0) + value.increment : value;
          }
          docs.set(ref, current);
        }
      },
    };
  };
  const db = {
    collection: (path) => ({ doc: (id) => path + '/' + id }),
    batch: writes,
    getAll: async (...refs) => refs.map(snapshot),
    async runTransaction(callback) {
      const batch = writes();
      const answer = await callback({ get: async (ref) => snapshot(ref), set: batch.set });
      await batch.commit();
      return answer;
    },
  };
  let date = '2026-11-30';
  const meter = createProviderMeter(db, (increment) => ({ increment }), () => date);
  const candidate = { provider: 'groq', dailyLimit: 2, monthlyLimit: 3 };
  const attempt = await meter.run(candidate, async () => 'answer');
  await attempt.report(true, 27, 200);
  await assert.rejects(meter.run(candidate, async () => { throw new Error('network'); }));
  assert.equal(await meter.run(candidate, () => assert.fail('daily limit must prevent outbound request')), null);
  const usage = await meter.read('groq');
  assert.deepEqual([usage.day.requests, usage.day.successes, usage.day.failures, usage.day.tokens], [2, 1, 1, 27]);
  assert.equal(await meter.run({ ...candidate, dailyLimit: null, monthlyLimit: 2 }, () => assert.fail('monthly limit must prevent outbound request')), null);
  date = '2026-12-01';
  assert.equal((await meter.read('groq')).month.requests, undefined);
  assert.ok(await meter.run(candidate, async () => 'next month'));
});

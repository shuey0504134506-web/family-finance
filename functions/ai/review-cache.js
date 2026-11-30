'use strict';
const { createHash } = require('node:crypto');

function createReviewCache({ limit = 128, ttlMs = 120000, now = Date.now } = {}) {
  const entries = new Map();
  return {
    key: (uid, state) => createHash('sha256').update(JSON.stringify([uid, state])).digest('hex'),
    get(key) {
      const entry = entries.get(key);
      if (entry && entry.until > now()) return entry.value;
      entries.delete(key);
      return null;
    },
    set(key, value) {
      entries.delete(key);
      entries.set(key, { value, until: now() + ttlMs });
      if (entries.size > limit) entries.delete(entries.keys().next().value);
    },
  };
}
module.exports = { createReviewCache };

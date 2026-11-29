'use strict';

// Sequential retries only: never race paid or free providers against each other.
function responseBudget(deep, now = Date.now()) {
  return { deadline: now + (deep ? 95000 : 25000), firstAnswerMs: deep ? 28000 : 10000, maxAttempts: 5 };
}
function attemptBudget(budget, now = Date.now()) {
  const controller = new AbortController();
  const remaining = Math.max(1, budget.deadline - now);
  const first = setTimeout(() => controller.abort(), Math.min(remaining, budget.firstAnswerMs));
  const total = setTimeout(() => controller.abort(), remaining);
  return { signal: controller.signal, answered: () => clearTimeout(first), close: () => { clearTimeout(first); clearTimeout(total); controller.abort(); } };
}
module.exports = { responseBudget, attemptBudget };

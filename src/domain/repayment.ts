import { addMonths, isValidIsoDate } from './dates';
import { MAX_TRANSACTION_AGOROT, parseShekelsToAgorot } from './money';
import type { Debt } from './debt';

export type Instalment = { date: string; principal: number; interest: number };
export function validSchedule(rows: unknown, amount: unknown): rows is Instalment[] {
  return (
    Array.isArray(rows) &&
    rows.length > 0 &&
    rows.length <= 500 &&
    rows.every(
      (r, i) =>
        r &&
        typeof r.date === 'string' &&
        isValidIsoDate(r.date) &&
        (!i || rows[i - 1].date < r.date) &&
        [r.principal, r.interest].every((x) => Number.isSafeInteger(x) && x >= 0 && x <= MAX_TRANSACTION_AGOROT) &&
        r.principal > 0,
    ) &&
    rows.at(-1).principal > 0 &&
    rows.reduce((n, r) => n + r.principal, 0) === amount
  );
}
function iso(raw: string) {
  const parts = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(raw.trim());
  return parts ? parts[3] + '-' + parts[2].padStart(2, '0') + '-' + parts[1].padStart(2, '0') : raw.trim();
}
export function parseSchedule(grid: string[][], amount: number) {
  for (const [i, row] of grid.slice(0, 25).entries()) {
    const fields = row.map((s) =>
      s
        .trim()
        .toLowerCase()
        .replace(/["״׳']/g, ''),
    );
    const date = fields.findIndex((s) => /^(תאריך|מועד פירעון|מועד פרעון|מועד תשלום|date|payment date)/.test(s));
    const principal = fields.findIndex((s) => /^(קרן|החזר קרן|תשלום קרן|עח קרן|principal)$/.test(s));
    const interest = fields.findIndex((s) => /^(ריבית|תשלום ריבית|החזר ריבית|interest)$/.test(s));
    const total = fields.findIndex((s) => /^(סהכ|סהכ לתשלום|סהכ תשלום|total|payment)$/.test(s));
    if (date < 0 || principal < 0 || interest < 0) continue;
    const rows = grid
      .slice(i + 1)
      .filter((r) => r.some((s) => s.trim()))
      .map((r) => {
        const p = parseShekelsToAgorot(r[principal] ?? ''),
          j = parseShekelsToAgorot(r[interest] ?? '');
        if (p === null || j === null || (total >= 0 && parseShekelsToAgorot(r[total] ?? '') !== p + j))
          throw Error();
        return { date: iso(r[date] ?? ''), principal: p, interest: j };
      });
    if (validSchedule(rows, amount)) return rows;
    break;
  }
  throw Error('invalid schedule');
}
export function dueRows(d: Debt, today: string) {
  if (!validSchedule(d.schedule, d.amountAgorot) || d.direction !== 'owe') return [];
  const paid = new Set(d.payments.map((p) => p.id));
  if (d.payments.some((p) => !p.id.startsWith('plan-'))) return [];
  return d.schedule.filter((r) => r.date <= today && !paid.has('plan-' + r.date));
}

export function repaymentProgress(debt: Debt, balance: number, today: string) {
  const plan = validSchedule(debt.schedule, debt.amountAgorot) ? debt.schedule : [];
  const posted = new Set(debt.payments.map((p) => p.id));
  const paidInterest = plan.reduce((sum, r) => sum + (posted.has('plan-' + r.date) ? r.interest : 0), 0);
  const future = balance > 0 ? plan.filter((r) => !posted.has('plan-' + r.date)) : [];
  const next = addMonths(today.slice(0, 7), 1);
  const nextDue = future.filter((r) => r.date.startsWith(next)).reduce((n, r) => n + r.principal + r.interest, 0);
  const total = debt.amountAgorot + paidInterest + future.reduce((n, r) => n + r.interest, 0);
  return { plan, paidInterest, future, nextDue, total };
}

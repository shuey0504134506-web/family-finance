import { expect, it } from 'vitest';
import { forecastCashFlow, forecastTotals } from './cashForecast';
import { orderFromTransaction } from './standingOrder';
import type { Transaction } from './types';

function tx(date: string, options: Partial<Transaction> = {}): Transaction {
  return {
    id: date, type: 'expense', date, yearMonth: date.slice(0, 7), year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)),
    counterparty: 'חשמל', categoryId: 'bills', categoryName: 'חשבונות', amountAgorot: 30000,
    paymentMethod: 'direct', note: '', titheStatus: 'exempt', isTithePayment: false, createdAt: 0, updatedAt: 0,
    ...options,
  };
}

it('forecasts a bimonthly bill using the average amount of each bill', () => {
  const history = [tx('2026-07-20'), tx('2026-09-19', { amountAgorot: 27000 }), tx('2026-11-21', { amountAgorot: 33000 })];
  expect(forecastCashFlow(history, [], '2026-12-10')).toEqual([]);
  expect(forecastCashFlow(history, [], '2027-01-10')).toMatchObject([
    { date: '2027-01-20', amountAgorot: 30000, interval: 2, source: 'pattern' },
  ]);
  expect(forecastCashFlow([...history, tx('2027-01-20')], [], '2027-01-10')).toMatchObject([
    { date: '2027-01-20', source: 'entered' },
  ]);
});

it('deduplicates registered standing orders and keeps currencies separate', () => {
  const order = orderFromTransaction(tx('2026-11-20'), 'household', { id: 'order1', today: '2026-12-01', now: 0 });
  const recorded = tx('2026-12-20', { standingOrderId: 'order1' });
  const income = tx('2026-12-24', { type: 'income', currency: 'USD', amountAgorot: 20000 });
  expect(forecastCashFlow([recorded, recorded, income], [order], '2026-12-01')).toHaveLength(2);
  expect([...forecastTotals(forecastCashFlow([income], [order], '2026-12-01'))]).toEqual([
    ['ILS', { income: 0, expense: 30000 }], ['USD', { income: 20000, expense: 0 }],
  ]);
  expect(forecastCashFlow([], [{ ...order, lastDueMonth: '2026-11' }], '2026-12-01')).toEqual([]);
});

it('estimates only the remaining days by category and deducts future entries already planned', () => {
  const history = [
    tx('2026-07-01'),
    ...[8, 9, 10, 11].flatMap((month, index) => [
      tx(`2026-${String(month).padStart(2, '0')}-20`, { counterparty: `חנות ${index}`, amountAgorot: 12000 }),
      tx(`2026-${String(month).padStart(2, '0')}-02`, { counterparty: 'קנייה מוקדמת', amountAgorot: 99000 }),
    ]),
  ];
  const known = tx('2026-12-20', { counterparty: 'חנות נוספת', amountAgorot: 2000 });
  const result = forecastCashFlow([...history, known], [], '2026-12-10');
  expect(result).toMatchObject([{ amountAgorot: 2000, source: 'entered' }, { amountAgorot: 10000, source: 'category' }]);
  expect(forecastCashFlow(history, [], '2026-12-31').some(t => t.source === 'category')).toBe(false);
});

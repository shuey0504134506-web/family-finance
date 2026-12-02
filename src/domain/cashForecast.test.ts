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

it('removes an estimate when its posting window passes, or when it is recorded before then', () => {
  const history = [tx('2026-08-20'), tx('2026-09-20'), tx('2026-10-20'), tx('2026-11-20')];
  expect(forecastCashFlow(history, [], '2026-12-22')).toMatchObject([{ date: '2026-12-20' }]);
  expect(forecastCashFlow(history, [], '2026-12-24')).toEqual([]);
  expect(forecastCashFlow([...history, tx('2026-12-19')], [], '2026-12-22')).toEqual([]);
  const order = orderFromTransaction(tx('2026-11-20'), 'household', { id: 'o1', today: '2026-12-01', now: 0 });
  expect(forecastCashFlow([], [order], '2026-12-24')).toEqual([]);
});

it('matches a weekly posted charge only to the nearest occurrence', () => {
  const history = ['2026-11-04', '2026-11-11', '2026-11-18', '2026-11-25'].map(date => tx(date));
  const actual = tx('2026-12-02');
  const result = forecastCashFlow([...history, actual], [], '2026-12-03');
  expect(result.map(r => r.date)).toEqual(['2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']);
  expect(result.every(r => r.intervalDays === 7)).toBe(true);
});

it('predicts fortnightly dates and stops a finished installment series', () => {
  const history = ['2026-10-14', '2026-10-28', '2026-11-11', '2026-11-25'].map(date => tx(date));
  expect(forecastCashFlow(history, [], '2026-12-05').map(r => r.date)).toEqual(['2026-12-09', '2026-12-23']);
  const installment = (date: string, i: number) => tx(date, { note: `תשלום ${i} מתוך 3` });
  const firstTwo = [installment('2026-10-20', 1), installment('2026-11-20', 2)];
  expect(forecastCashFlow(firstTwo, [], '2026-12-05')).toMatchObject([{ date: '2026-12-20' }]);
  expect(forecastCashFlow([...firstTwo, installment('2026-12-20', 3)], [], '2027-01-05')).toEqual([]);
});

it('projects Hebrew holiday expenses in the right civil month', () => {
  const history = ['2024-04-19', '2025-04-09', '2026-03-29'].map(date => tx(date, { categoryName: 'קניות לפסח' }));
  const entries = forecastCashFlow(history, [], '2027-04-01');
  expect(entries).toMatchObject([{ source: 'pattern', date: '2027-04-18' }]);
  expect(forecastCashFlow(history, [], '2027-04-23')).toEqual([]);
});

it('learns a business-day shift, seasonal categories, and a consistent price trend', () => {
  const shifted = ['2026-05-10', '2026-06-10', '2026-07-09', '2026-08-10', '2026-09-10'].map(date => tx(date));
  expect(forecastCashFlow(shifted, [], '2026-10-01')).toMatchObject([{ date: '2026-10-08' }]);
  const trend = [8, 9, 10, 11].map((m, i) => tx(`2026-${String(m).padStart(2, '0')}-20`, { amountAgorot: 20000 + i * 2000 }));
  expect(forecastCashFlow(trend, [], '2026-12-01')).toMatchObject([{ amountAgorot: 28000 }]);
  const seasonal = [
    tx('2023-11-20'),
    tx('2024-12-20', { counterparty: 'חנות אחת' }),
    tx('2025-12-19', { counterparty: 'חנות אחרת' }),
  ];
  expect(forecastCashFlow(seasonal, [], '2026-12-10')).toMatchObject([{ source: 'category', amountAgorot: 30000 }]);
});

it('matches a predicted refund to a real credit and expires it when it is missed', () => {
  const refunds = [
    ['2026-07-04', '2026-07-07'],
    ['2026-09-12', '2026-09-15'],
    ['2026-11-20', '2026-11-23'],
  ].flatMap(([debit, credit]) => [tx(debit), tx(credit, { type: 'income', amountAgorot: 15000 })]);
  const actualDebit = tx('2026-12-08');
  const result = forecastCashFlow([...refunds, actualDebit], [], '2026-12-09');
  expect(result.filter(t => t.type === 'income')).toMatchObject([{ amountAgorot: 15000, date: '2026-12-11' }]);
  expect(forecastCashFlow([...refunds, actualDebit, tx('2026-12-11', { type: 'income', amountAgorot: 15000 })], [], '2026-12-12').filter(t => t.type === 'income')).toEqual([]);
  expect(forecastCashFlow([...refunds, actualDebit], [], '2026-12-15').filter(t => t.type === 'income')).toEqual([]);
});

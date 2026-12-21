import { expect, it } from 'vitest';
import { spaceBalance } from './spaceBalance';

const rows = [
  {date: '2026-09-15', type: 'expense', amountAgorot: 450},
  {date: '2026-11-03', type: 'income', amountAgorot: 300, businessId: 'shop'},
] as const;
const home = [{date: '2026-12-14', type: 'expense', amountAgorot: 100}] as const;

it('applies transfer rules separately to the legacy business and a second business', () => {
  expect(spaceBalance(rows, home, null, ['main','shop'], 'positive-only')).toEqual({balanceAgorot:200, since:'2026-09-15'});
  expect(spaceBalance(rows, home, null, ['main','shop'], 'allow-negative')?.balanceAgorot).toBe(-250);
  expect(spaceBalance(rows, home, null, ['shop'], 'allow-negative')).toEqual({balanceAgorot:200, since:'2026-11-03'});
  expect(spaceBalance(rows, home, 'main', [], 'positive-only')?.balanceAgorot).toBe(-450);
  expect(spaceBalance(rows, home, 'shop', [], 'allow-negative')?.balanceAgorot).toBe(300);
});

it('distinguishes an empty history from a recorded zero balance', () => {
  expect(spaceBalance(rows, [], null, ['main'], 'positive-only')).toBeNull();
  expect(spaceBalance(rows, home, 'other', [], 'allow-negative')).toBeNull();
  expect(spaceBalance([], [...home, {...home[0], type:'income'}], null, [], 'allow-negative')?.balanceAgorot).toBe(0);
});

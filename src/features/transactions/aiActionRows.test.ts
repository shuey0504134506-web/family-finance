import { describe, expect, it } from 'vitest';
import { buildActionWrite, validActionRow, type Row } from '../../domain/aiActionRows';
import { businessSpace } from '../../domain/spaces';
import { GOODS_CATEGORY, GOODS_AGOROT } from '../../domain/debt';
import type { Category } from '../../domain/types';

const space = businessSpace('test');
const categories: Category[] = [
  {
    id: 'cat',
    name: 'Food',
    scope: 'business',
    businessId: 'test',
    type: 'expense',
    active: true,
    isDefault: false,
    sortOrder: 0,
    createdAt: 1,
    updatedAt: 1,
  },
];
const payments = [
  { type: 'expense' as const, key: 'cash' },
  { type: 'expense' as const, key: 'other:custom' },
];
const base: Row = {
  id: 'row',
  createdAt: 2,
  kind: 'transaction',
  type: 'expense',
  amountText: '12.50',
  date: '2026-12-10',
  currency: 'ILS',
  counterparty: ' test ',
  note: ' note ',
  categoryId: 'cat',
  payment: 'cash',
  title: ' title ',
  remind: 'none',
  remindDate: '',
  direction: 'owe',
  dueDate: '',
  debtCategory: 'other',
  titheStatus: 'liable',
  isTithePayment: false,
};
const build = (row: Row) => buildActionWrite(row, space, categories, 3, '2026-12-11');
const valid = (row: Row) => validActionRow(row, categories, payments);
describe('AI action rows without database access', () => {
  it('keeps the amount, identifier, timestamp, category and business', () => {
    expect(valid(base)).toBe(true);
    expect(build(base)).toMatchObject({
      collection: 'transactions',
      value: { id: 'row', amountAgorot: 1250, categoryId: 'cat', businessId: 'test', createdAt: 2, updatedAt: 3 },
    });
    expect(build(base).value).not.toHaveProperty('currency'); // ILS is implicit in the existing transaction schema.
  });
  it('preserves standing order date and original creation', () => {
    expect(build({ ...base, kind: 'standing' })).toMatchObject({
      collection: 'standingOrders',
      value: { id: 'row', nextDue: base.date, createdAt: 2 },
    });
  });
  it('creates a task and a shopping item with their original fields', () => {
    const task = { ...base, kind: 'task' as const };
    const item = { ...base, kind: 'shopping' as const };
    expect(valid(task)).toBe(true);
    expect(valid(item)).toBe(true);
    expect(build(task)).toMatchObject({
      collection: 'tasks',
      value: { title: 'title', done: false, businessId: 'test' },
    });
    expect(build(item)).toMatchObject({
      collection: 'shoppingItems',
      value: { name: 'title', bought: false, businessId: 'test' },
    });
  });
  it('preserves money debt payment and symbolic goods debt without currency', () => {
    const debt = { ...base, kind: 'debt' as const, currency: 'USD', payment: 'other:custom' };
    expect(valid(debt)).toBe(true);
    expect(build(debt)).toMatchObject({
      collection: 'debts',
      value: { amountAgorot: 1250, currency: 'USD', paymentMethod: 'other', paymentLabel: 'custom' },
    });
    const goods = { ...debt, debtCategory: GOODS_CATEGORY, amountText: '', payment: '', currency: '' };
    expect(valid(goods)).toBe(true);
    expect(build(goods)).toMatchObject({
      collection: 'debts',
      value: { amountAgorot: GOODS_AGOROT, category: GOODS_CATEGORY, paymentMethod: 'cash' },
    });
    expect(build(goods).value).not.toHaveProperty('currency');
  });
  it('rejects invalid categories, currency, payment, direction and unknown kind', () => {
    expect(valid({ ...base, categoryId: 'missing' })).toBe(false);
    expect(valid({ ...base, currency: 'XYZ' })).toBe(false);
    expect(valid({ ...base, payment: 'unknown' })).toBe(false);
    expect(valid({ ...base, kind: 'debt', direction: 'other' as Row['direction'] })).toBe(false);
    expect(valid({ ...base, kind: 'unknown' as Row['kind'] })).toBe(false);
  });
});

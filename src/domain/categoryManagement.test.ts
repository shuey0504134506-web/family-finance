import { expect, it } from 'vitest';
import { managedCategories, managedDebtCategoryNames, validCategoryChange } from './categoryManagement';
import { debtCatalogForSpace } from './debtCategoryCatalog';
import { GOODS_CATEGORY, type Debt } from './debt';
import { businessSpace, HOUSEHOLD_SPACE } from './spaces';
import type { Category } from './types';

const first = businessSpace('main'), second = businessSpace('second');
function category(id: string, name: string, scope: Category['scope'], businessId?: string,
  type: Category['type'] = 'expense', active = true): Category {
  return { id, name, type, scope, businessId, active, isDefault: false, sortOrder: 0, createdAt: 1, updatedAt: 1 };
}
function debt(category: string, scope: Debt['scope'], businessId?: string): Debt {
  return { id: category, scope, businessId, direction: 'owe', name: 'Synthetic', amountAgorot: 10,
    category, paymentMethod: 'cash', date: '2026-01-01', note: '', payments: [], createdAt: 1, updatedAt: 1 };
}
const categories = [
  category('a', 'Home', 'household'), category('b', 'Old business', 'business'),
  category('c', 'Inactive', 'business', 'main', 'expense', false),
  category('d', 'Invoice', 'business', 'second', 'income'), category('e', 'Separate expense', 'business', 'second'),
];
const debts = [debt('Home debt', 'household'), debt('First debt', 'business'),
  debt('Second debt', 'business', 'second'), debt(GOODS_CATEGORY, 'business')];
const entries = ['הלוואה בנקאית',
  { space: second.key, hidden: ['Second debt'], added: ['Saved category'] }];
const list = (kind: Parameters<typeof managedCategories>[0], space: typeof first) =>
  managedCategories(kind, space, categories, debts, debtCatalogForSpace(entries, space.key));

it('keeps inactive and legacy-main categories visible only in their own space and type', () => {
  expect(list('expense', HOUSEHOLD_SPACE)).toEqual([{ id: 'a', name: 'Home' }]);
  expect(list('expense', first)).toEqual([{ id: 'b', name: 'Old business' }, { id: 'c', name: 'Inactive' }]);
  expect(list('income', second)).toEqual([{ id: 'd', name: 'Invoice' }]);
  expect(list('income', first)).toEqual([]);
  expect(list('expense', second)).toEqual([{ id: 'e', name: 'Separate expense' }]);
});

it('combines scoped debt history and saved additions without exposing hidden or goods categories', () => {
  const legacy = list('debt', first).map(item => item.name);
  expect(legacy).toContain('First debt');
  expect(legacy).not.toContain('הלוואה בנקאית');
  expect(legacy).not.toContain(GOODS_CATEGORY);
  expect(legacy).not.toContain('Second debt');
  const scoped = list('debt', second).map(item => item.name);
  expect(scoped).toContain('Saved category');
  expect(scoped).toContain('הלוואה בנקאית');
  expect(scoped).not.toContain('Second debt');
  expect(scoped).not.toContain('Home debt');
  const historical = managedDebtCategoryNames(second, debts, debtCatalogForSpace(entries, second.key), 'Second debt');
  expect(historical).toContain('Second debt');
  expect(historical).not.toContain('First debt');
});

it('validates create, rename and merge against current scoped IDs and existing names', () => {
  const all = list('expense', first);
  const change = { kind: 'expense' as const, items: [], name: 'Separate expense' };
  expect(validCategoryChange(change, all)).toBe(true);
  expect(validCategoryChange({ ...change, name: 'inactive' }, all)).toBe(false);
  expect(validCategoryChange({ ...change, items: [all[0]], name: 'Renamed' }, all)).toBe(true);
  expect(validCategoryChange({ ...change, items: [all[0], all[1]], name: all[1].name }, all)).toBe(true);
  expect(validCategoryChange({ ...change, items: [{ ...all[0], name: 'Stale label' }] }, all)).toBe(false);
  expect(validCategoryChange({ ...change, items: [all[0], all[0]] }, all)).toBe(false);
  expect(validCategoryChange({ ...change, items: [list('expense', second)[0]] }, all)).toBe(false);
});

it('forbids reserved goods labels, overlong names and noncanonical whitespace', () => {
  const all = list('debt', first);
  const change = { kind: 'debt' as const, items: [], name: GOODS_CATEGORY };
  expect(validCategoryChange(change, all)).toBe(false);
  expect(validCategoryChange({ ...change, name: 'a'.repeat(41) }, all)).toBe(false);
  expect(validCategoryChange({ ...change, name: ' New ' }, all)).toBe(false);
  expect(validCategoryChange({ ...change, name: 'New' }, all)).toBe(true);
});

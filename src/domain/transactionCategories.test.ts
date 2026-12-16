import { describe, expect, it } from 'vitest';
import { businessSpace, HOUSEHOLD_SPACE } from './spaces';
import {
  planTransactionCategory,
  prioritizeRecentCategory,
  transactionCategoryNameError,
  transactionCategoryOptions,
} from './transactionCategories';
import type { Category } from './types';

const category = (id: string, overrides: Partial<Category> = {}): Category => ({
  id, name: id, scope: 'household', type: 'expense', active: true,
  isDefault: false, sortOrder: 0, createdAt: 0, updatedAt: 0, ...overrides,
});
const household = HOUSEHOLD_SPACE;
const business = businessSpace('b2');

describe('transaction form category rules', () => {
  it('limits options to the same space and direction, keeping the current inactive category and pending adds', () => {
    const existing = { type: 'expense' as const, categoryId: 'inactive', categoryName: 'old label' };
    const categories = [
      category('visible'), category('inactive', { active: false }), category('hidden', { active: false }),
      category('income', { type: 'income' }), category('business', { scope: 'business' }),
    ];
    const pending = [{ id: 'visible', name: 'stale' }, { id: 'new', name: 'new' }];
    const result = transactionCategoryOptions(categories, household, 'expense', existing, pending);
    expect(result).toEqual(['visible', 'inactive', 'new'].map((id) => ({ id, name: id })));
    expect(prioritizeRecentCategory(result, 'new').map(({ id }) => id)).toEqual(['new', 'visible', 'inactive']);
    expect(prioritizeRecentCategory(result, 'missing')).toBe(result);
  });

  it('keeps the saved label of a deleted category in an edit, without duplicates when it is pending', () => {
    const deleted = { id: 'removed', name: 'historical label' };
    const existing = { type: 'expense' as const, categoryId: deleted.id, categoryName: deleted.name };
    expect(transactionCategoryOptions([], household, 'expense', existing, [{ ...deleted, name: 'pending' }])).toEqual([deleted]);
    expect(transactionCategoryOptions([], household, 'income', existing, [])).toEqual([]);
  });

  it('reuses a visible name, reactivates a dormant category, or appends in the right business', () => {
    const inactive = category('sleep', { scope: 'business', businessId: 'b2', active: false, sortOrder: 3 });
    const elsewhere = category('elsewhere', { scope: 'business', businessId: 'main', sortOrder: 500 });
    const selected = [{ id: 'seen', name: ' existing ' }];
    expect(planTransactionCategory(' existing ', selected, [inactive], business, 'expense')).toEqual({ kind: 'select', id: 'seen' });
    expect(planTransactionCategory('sleep', selected, [inactive], business, 'expense')).toEqual({ kind: 'reactivate', category: inactive });
    expect(planTransactionCategory(' new ', selected, [inactive, elsewhere], business, 'expense'))
      .toEqual({ kind: 'create', name: 'new', sortOrder: 4 });
    expect(planTransactionCategory('x'.repeat(61), [], [], household, 'expense').kind).toBe('invalid');
    expect(planTransactionCategory('   ', [], [], household, 'expense').kind).toBe('invalid');
  });

  it('checks rename collisions only among the other categories in the same space and direction', () => {
    const current = category('current', { scope: 'business', businessId: 'b2' });
    const conflict = category('second', { name: ' repeat ', scope: 'business', businessId: 'b2', active: false });
    const other = category('other', { name: 'outside', scope: 'business', businessId: 'main' });
    const rows = [current, conflict, other];
    expect(transactionCategoryNameError(' repeat ', current, rows, business)).toBe('כבר קיימת קטגוריה בשם הזה.');
    expect(transactionCategoryNameError('   ', current, rows, business)).toBe('שם לא תקין.');
    expect(transactionCategoryNameError('current', current, rows, business)).toBeNull();
    expect(transactionCategoryNameError('outside', current, rows, business)).toBeNull();
  });
});

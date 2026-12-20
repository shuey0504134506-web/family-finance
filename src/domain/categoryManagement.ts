import { debtCategories, GOODS_CATEGORY, MAX_DEBT_CATEGORY, type Debt } from './debt';
import { inSpace, type Space } from './spaces';
import type { Category, TransactionType } from './types';

export type ManagedCategoryKind = TransactionType | 'debt';
export interface ManagedCategory { id: string; name: string }
export interface CategoryChange {
  kind: ManagedCategoryKind;
  items: readonly ManagedCategory[];
  name: string;
}

export function managedDebtCategoryNames(
  space: Space, debts: readonly Debt[], preferences: { hidden: readonly string[]; added: readonly string[] }, keep?: string,
): string[] {
  const ownDebts = debts.filter(debt => inSpace(debt, space));
  return debtCategories([...ownDebts, ...preferences.added.map(category => ({ category }))], preferences.hidden, keep);
}

export function categoryNameConflict(name: string, selected: ReadonlySet<string>, all: readonly ManagedCategory[]): boolean {
  const normalized = name.toLowerCase();
  return all.some(item => !selected.has(item.id) && item.name.trim().toLowerCase() === normalized);
}

export function managedCategories(
  kind: ManagedCategoryKind,
  space: Space,
  categories: readonly Category[],
  debts: readonly Debt[],
  preferences: { hidden: readonly string[]; added: readonly string[] },
): ManagedCategory[] {
  if (kind === 'debt') {
    return managedDebtCategoryNames(space, debts, preferences).map(name => ({ id: name, name }));
  }
  // Management includes inactive categories; ordinary entry selection does not.
  return categories.filter(category => inSpace(category, space) && category.type === kind)
    .map(({ id, name }) => ({ id, name }));
}

export function validCategoryChange({ kind, items, name }: CategoryChange, all: readonly ManagedCategory[]): boolean {
  if (!name.trim() || name !== name.trim() || name.length > (kind === 'debt' ? MAX_DEBT_CATEGORY : 60)) return false;
  const selected = new Set(items.map(item => item.id));
  if (items.length > 2 || selected.size !== items.length) return false;
  if (kind === 'debt' && (name === GOODS_CATEGORY || items.some(item => item.id !== item.name || item.name === GOODS_CATEGORY))) {
    return false;
  }
  return items.every(item => all.some(current => current.id === item.id && current.name === item.name)) &&
    !categoryNameConflict(name, selected, all);
}

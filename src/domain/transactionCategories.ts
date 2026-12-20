import { inSpace, type Space } from './spaces';
import { categoryNameConflict, managedCategories } from './categoryManagement';
import type { Category, Transaction, TransactionType } from './types';

export type CategoryOption = Pick<Category, 'id' | 'name'>;
type SavedCategory = Pick<Transaction, 'type' | 'categoryId' | 'categoryName'>;
const MAX_CATEGORY_NAME = 60;

export function transactionCategoryOptions(
  categories: readonly Category[],
  space: Space,
  type: TransactionType,
  existing: SavedCategory | null,
  pending: readonly CategoryOption[],
): CategoryOption[] {
  const visible = categories
    .filter((category) =>
      inSpace(category, space) && category.type === type &&
      (category.active || category.id === existing?.categoryId),
    )
    .map(({ id, name }) => ({ id, name }));

  // Retain the historical label when editing an entry whose category was removed.
  if (existing?.type === type && !categories.some(({ id }) => id === existing.categoryId)) {
    visible.push({ id: existing.categoryId, name: existing.categoryName });
  }

  const visibleIds = new Set(visible.map(({ id }) => id));
  return [...visible, ...pending.filter(({ id }) => !visibleIds.has(id))];
}

export function prioritizeRecentCategory(
  options: CategoryOption[],
  recentId: string | null,
): CategoryOption[] {
  const recent = options.find(({ id }) => id === recentId);
  return recent ? [recent, ...options.filter(({ id }) => id !== recent.id)] : options;
}

type CategoryAction =
  | { kind: 'invalid'; error: string }
  | { kind: 'select'; id: string }
  | { kind: 'reactivate'; category: Category }
  | { kind: 'create'; name: string; sortOrder: number };

export function planTransactionCategory(
  input: string,
  options: readonly CategoryOption[],
  categories: readonly Category[],
  space: Space,
  type: TransactionType,
): CategoryAction {
  const name = input.trim();
  if (!name) return { kind: 'invalid', error: 'יש להזין שם לקטגוריה.' };
  if (name.length > MAX_CATEGORY_NAME) return { kind: 'invalid', error: 'השם ארוך מדי (עד 60 תווים).' };

  const matching = options.find((option) => option.name.trim() === name);
  if (matching) return { kind: 'select', id: matching.id };

  const local = categories.filter((category) => inSpace(category, space) && category.type === type);
  const dormant = local.find((category) => !category.active && category.name.trim() === name);
  if (dormant) return { kind: 'reactivate', category: dormant };
  const last = local.reduce((order, category) => Math.max(order, category.sortOrder), -1);
  return { kind: 'create', name, sortOrder: last + 1 };
}

export function transactionCategoryNameError(
  input: string,
  current: Category,
  categories: readonly Category[],
  space: Space,
): string | null {
  const name = input.trim();
  if (!name || name.length > MAX_CATEGORY_NAME) return 'שם לא תקין.';
  const taken = categoryNameConflict(name, new Set([current.id]),
    managedCategories(current.type, space, categories, [], { hidden: [], added: [] }));
  return taken ? 'כבר קיימת קטגוריה בשם הזה.' : null;
}

import { businessIdOf, inSpace, type Space } from './spaces';
import { mergedBudgets, validChange, type Change } from './categoryManagement';
import type { Budget, Category, StandingOrder, Transaction } from './types';

interface CategorySnapshot {
  categories: Category[];
  transactions: Transaction[];
  standing: StandingOrder[];
  limits: Budget[];
}

// Use a single selection for both the undo log and the writes. Transactions are
// already partitioned by collection, while orders and budgets carry a scope.
export function planCategoryEdit(space: Space, change: Change, snapshot: CategorySnapshot, updatedAt: number) {
  const { kind, items, name } = change;
  const options = snapshot.categories.filter((c) => inSpace(c, space) && c.type === kind);
  if (kind === 'debt' || !items.length || !validChange(change, options)) throw Error('stale');
  const keep = items.find((item) => item.name === name)?.id ?? items[0].id;
  const remove = items.find((item) => item.id !== keep)?.id;
  const target = options.find((c) => c.id === keep);
  if (!target) throw Error('stale');
  const ids = new Set(items.map((item) => item.id));
  const categories = options.filter((c) => ids.has(c.id));
  const limits = snapshot.limits.filter((b) => inSpace(b, space) && ids.has(b.categoryId));
  const combined = remove ? mergedBudgets(limits, keep, remove, updatedAt) : [];
  const transactions = snapshot.transactions.filter(
    (t) =>
      t.type === kind &&
      ids.has(t.categoryId) &&
      (space.scope === 'household' || businessIdOf(t) === space.businessId),
  );
  const orders = snapshot.standing.filter((o) => inSpace(o, space) && o.type === kind && ids.has(o.categoryId));
  const category = { ...target, name, active: categories.some((c) => c.active), updatedAt };
  return { keep, remove, category, categories, limits, combined, transactions, orders };
}

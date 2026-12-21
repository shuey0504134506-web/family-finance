import type { Category, TransactionRecord } from './types';
import { inSpace, type Space } from './spaces';
import { buildBudgetRowsFromMap } from './budget';

export function periodBudgetRows(
  categories: readonly Category[],
  space: Space,
  periodItems: readonly TransactionRecord[],
  limits: Map<string, number>,
  expenses: Map<string, number>,
) {
  const { scope } = space;
  const own = categories.filter((c) => inSpace(c, space) && (c.active || limits.has(c.id)));
  // הוצאות בקטגוריה שנמחקה: מופיעות כשורה בשם שנשמר בפעולה, כדי שהסכום לא ייעלם מהמסך
  const known = new Set(own.map((c) => c.id));
  const orphans: Category[] = [];
  for (const t of periodItems) {
    if (t.type !== 'expense' || known.has(t.categoryId)) continue;
    known.add(t.categoryId);
    orphans.push({
      id: t.categoryId,
      scope,
      type: 'expense',
      name: t.categoryName,
      active: true,
      isDefault: false,
      sortOrder: Number.MAX_SAFE_INTEGER,
      createdAt: 0,
      updatedAt: 0,
    });
  }
  const ordered = [...own, ...orphans];
  const order = new Map(ordered.map((c, i) => [c.id, i]));
  return buildBudgetRowsFromMap(ordered, limits, expenses).sort(
    (a, b) => order.get(a.categoryId)! - order.get(b.categoryId)!,
  );
}

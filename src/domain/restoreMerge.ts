import { isInt, isObj, isNonEmpty, type RestoreDoc } from './restoreFields';
import { cleanBudget, cleanCategory } from './restoreCategories';

const key = (value: unknown): value is string =>
  isNonEmpty(value, 200) && !value.includes('/') && value !== '.' && value !== '..';
const origin = (row: unknown) => isObj(row) && key(row.id) && isInt(row.createdAt);
const references = (list: unknown) => Array.isArray(list) &&
  list.every(row => origin(row) && key(row.categoryId));
const labels = (list: unknown) => Array.isArray(list) && list.every(item => isNonEmpty(item, 200));

export function cleanMerge(value: unknown): RestoreDoc | null {
  if (!isObj(value) || !key(value.id) || !isInt(value.at) || !key(value.space) ||
      !isNonEmpty(value.name, 200) || !Array.isArray(value.items) || value.items.length !== 2 ||
      !value.items.every(item => isObj(item) && isNonEmpty(item.id, 200) && isNonEmpty(item.name, 200))) return null;
  if (value.kind === 'debt') {
    if (![value.before, value.after].every(entry => isObj(entry) && entry.space === value.space &&
        labels(entry.hidden) && labels(entry.added)) || !Array.isArray(value.debts) ||
        !value.debts.every(row => origin(row) && isNonEmpty(row.category, 200))) return null;
  } else if ((value.kind !== 'expense' && value.kind !== 'income') || !key(value.keep) ||
      !Array.isArray(value.categories) || value.categories.length !== 2 ||
      !value.categories.every(row => key(row?.id) && cleanCategory(row)) ||
      ![value.combined, value.limits].every(list => Array.isArray(list) &&
        list.every(row => key(row?.id) && cleanBudget(row))) ||
      !references(value.transactions) || !references(value.orders)) return null;
  return { id: value.id, data: value };
}

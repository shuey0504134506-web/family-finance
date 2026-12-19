import { MAX_HIDDEN_DEBT_CATEGORIES } from './debt';

interface ScopedCatalog {
  space: string;
  hidden: string[];
  added: string[];
}

export type DebtCatalogEntry = string | ScopedCatalog;

const isLabel = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 60;

const isLabelList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 500 && value.every(isLabel);

function isScopedCatalog(value: unknown): value is ScopedCatalog {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { space, hidden, added } = value as Record<string, unknown>;
  return Object.keys(value).length === 3 &&
    ['space', 'hidden', 'added'].every((key) => Object.hasOwn(value, key)) &&
    typeof space === 'string' && space.length <= 150 &&
    isLabelList(hidden) && isLabelList(added);
}

export function isDebtCatalog(value: unknown): value is DebtCatalogEntry[] {
  return Array.isArray(value) && value.length <= MAX_HIDDEN_DEBT_CATEGORIES &&
    value.every((entry) => isLabel(entry) || isScopedCatalog(entry));
}

export function debtCatalogForSpace(entries: readonly DebtCatalogEntry[], space: string): ScopedCatalog {
  return entries.find((entry): entry is ScopedCatalog => typeof entry !== 'string' && entry.space === space)
    ?? { space, hidden: entries.filter(isLabel), added: [] };
}

export function updateDebtCategoryVisibility(
  entries: readonly DebtCatalogEntry[], space: string, name: string, hide: boolean,
): DebtCatalogEntry[] {
  const current = debtCatalogForSpace(entries, space);
  const hidden = current.hidden.filter((label) => label !== name);
  if (hide) hidden.push(name);
  const next = [...entries.filter((entry) => typeof entry === 'string' || entry.space !== space), { ...current, hidden }];
  if (!isDebtCatalog(next)) throw Error('Invalid debt category catalog');
  return next;
}

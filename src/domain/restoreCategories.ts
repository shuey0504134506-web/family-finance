import { type RestoreDoc, isObj, pick, isNonEmpty, isInt, MAX_AGOROT } from './restoreFields';

const CAT_KEYS = [
  'id',
  'scope',
  'type',
  'name',
  'active',
  'isDefault',
  'sortOrder',
  'createdAt',
  'updatedAt',
] as const;
const BUDGET_KEYS = ['id', 'scope', 'categoryId', 'amountAgorot', 'createdAt', 'updatedAt'] as const;

export function cleanBusiness(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, ['id', 'name', 'sortOrder', 'createdAt', 'updatedAt'], false);
  if (!d) return null;
  if (raw.excludeFromHousehold === true) d.excludeFromHousehold = true;
  const ok =
    isNonEmpty(d.id, 100) &&
    isNonEmpty(d.name, 60) &&
    isInt(d.sortOrder) &&
    isInt(d.createdAt) &&
    isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

export function cleanCategory(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, CAT_KEYS);
  if (!d) return null;
  const ok =
    isNonEmpty(d.id, 100) &&
    (d.scope === 'business' || d.scope === 'household') &&
    (d.type === 'income' || d.type === 'expense') &&
    isNonEmpty(d.name, 60) &&
    typeof d.active === 'boolean' &&
    typeof d.isDefault === 'boolean' &&
    isInt(d.sortOrder) &&
    isInt(d.createdAt) &&
    isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

export function cleanBudget(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, BUDGET_KEYS);
  if (!d) return null;
  // תקציב לחודש/שנה: שדה period אופציונלי ומזהה המסמך categoryId@period (כמו ב-firestore.rules).
  let periodOk = true;
  if ('period' in raw && raw.period !== undefined) {
    const period = raw.period;
    periodOk =
      typeof period === 'string' &&
      /^\d{4}(-(0[1-9]|1[0-2])y?)?$/.test(period) &&
      typeof d.categoryId === 'string' &&
      d.id === `${d.categoryId}@${period}`;
    if (periodOk) d.period = period;
  } else {
    periodOk = d.categoryId === d.id;
  }
  const ok =
    periodOk &&
    isNonEmpty(d.id, 100) &&
    isNonEmpty(d.categoryId, 100) &&
    (d.scope === 'business' || d.scope === 'household') &&
    isInt(d.amountAgorot) &&
    d.amountAgorot > 0 &&
    d.amountAgorot <= MAX_AGOROT &&
    isInt(d.createdAt) &&
    isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

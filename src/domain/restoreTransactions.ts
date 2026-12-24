import { validSchedule } from './repayment';

import { isCurrencyCode } from './currency';
import { type RestoreDoc, isObj, pick, isNonEmpty, isInt, MAX_AGOROT, isStr, DATE_RE } from './restoreFields';

const TX_KEYS = [
  'id',
  'type',
  'amountAgorot',
  'date',
  'yearMonth',
  'year',
  'month',
  'counterparty',
  'categoryId',
  'categoryName',
  'paymentMethod',
  'note',
  'titheStatus',
  'isTithePayment',
  'createdAt',
  'updatedAt',
] as const;

// הבדיקות כאן משקפות את firestore.rules. מה שנדחה שם, נדחה גם כאן, כדי שלא ייכשל באמצע השחזור.
export function cleanTransaction(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, TX_KEYS);
  if (!d) return null;
  // מטבע אופציונלי: חסר = המטבע הראשי. ערך לא מוכר פוסל את הפעולה.
  if (raw.currency !== undefined) {
    if (!isCurrencyCode(raw.currency)) return null;
    d.currency = raw.currency;
  }
  // שם אמצעי תשלום אישי: חובה כש-paymentMethod הוא 'other', ואסור בשאר.
  if (raw.paymentLabel !== undefined) {
    if (!isNonEmpty(raw.paymentLabel, 30)) return null;
    d.paymentLabel = raw.paymentLabel;
  }
  if (raw.standingOrderId !== undefined) {
    if (!isNonEmpty(raw.standingOrderId, 120)) return null;
    d.standingOrderId = raw.standingOrderId;
  }
  if ((d.paymentMethod === 'other') !== (d.paymentLabel !== undefined)) return null;
  const ok =
    isNonEmpty(d.id, 100) &&
    (d.type === 'income' || d.type === 'expense') &&
    isInt(d.amountAgorot) &&
    d.amountAgorot > 0 &&
    d.amountAgorot <= MAX_AGOROT &&
    typeof d.date === 'string' &&
    /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d.date) &&
    d.yearMonth === d.date.slice(0, 7) &&
    isInt(d.year) &&
    isInt(d.month) &&
    d.month >= 1 &&
    d.month <= 12 &&
    isStr(d.counterparty, 120) &&
    isNonEmpty(d.categoryId, 100) &&
    isStr(d.categoryName, 60) &&
    ['cash', 'credit', 'direct', 'check', 'transfer', 'other'].includes(d.paymentMethod as string) &&
    isStr(d.note, 1000) &&
    (d.titheStatus === 'liable' || d.titheStatus === 'exempt') &&
    typeof d.isTithePayment === 'boolean' &&
    isInt(d.createdAt) &&
    isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

/** הוראת קבע: אותם כללים כמו ב-firestore.rules (validStandingOrder). */
export function cleanStandingOrder(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, [
    'id',
    'scope',
    'type',
    'name',
    'amountAgorot',
    'categoryId',
    'categoryName',
    'paymentMethod',
    'note',
    'titheStatus',
    'isTithePayment',
    'dayOfMonth',
    'nextDue',
    'active',
    'createdAt',
    'updatedAt',
  ]);
  if (!d) return null;
  if (raw.currency !== undefined) {
    if (!isCurrencyCode(raw.currency)) return null;
    d.currency = raw.currency;
  }
  if (raw.paymentLabel !== undefined) {
    if (!isNonEmpty(raw.paymentLabel, 30)) return null;
    d.paymentLabel = raw.paymentLabel;
  }
  if (raw.lastDueMonth !== undefined) {
    if (typeof raw.lastDueMonth !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(raw.lastDueMonth)) return null;
    d.lastDueMonth = raw.lastDueMonth;
  }
  if (raw.businessId !== undefined) {
    if (!isNonEmpty(raw.businessId, 100)) return null;
    d.businessId = raw.businessId;
  }
  const ok =
    isNonEmpty(d.id, 100) &&
    (d.scope === 'business' || d.scope === 'household') &&
    (d.type === 'income' || d.type === 'expense') &&
    isNonEmpty(d.name, 120) &&
    isInt(d.amountAgorot) &&
    d.amountAgorot > 0 &&
    d.amountAgorot <= MAX_AGOROT &&
    isNonEmpty(d.categoryId, 100) &&
    isStr(d.categoryName, 60) &&
    ['cash', 'credit', 'direct', 'check', 'transfer', 'other'].includes(d.paymentMethod as string) &&
    isStr(d.note, 1000) &&
    (d.titheStatus === 'liable' || d.titheStatus === 'exempt') &&
    typeof d.isTithePayment === 'boolean' &&
    isInt(d.dayOfMonth) &&
    d.dayOfMonth >= 1 &&
    d.dayOfMonth <= 31 &&
    typeof d.nextDue === 'string' &&
    DATE_RE.test(d.nextDue) &&
    typeof d.active === 'boolean' &&
    (!d.active || typeof d.lastDueMonth !== 'string' || d.nextDue <= d.lastDueMonth + '-31') &&
    isInt(d.createdAt) &&
    isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

/** חוב: אותם כללים כמו ב-firestore.rules (validDebt). */
export function cleanDebt(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, [
    'id',
    'scope',
    'direction',
    'name',
    'amountAgorot',
    'category',
    'paymentMethod',
    'date',
    'note',
    'payments',
    'createdAt',
    'updatedAt',
  ]);
  if (!d) return null;
  if (raw.schedule !== undefined) {
    if (!validSchedule(raw.schedule, d.amountAgorot) || d.direction !== 'owe') return null;
    d.schedule = raw.schedule;
  }
  if (raw.currency !== undefined) {
    if (!isCurrencyCode(raw.currency)) return null;
    d.currency = raw.currency;
  }
  if (raw.paymentLabel !== undefined) {
    if (!isNonEmpty(raw.paymentLabel, 30)) return null;
    d.paymentLabel = raw.paymentLabel;
  }
  if (raw.dueDate !== undefined) {
    if (typeof raw.dueDate !== 'string' || !DATE_RE.test(raw.dueDate)) return null;
    d.dueDate = raw.dueDate;
  }
  if ((d.paymentMethod === 'other') !== (d.paymentLabel !== undefined)) return null;
  const ok =
    isNonEmpty(d.id, 100) &&
    (d.scope === 'business' || d.scope === 'household') &&
    (d.direction === 'owe' || d.direction === 'owed') &&
    isNonEmpty(d.name, 80) &&
    isInt(d.amountAgorot) &&
    d.amountAgorot > 0 &&
    d.amountAgorot <= MAX_AGOROT &&
    isNonEmpty(d.category, 40) &&
    ['cash', 'credit', 'direct', 'check', 'transfer', 'other'].includes(d.paymentMethod as string) &&
    typeof d.date === 'string' &&
    DATE_RE.test(d.date) &&
    isStr(d.note, 1000) &&
    Array.isArray(d.payments) &&
    d.payments.length <= 500 &&
    d.payments.every(
      (p) =>
        isObj(p) &&
        isNonEmpty(p.id, 100) &&
        isInt(p.amountAgorot) &&
        p.amountAgorot > 0 &&
        typeof p.date === 'string' &&
        DATE_RE.test(p.date),
    ) &&
    isInt(d.createdAt) &&
    isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

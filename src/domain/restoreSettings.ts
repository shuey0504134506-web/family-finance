import { isAnnualMode } from './annual';
import { cleanAttachments } from './attachment';
import { isCurrencyCode } from './currency';
import { isDebtCatalog } from './debtCategoryCatalog';
import { isLogoData } from './logo';
import { type Obj, isObj, pick, isInt, type RestoreDoc, isNonEmpty, DATE_RE } from './restoreFields';
import { cleanTransaction } from './restoreTransactions';

const SETTINGS_KEYS = ['titheBps', 'countBusinessTithePayments', 'businessTransferMode', 'updatedAt'] as const;

export function cleanSettings(raw: unknown): Obj | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, SETTINGS_KEYS);
  if (!d) return null;
  // מטבע הוא שדה אופציונלי: גיבויים ישנים לא כוללים אותו.
  if (raw.currency !== undefined) {
    if (!isCurrencyCode(raw.currency)) return null;
    d.currency = raw.currency;
  }
  if (raw.annualMode !== undefined) {
    if (!isAnnualMode(raw.annualMode)) return null;
    d.annualMode = raw.annualMode;
  }
  const ok =
    isInt(d.titheBps) &&
    d.titheBps >= 0 &&
    d.titheBps <= 10000 &&
    typeof d.countBusinessTithePayments === 'boolean' &&
    (d.businessTransferMode === 'positive-only' || d.businessTransferMode === 'allow-negative') &&
    isInt(d.updatedAt);
  return ok ? d : null;
}

/** תמונות מצורפות: מזהה המסמך הוא מזהה הפעולה. נשארות רק תמונות תקינות (1 עד 3). */
export function cleanAttachmentDoc(raw: unknown): RestoreDoc | null {
  if (!isObj(raw) || !isNonEmpty(raw.id, 100)) return null;
  const images = cleanAttachments(raw.images);
  if (images.length === 0) return null;
  return { id: raw.id, data: { images, updatedAt: isInt(raw.updatedAt) ? raw.updatedAt : Date.now() } };
}

const LOGO_ID = /^logo_.{1,64}$/;

/** הגדרות נוספות (לא "main"): אותם כללים כמו ב-firestore.rules. מסמך לא מוכר נפסל. */
export function cleanExtraSetting(raw: unknown): RestoreDoc | null {
  if (!isObj(raw) || typeof raw.id !== 'string') return null;
  const updatedAt = isInt(raw.updatedAt) ? raw.updatedAt : Date.now();
  if (raw.id === 'chequeMode' && typeof raw.automatic === 'boolean')
    return { id: raw.id, data: { automatic: raw.automatic } };
  if (
    (raw.kind === 'cheque' || raw.kind === 'postedCheque' || raw.kind === 'returnedCheque') &&
    (raw.scope === 'household' || raw.scope === 'business') &&
    typeof raw.issued === 'string' &&
    DATE_RE.test(raw.issued)
  ) {
    const t = cleanTransaction(raw.transaction);
    if (t && raw.id === 'cheque_' + t.id && !t.id.includes('/') && t.data.paymentMethod === 'check')
      return { id: raw.id, data: { kind: raw.kind, scope: raw.scope, issued: raw.issued, transaction: t.data } };
    return null;
  }
  if (raw.id === 'paymentMethods') {
    const list = (v: unknown) =>
      Array.isArray(v) && v.length <= 12 && v.every((x) => isNonEmpty(x, 30)) ? (v as string[]) : null;
    const income = list(raw.income);
    const expense = list(raw.expense);
    return income && expense ? { id: raw.id, data: { income, expense, updatedAt } } : null;
  }
  if (raw.id === 'debtCategories') {
    const hidden = raw.hidden;
    return isDebtCatalog(hidden) ? { id: raw.id, data: { hidden, updatedAt } } : null;
  }
  if (LOGO_ID.test(raw.id))
    return isLogoData(raw.data) ? { id: raw.id, data: { data: raw.data, updatedAt } } : null;
  return null;
}

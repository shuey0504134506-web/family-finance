import { cleanMerge } from './restoreMerge';
import { BACKUP_FORMAT, BACKUP_VERSION } from './export';
import { type RestoreDoc, isObj, isInt } from './restoreFields';
import { cleanDebt, cleanStandingOrder, cleanTransaction } from './restoreTransactions';
import { cleanBusiness, cleanCategory, cleanBudget } from './restoreCategories';
import { cleanTask, cleanItem } from './restoreLists';
import { cleanAttachmentDoc, cleanExtraSetting, cleanSettings } from './restoreSettings';
export { type RestoreDoc } from './restoreFields';

export interface RestorePlan {
  businesses: RestoreDoc[];
  categories: RestoreDoc[];
  debts: RestoreDoc[];
  /** הוראות קבע. גיבויים ישנים אינם כוללים אותן. */
  standingOrders: RestoreDoc[];
  categoryMerges: RestoreDoc[];
  budgets: RestoreDoc[];
  tasks: RestoreDoc[];
  shoppingItems: RestoreDoc[];
  businessTransactions: RestoreDoc[];
  householdTransactions: RestoreDoc[];
  /** תמונות מצורפות לפעולות (users/{uid}/attachments). מופיעות בגיבוי רק אם נבחר "כולל תמונות". */
  attachments: RestoreDoc[];
  /** הגדרות נוספות: אמצעי תשלום אישיים, קטגוריות חובות שהוסרו, לוגו עסק. נוספות רק אם חסרות. */
  extraSettings: RestoreDoc[];
  /** הגדרות המעשרות מהקובץ (אופציונלי). */
  settings: Record<string, unknown> | null;
  /** מסמכים שלא עברו בדיקה ויידלגו. */
  invalid: number;
}

export type ParseResult = { ok: true; plan: RestorePlan } | { ok: false; error: string };

/** גיבוי עם תמונות מצורפות יכול להיות גדול בהרבה מגיבוי רגיל. */
export const MAX_BACKUP_BYTES = 80 * 1024 * 1024;

function cleanList(
  raw: unknown,
  clean: (v: unknown) => RestoreDoc | null,
): { docs: RestoreDoc[]; invalid: number } {
  if (raw === undefined) return { docs: [], invalid: 0 };
  if (!Array.isArray(raw)) return { docs: [], invalid: 1 };
  const seen = new Set<string>();
  const docs: RestoreDoc[] = [];
  let invalid = 0;
  for (const item of raw) {
    const doc = clean(item);
    if (!doc || seen.has(doc.id)) invalid += 1;
    else {
      seen.add(doc.id);
      docs.push(doc);
    }
  }
  return { docs, invalid };
}

/** קורא קובץ גיבוי (הטקסט שלו) ובונה תוכנית שחזור. אינו כותב דבר. */
export function parseBackup(text: string): ParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'הקובץ אינו קובץ גיבוי תקין.' };
  }
  if (!isObj(parsed) || parsed.format !== BACKUP_FORMAT || !isObj(parsed.data)) {
    return { ok: false, error: 'זה אינו קובץ גיבוי של האפליקציה.' };
  }
  if (!isInt(parsed.version) || parsed.version < 1 || parsed.version > BACKUP_VERSION) {
    return { ok: false, error: 'גרסת הגיבוי אינה נתמכת. יש לעדכן את האפליקציה.' };
  }
  const data = parsed.data;
  const businesses = cleanList(data.businesses, cleanBusiness);
  const categories = cleanList(data.categories, cleanCategory);
  const debts = cleanList(data.debts, cleanDebt);
  const merges = cleanList(data.categoryMerges, cleanMerge);
  const orders = cleanList(data.standingOrders, cleanStandingOrder);
  const budgets = cleanList(data.budgets, cleanBudget);
  const tasks = cleanList(data.tasks, cleanTask);
  const shopping = cleanList(data.shoppingItems, cleanItem);
  const business = cleanList(data.businessTransactions, cleanTransaction);
  const household = cleanList(data.householdTransactions, cleanTransaction);

  const settingsList = Array.isArray(data.settings) ? data.settings : [];
  const attachments = cleanList(data.attachments, cleanAttachmentDoc);
  // "main" מטופל בנפרד (בחירה מפורשת להחליף). שאר מסמכי ההגדרות מוכרים רק אם הם מהסוגים המותרים.
  const extra = cleanList(
    settingsList.filter((x) => !(isObj(x) && x.id === 'main')),
    cleanExtraSetting,
  );
  const settingsDoc = settingsList.find((s) => isObj(s) && s.id === 'main');
  const settings = settingsDoc === undefined ? null : cleanSettings(settingsDoc);

  const plan: RestorePlan = {
    businesses: businesses.docs,
    categories: categories.docs,
    debts: debts.docs,
    standingOrders: orders.docs,
    categoryMerges: merges.docs,
    budgets: budgets.docs,
    tasks: tasks.docs,
    shoppingItems: shopping.docs,
    businessTransactions: business.docs,
    householdTransactions: household.docs,
    attachments: attachments.docs,
    extraSettings: extra.docs,
    settings,
    invalid:
      businesses.invalid +
      categories.invalid +
      debts.invalid +
      orders.invalid +
      merges.invalid +
      budgets.invalid +
      tasks.invalid +
      shopping.invalid +
      business.invalid +
      household.invalid +
      attachments.invalid +
      (settingsDoc !== undefined && settings === null ? 1 : 0),
  };
  const total =
    plan.businesses.length +
    plan.categories.length +
    plan.debts.length +
    plan.standingOrders.length +
    plan.categoryMerges.length +
    plan.budgets.length +
    plan.tasks.length +
    plan.shoppingItems.length +
    plan.businessTransactions.length +
    plan.householdTransactions.length +
    plan.attachments.length +
    plan.extraSettings.length;
  if (total === 0 && !plan.settings) return { ok: false, error: 'בקובץ אין נתונים לשחזור.' };
  return { ok: true, plan };
}

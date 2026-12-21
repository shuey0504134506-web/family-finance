import {validSchedule} from "./repayment";

import { isAnnualMode } from './annual';
import { cleanAttachments } from './attachment';
import { isCurrencyCode } from './currency';
import { isDebtCatalog } from './debtCategoryCatalog';
import { isLogoData } from './logo';
import { BACKUP_FORMAT, BACKUP_VERSION } from './export';

/** מסמך מוכן לכתיבה, עם מזהה המסמך. */
export interface RestoreDoc {
  id: string;
  data: Record<string, unknown>;
}

export interface RestorePlan {
  businesses: RestoreDoc[];
  categories: RestoreDoc[];
  debts: RestoreDoc[];
  /** הוראות קבע. גיבויים ישנים אינם כוללים אותן. */
  standingOrders: RestoreDoc[];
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

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isNonEmpty = (v: unknown, max: number): v is string => isStr(v, max) && v.length > 0;
const MAX_AGOROT = 100_000_000_000;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * משאיר רק את המפתחות שחוקי האבטחה מתירים. מחזיר null אם חסר מפתח חובה.
 * מזהה עסק (businessId) הוא אופציונלי: אם קיים הוא חייב להיות תקין, ואם חסר הוא נשאר חסר
 * (פריט ישן שייך לעסק הראשון).
 */
function pick(source: Obj, keys: readonly string[], withBusinessId = true): Obj | null {
  const out: Obj = {};
  for (const key of keys) {
    if (!(key in source) || source[key] === undefined) return null;
    out[key] = source[key];
  }
  if (withBusinessId && 'businessId' in source && source.businessId !== undefined) {
    if (!isNonEmpty(source.businessId, 100)) return null;
    out.businessId = source.businessId;
  }
  return out;
}

const TX_KEYS = ['id', 'type', 'amountAgorot', 'date', 'yearMonth', 'year', 'month', 'counterparty', 'categoryId', 'categoryName', 'paymentMethod', 'note', 'titheStatus', 'isTithePayment', 'createdAt', 'updatedAt'] as const;
const CAT_KEYS = ['id', 'scope', 'type', 'name', 'active', 'isDefault', 'sortOrder', 'createdAt', 'updatedAt'] as const;
const BUDGET_KEYS = ['id', 'scope', 'categoryId', 'amountAgorot', 'createdAt', 'updatedAt'] as const;
const TASK_KEYS = ['id', 'scope', 'title', 'done', 'remind', 'remindDate', 'createdAt', 'updatedAt'] as const;
const ITEM_KEYS = ['id', 'scope', 'name', 'bought', 'createdAt', 'updatedAt'] as const;
const SETTINGS_KEYS = ['titheBps', 'countBusinessTithePayments', 'businessTransferMode', 'updatedAt'] as const;

// הבדיקות כאן משקפות את firestore.rules. מה שנדחה שם, נדחה גם כאן, כדי שלא ייכשל באמצע השחזור.
function cleanTransaction(raw: unknown): RestoreDoc | null {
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
    isInt(d.amountAgorot) && d.amountAgorot > 0 && d.amountAgorot <= MAX_AGOROT &&
    typeof d.date === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d.date) &&
    d.yearMonth === d.date.slice(0, 7) &&
    isInt(d.year) && isInt(d.month) && d.month >= 1 && d.month <= 12 &&
    isStr(d.counterparty, 120) && isNonEmpty(d.categoryId, 100) && isStr(d.categoryName, 60) &&
    ['cash', 'credit', 'direct', 'check', 'transfer', 'other'].includes(d.paymentMethod as string) &&
    isStr(d.note, 1000) &&
    (d.titheStatus === 'liable' || d.titheStatus === 'exempt') &&
    typeof d.isTithePayment === 'boolean' &&
    isInt(d.createdAt) && isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

/** הוראת קבע: אותם כללים כמו ב-firestore.rules (validStandingOrder). */
function cleanStandingOrder(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, ['id', 'scope', 'type', 'name', 'amountAgorot', 'categoryId', 'categoryName', 'paymentMethod', 'note', 'titheStatus', 'isTithePayment', 'dayOfMonth', 'nextDue', 'active', 'createdAt', 'updatedAt']);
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
    isInt(d.amountAgorot) && d.amountAgorot > 0 && d.amountAgorot <= MAX_AGOROT &&
    isNonEmpty(d.categoryId, 100) && isStr(d.categoryName, 60) &&
    ['cash', 'credit', 'direct', 'check', 'transfer', 'other'].includes(d.paymentMethod as string) &&
    isStr(d.note, 1000) &&
    (d.titheStatus === 'liable' || d.titheStatus === 'exempt') &&
    typeof d.isTithePayment === 'boolean' &&
    isInt(d.dayOfMonth) && d.dayOfMonth >= 1 && d.dayOfMonth <= 31 &&
    typeof d.nextDue === 'string' && DATE_RE.test(d.nextDue) &&
    typeof d.active === 'boolean' &&
    (!d.active || typeof d.lastDueMonth !== 'string' || d.nextDue <= d.lastDueMonth + '-31') &&
    isInt(d.createdAt) && isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

/** חוב: אותם כללים כמו ב-firestore.rules (validDebt). */
function cleanDebt(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, ['id', 'scope', 'direction', 'name', 'amountAgorot', 'category', 'paymentMethod', 'date', 'note', 'payments', 'createdAt', 'updatedAt']);
  if (!d) return null;
  if(raw.schedule!==undefined){if(!validSchedule(raw.schedule,d.amountAgorot)||d.direction!=="owe")return null;d.schedule=raw.schedule;}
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
    isInt(d.amountAgorot) && d.amountAgorot > 0 && d.amountAgorot <= MAX_AGOROT &&
    isNonEmpty(d.category, 40) &&
    ['cash', 'credit', 'direct', 'check', 'transfer', 'other'].includes(d.paymentMethod as string) &&
    typeof d.date === 'string' && DATE_RE.test(d.date) &&
    isStr(d.note, 1000) &&
    Array.isArray(d.payments) && d.payments.length <= 500 &&
    d.payments.every((p) => isObj(p) && isNonEmpty(p.id, 100) && isInt(p.amountAgorot) && p.amountAgorot > 0 && typeof p.date === 'string' && DATE_RE.test(p.date)) &&
    isInt(d.createdAt) && isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

function cleanBusiness(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, ['id', 'name', 'sortOrder', 'createdAt', 'updatedAt'], false);
  if (!d) return null;
  if (raw.excludeFromHousehold === true) d.excludeFromHousehold = true;
  const ok = isNonEmpty(d.id, 100) && isNonEmpty(d.name, 60) && isInt(d.sortOrder) && isInt(d.createdAt) && isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

function cleanCategory(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, CAT_KEYS);
  if (!d) return null;
  const ok =
    isNonEmpty(d.id, 100) &&
    (d.scope === 'business' || d.scope === 'household') &&
    (d.type === 'income' || d.type === 'expense') &&
    isNonEmpty(d.name, 60) &&
    typeof d.active === 'boolean' && typeof d.isDefault === 'boolean' &&
    isInt(d.sortOrder) && isInt(d.createdAt) && isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

function cleanBudget(raw: unknown): RestoreDoc | null {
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
    isInt(d.amountAgorot) && d.amountAgorot > 0 && d.amountAgorot <= MAX_AGOROT &&
    isInt(d.createdAt) && isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

function cleanTask(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, TASK_KEYS);
  if (!d) return null;
  const dateOk = typeof d.remindDate === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d.remindDate);
  const ok =
    isNonEmpty(d.id, 100) &&
    (d.scope === 'business' || d.scope === 'household') &&
    isNonEmpty(d.title, 200) &&
    typeof d.done === 'boolean' &&
    ['none', 'every-open', 'daily', 'date'].includes(d.remind as string) &&
    (d.remind === 'date' ? dateOk : d.remindDate === '') &&
    isInt(d.createdAt) && isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

function cleanItem(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, ITEM_KEYS);
  if (!d) return null;
  const ok =
    isNonEmpty(d.id, 100) &&
    (d.scope === 'business' || d.scope === 'household') &&
    isNonEmpty(d.name, 120) &&
    typeof d.bought === 'boolean' &&
    isInt(d.createdAt) && isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

function cleanSettings(raw: unknown): Obj | null {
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
    isInt(d.titheBps) && d.titheBps >= 0 && d.titheBps <= 10000 &&
    typeof d.countBusinessTithePayments === 'boolean' &&
    (d.businessTransferMode === 'positive-only' || d.businessTransferMode === 'allow-negative') &&
    isInt(d.updatedAt);
  return ok ? d : null;
}

/** תמונות מצורפות: מזהה המסמך הוא מזהה הפעולה. נשארות רק תמונות תקינות (1 עד 3). */
function cleanAttachmentDoc(raw: unknown): RestoreDoc | null {
  if (!isObj(raw) || !isNonEmpty(raw.id, 100)) return null;
  const images = cleanAttachments(raw.images);
  if (images.length === 0) return null;
  return { id: raw.id, data: { images, updatedAt: isInt(raw.updatedAt) ? raw.updatedAt : Date.now() } };
}

const LOGO_ID = /^logo_.{1,64}$/;

/** הגדרות נוספות (לא "main"): אותם כללים כמו ב-firestore.rules. מסמך לא מוכר נפסל. */
function cleanExtraSetting(raw: unknown): RestoreDoc | null {
  if (!isObj(raw) || typeof raw.id !== 'string') return null;
  const updatedAt = isInt(raw.updatedAt) ? raw.updatedAt : Date.now();
  if(raw.id==='chequeMode'&&typeof raw.automatic==='boolean')return {id:raw.id,data:{automatic:raw.automatic}};
  if((raw.kind==='cheque'||raw.kind==='postedCheque'||raw.kind==='returnedCheque')&&(raw.scope==='household'||raw.scope==='business')&&typeof raw.issued==='string'&&DATE_RE.test(raw.issued)){
    const t=cleanTransaction(raw.transaction);
    if(t&&raw.id==='cheque_'+t.id&&!t.id.includes('/')&&t.data.paymentMethod==='check')
      return {id:raw.id,data:{kind:raw.kind,scope:raw.scope,issued:raw.issued,transaction:t.data}};
    return null;
  }
  if (raw.id === 'paymentMethods') {
    const list = (v: unknown) => (Array.isArray(v) && v.length <= 12 && v.every((x) => isNonEmpty(x, 30)) ? (v as string[]) : null);
    const income = list(raw.income);
    const expense = list(raw.expense);
    return income && expense ? { id: raw.id, data: { income, expense, updatedAt } } : null;
  }
  if (raw.id === 'debtCategories') {
    const hidden = raw.hidden;
    return isDebtCatalog(hidden)
      ? { id: raw.id, data: { hidden, updatedAt } }
      : null;
  }
  if (LOGO_ID.test(raw.id)) return isLogoData(raw.data) ? { id: raw.id, data: { data: raw.data, updatedAt } } : null;
  return null;
}

function cleanList(raw: unknown, clean: (v: unknown) => RestoreDoc | null): { docs: RestoreDoc[]; invalid: number } {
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
    budgets: budgets.docs,
    tasks: tasks.docs,
    shoppingItems: shopping.docs,
    businessTransactions: business.docs,
    householdTransactions: household.docs,
    attachments: attachments.docs,
    extraSettings: extra.docs,
    settings,
    invalid:
      businesses.invalid + categories.invalid + debts.invalid + orders.invalid + budgets.invalid + tasks.invalid + shopping.invalid + business.invalid + household.invalid + attachments.invalid +
      (settingsDoc !== undefined && settings === null ? 1 : 0),
  };
  const total =
    plan.businesses.length + plan.categories.length + plan.debts.length + plan.standingOrders.length + plan.budgets.length + plan.tasks.length + plan.shoppingItems.length +
    plan.businessTransactions.length + plan.householdTransactions.length + plan.attachments.length + plan.extraSettings.length;
  if (total === 0 && !plan.settings) return { ok: false, error: 'בקובץ אין נתונים לשחזור.' };
  return { ok: true, plan };
}

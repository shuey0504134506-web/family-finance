import { convertAgorot, currencyOf, getCurrency, type CurrencyCode, type Rates } from './currency';
import { formatDisplayDate, todayIso } from './dates';
import type { Budget, TransactionRecord } from './types';

/**
 * המרה אוטומטית של פעולות במטבע זר למטבע הראשי, לפי שער יום הפעולה.
 * ההמרה נעשית בזמן הקריאה בלבד: בבסיס הנתונים נשמרים תמיד הסכום והמטבע המקוריים.
 */

function convertKnownAmount(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: Partial<Rates> | undefined,
): number | undefined {
  if (from === to) return amount;
  const fromRate = rates?.[from];
  const toRate = rates?.[to];
  if (typeof fromRate !== 'number' || !Number.isFinite(fromRate) || fromRate <= 0
    || typeof toRate !== 'number' || !Number.isFinite(toRate) || toRate <= 0) return undefined;
  return convertAgorot(amount, from, to, rates as Rates);
}

/** שווי הפעולה במטבע הראשי, או undefined אם הפעולה במטבע זר ועדיין אין שער ליום שלה. */
export function mainAmountOf(
  t: { currency?: TransactionRecord['currency']; amountAgorot: number },
  rates: Partial<Rates> | undefined,
): number | undefined {
  return convertKnownAmount(t.amountAgorot, currencyOf(t), getCurrency(), rates);
}

export interface Converted {
  /** לחישובים: פעולות במטבע הראשי, ובנוסף פעולות זרות שהומרו (הסכום כבר במטבע הראשי). */
  items: TransactionRecord[];
  /** לרשימות: כל הפעולות במטבע המקורי, וב-mainAgorot השווי שהומר. */
  all: TransactionRecord[];
}

export function applyConversion(
  all: readonly TransactionRecord[],
  ratesOf: (date: string) => Partial<Rates> | undefined,
): Converted {
  const items: TransactionRecord[] = [];
  const list: TransactionRecord[] = [];
  const main = getCurrency();
  for (const t of all) {
    if (currencyOf(t) === main) {
      items.push(t);
      list.push(t);
      continue;
    }
    const value = mainAmountOf(t, ratesOf(t.date));
    if (value === undefined) {
      list.push(t);
      continue;
    }
    list.push({ ...t, mainAgorot: value });
    items.push({ ...t, amountAgorot: value, currency: main });
  }
  return { items, all: list };
}

/** התאריכים שחסר להם שער: של פעולות במטבע זר. */
export function datesNeedingRates(all: readonly { date: string; currency?: TransactionRecord['currency'] }[]): string[] {
  const main = getCurrency();
  const dates = new Set<string>();
  for (const t of all) if (currencyOf(t) !== main) dates.add(t.date);
  return [...dates];
}

/**
 * תקציבים במטבע הראשי: תקציב שנקבע במטבע אחר מומר לפי השער הנתון (העדכני).
 * המסמך השמור לא משתנה. בלי שער, תקציב במטבע אחר מושמט במקום לנחש.
 */
export function convertBudgets(budgets: readonly Budget[], rates: Partial<Rates> | undefined): Budget[] {
  const main = getCurrency();
  const out: Budget[] = [];
  for (const b of budgets) {
    const from = currencyOf(b);
    if (from === main) {
      out.push(b);
      continue;
    }
    const value = convertKnownAmount(b.amountAgorot, from, main, rates);
    if (value !== undefined) out.push({ ...b, amountAgorot: value, currency: main });
  }
  return out;
}

/**
 * הערה ברשימה על פעולה שהומרה למטבע הראשי:
 * - פעולה שנרשמה לפני שהמטבע הראשי הוחלף: ההמרה נעשתה בהחלפה, ולכן "שונה ביום <יום ההחלפה>".
 * - פעולה שהוזנה באותו יום שבו התרחשה: "הומר ביום ההכנסה/ההוצאה".
 * - פעולה שהוזנה למפרע: "הומר לפי שער יום <תאריך הפעולה>".
 */
export function conversionNote(
  item: { date: string; createdAt: number },
  isIncome: boolean,
  currencyChangedAt?: number,
): string {
  const day = formatDisplayDate(item.date);
  if (currencyChangedAt !== undefined && item.createdAt < currencyChangedAt) {
    return `שונה ביום ${formatDisplayDate(todayIso(new Date(currencyChangedAt)))} לסכום`;
  }
  if (todayIso(new Date(item.createdAt)) === item.date) {
    return isIncome ? `הומר ביום ההכנסה (${day}) לסכום` : `הומר ביום ההוצאה (${day}) לסכום`;
  }
  return `הומר לפי שער יום ${day} לסכום`;
}

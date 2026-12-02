import { currencyOf, type CurrencyCode } from './currency';
import { addMonths, isValidIsoDate, parseYearMonth, yearMonthOfDate, type IsoDate } from './dates';
import { normalizeText } from './fuzzy';
import { dueDateIn, dueDatesUpTo } from './standingOrder';
import type { StandingOrder, Transaction, TransactionType } from './types';

export interface ForecastEntry {
  id: string;
  type: TransactionType;
  name: string;
  category: string;
  amountAgorot: number;
  currency: CurrencyCode;
  date?: IsoDate;
  source: 'entered' | 'order' | 'pattern' | 'category';
  interval?: number;
}

const total = (items: readonly Transaction[]) => items.reduce((sum, t) => sum + t.amountAgorot, 0);
const categoryKey = (t: Transaction) => JSON.stringify([t.type, currencyOf(t), t.categoryId]);
const merchantKey = (name: string, type: TransactionType, currency: CurrencyCode, categoryId: string) =>
  JSON.stringify([type, currency, categoryId, normalizeText(name)]);
const transactionKey = (t: Transaction) => merchantKey(t.counterparty, t.type, currencyOf(t), t.categoryId);

function groups<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const result = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const previous = result.get(k);
    if (previous) previous.push(item);
    else result.set(k, [item]);
  }
  return result;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Math.round((sorted[middle] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2);
}

function monthIndex(value: string): number {
  const { year, month } = parseYearMonth(value);
  return year * 12 + month;
}

function fromTransaction(t: Transaction, source: 'entered' | 'pattern' | 'category'): ForecastEntry {
  return {
    id: t.id,
    type: t.type,
    name: t.counterparty.trim() || t.categoryName,
    category: t.categoryName,
    currency: currencyOf(t),
    amountAgorot: t.amountAgorot,
    source,
  };
}

/** One scope and one current month. All estimates are calculated on the device. */
export function forecastCashFlow(transactions: readonly Transaction[], orders: readonly StandingOrder[], today: IsoDate): ForecastEntry[] {
  const month = yearMonthOfDate(today);
  const todayDay = Number(today.slice(-2));
  const byId = new Map(transactions.map(t => [t.id, t]));
  const records = [...byId.values()].filter(t => isValidIsoDate(t.date) && t.amountAgorot > 0 && Number.isSafeInteger(t.amountAgorot));
  const thisMonth = records.filter(t => t.date.startsWith(month));
  const planned = thisMonth.filter(t => t.date > today);
  const entries: ForecastEntry[] = planned.map(t => ({ ...fromTransaction(t, 'entered'), date: t.date }));
  const represented = new Set(orders.map(o => merchantKey(o.name, o.type, currencyOf(o), o.categoryId)));

  for (const order of orders) {
    const date = dueDatesUpTo(order, dueDateIn(month, 31)).find(due => due.startsWith(month));
    if (!date || thisMonth.some(t => t.standingOrderId === order.id || (
      transactionKey(t) === merchantKey(order.name, order.type, currencyOf(order), order.categoryId)
      && Math.abs(t.amountAgorot - order.amountAgorot) <= order.amountAgorot * 0.1
      && Math.abs(Number(t.date.slice(-2)) - Number(date.slice(-2))) <= 5
    ))) continue;
    entries.push({
      id: 'order:' + order.id, type: order.type, name: order.name, category: order.categoryName,
      amountAgorot: order.amountAgorot, currency: currencyOf(order), date, source: 'order',
    });
  }

  const historyStart = addMonths(month, -36) + '-01';
  const history = records.filter(t => t.date >= historyStart && t.date < month && !t.standingOrderId && !represented.has(transactionKey(t)));
  const patterns = new Set<string>();
  for (const [key, series] of groups(history.filter(t => t.counterparty.trim()), transactionKey)) {
    const months = [...groups(series, t => t.date.slice(0, 7))].sort(([a], [b]) => a.localeCompare(b));
    if (months.length < 2) continue;
    const recent = months.slice(-4);
    const gaps = recent.slice(1).map(([m], i) => monthIndex(m) - monthIndex(recent[i][0]));
    const interval = gaps[0];
    if (![1, 2, 3, 4, 6, 12].includes(interval) || gaps.some(gap => gap !== interval)
      || (interval !== 12 && recent.length < 3) || recent.some(([, rows]) => rows.length !== 1)) continue;

    const latest = recent[recent.length - 1][0];
    const sample = recent.map(([, rows]) => rows[0]);
    const days = sample.map(t => Number(t.date.slice(-2)));
    if (Math.max(...days) - Math.min(...days) > 10) continue;
    const expectedMonth = addMonths(latest, interval);
    if (expectedMonth >= month) patterns.add(key);
    if (expectedMonth !== month || thisMonth.some(t => transactionKey(t) === key)) continue;
    const date = dueDateIn(month, median(days));
    if (date < today) continue;
    const amounts = sample.map(t => t.amountAgorot);
    const expected = Math.max(...amounts) > 2 * median(amounts)
      ? median(amounts)
      : Math.round(amounts.reduce((sum, n) => sum + n, 0) / amounts.length);
    entries.push({ ...fromTransaction(sample[sample.length - 1], 'pattern'), id: 'pattern:' + key, amountAgorot: expected, date, interval });
  }

  if (today < dueDateIn(month, 31)) {
    const previousMonths = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 6));
    const firstRecorded = records.reduce((first, t) => t.date < first ? t.date : first, today);
    const comparisonMonths = previousMonths.filter(m => m > firstRecorded.slice(0, 7));
    const unclaimed = history.filter(t => !patterns.has(transactionKey(t)));
    const plannedUnclaimed = groups(planned.filter(t => !t.standingOrderId && !represented.has(transactionKey(t)) && !patterns.has(transactionKey(t))), categoryKey);
    for (const [key, series] of groups(unclaimed, categoryKey)) {
      const samples = comparisonMonths.map(m => total(series.filter(t => t.date.startsWith(m) && Number(t.date.slice(-2)) > todayDay)));
      if (samples.length < 3 || samples.filter(n => n > 0).length < Math.max(3, Math.ceil(samples.length / 2))) continue;
      const estimate = median(samples) - total(plannedUnclaimed.get(key) ?? []);
      if (estimate <= 0) continue;
      const t = series.reduce((latest, item) => item.date > latest.date ? item : latest);
      entries.push({ ...fromTransaction(t, 'category'), id: 'category:' + key, name: t.categoryName, amountAgorot: estimate });
    }
  }

  return entries.sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.name.localeCompare(b.name));
}

export function forecastTotals(entries: readonly ForecastEntry[]): Map<CurrencyCode, Record<TransactionType, number>> {
  const result = new Map<CurrencyCode, Record<TransactionType, number>>();
  for (const entry of entries) {
    const amounts = result.get(entry.currency) ?? { income: 0, expense: 0 };
    amounts[entry.type] += entry.amountAgorot;
    result.set(entry.currency, amounts);
  }
  return result;
}

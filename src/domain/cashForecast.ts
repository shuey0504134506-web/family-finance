import { currencyOf, type CurrencyCode } from './currency';
import { addMonths, isValidIsoDate, yearMonthOfDate, type IsoDate } from './dates';
import { normalizeText } from './fuzzy';
import { dueDateIn, dueDatesUpTo } from './standingOrder';
import { addForecastDays, forecastDayGap, hasForecastHolidayLabel } from './forecastCalendar';
import { median, projectSeries, type ProjectedOccurrence } from './forecastPatterns';
import type { StandingOrder, Transaction, TransactionType } from './types';

export interface ForecastEntry {
  id: string;
  type: TransactionType;
  name: string;
  category: string;
  amountAgorot: number;
  currency: CurrencyCode;
  date?: IsoDate;
  source: 'cheque' | 'loan' | 'entered' | 'order' | 'pattern' | 'category';
  interval?: number;
  intervalDays?: number;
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

/** Assign an actual transaction to the closest expected occurrence, at most once. */
function openOccurrences(expected: readonly ProjectedOccurrence[], posted: readonly Transaction[], today: IsoDate): ProjectedOccurrence[] {
  const matched = new Set<ProjectedOccurrence>();
  for (const row of posted) {
    const best = expected.filter(o => !matched.has(o) && Math.abs(forecastDayGap(o.date, row.date)) <= o.grace)
      .sort((a, b) => Math.abs(forecastDayGap(a.date, row.date)) - Math.abs(forecastDayGap(b.date, row.date)))[0];
    if (best) matched.add(best);
  }
  return expected.filter(o => !matched.has(o) && today <= addForecastDays(o.date, o.grace));
}

function addRefunds(entries: ForecastEntry[], history: readonly Transaction[], current: readonly Transaction[], today: string, patterned: Set<string>): void {
  const keys = (t: Transaction) => JSON.stringify([currencyOf(t), normalizeText(t.counterparty)]);
  for (const [key, series] of groups(history.filter(t => t.counterparty.trim()), keys)) {
    const credits = series.filter(t => t.type === 'income').sort((a, b) => a.date.localeCompare(b.date));
    const debits = series.filter(t => t.type === 'expense').sort((a, b) => b.date.localeCompare(a.date));
    // Only the last six pairs can contribute. With more than eight records
    // on either side the existing 75% acceptance threshold cannot be reached.
    const minimum = Math.max(3, Math.ceil(credits.length * 0.75), Math.ceil(debits.length * 0.75));
    if (minimum > Math.min(6, credits.length, debits.length)) continue;
    const consumed = new Set<string>();
    const pairs = credits.flatMap(credit => {
      const debit = debits.find(t => {
        const gap = forecastDayGap(t.date, credit.date);
        return !consumed.has(t.id) && gap >= 0 && gap <= 21 && credit.amountAgorot <= t.amountAgorot;
      });
      if (!debit) return [];
      consumed.add(debit.id);
      return [{ credit, lag: forecastDayGap(debit.date, credit.date), ratio: credit.amountAgorot / debit.amountAgorot }];
    }).slice(-6);
    if (pairs.length < minimum) continue;
    const sample = pairs[pairs.length - 1].credit;
    const lags = pairs.map(p => p.lag);
    const ratios = pairs.map(p => p.ratio);
    if (Math.max(...lags) - Math.min(...lags) > 6 || Math.max(...ratios) - Math.min(...ratios) > 0.15) continue;
    for (const credit of credits) patterned.add(transactionKey(credit));
    const ratio = ratios.reduce((sum, n) => sum + n, 0) / ratios.length;
    const expected = current.filter(t => t.type === 'expense' && keys(t) === key).map(t => ({
      date: addForecastDays(t.date, median(lags)),
      amount: Math.round(t.amountAgorot * ratio),
      grace: 3,
    })).filter(o => o.date.startsWith(today.slice(0, 7)) && o.amount > 0);
    const paid = current.filter(t => t.type === 'income' && keys(t) === key);
    for (const occurrence of openOccurrences(expected, paid, today)) {
      if (entries.some(e => e.type === 'income' && e.currency === currencyOf(sample) && normalizeText(e.name) === normalizeText(sample.counterparty)
        && e.date && Math.abs(forecastDayGap(e.date, occurrence.date)) <= occurrence.grace)) continue;
      entries.push({ ...fromTransaction(sample, 'pattern'), id: `refund:${key}:${occurrence.date}:${entries.length}`, date: occurrence.date, amountAgorot: occurrence.amount });
    }
  }
}

function addCategoryForecasts(entries: ForecastEntry[], history: readonly Transaction[], current: readonly Transaction[], records: readonly Transaction[], today: string): void {
  const month = today.slice(0, 7);
  if (today === dueDateIn(month, 31)) return;
  const todayDay = Number(today.slice(-2));
  const firstMonth = records.reduce((first, t) => t.date < first ? t.date : first, today).slice(0, 7);
  const previousMonths = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 6)).filter(m => m > firstMonth);
  const seasonMonths = [12, 24, 36].map(n => addMonths(month, -n)).filter(m => m > firstMonth);
  const currentByCategory = groups(current, categoryKey);
  for (const [key, series] of groups(history, categoryKey)) {
    const byMonth = groups(series, t => t.date.slice(0, 7));
    const afterDay = (t: Transaction) => Number(t.date.slice(-2)) > todayDay;
    const baseline = previousMonths.map(m => (byMonth.get(m) ?? []).filter(afterDay));
    const seasonal = seasonMonths.map(m => (byMonth.get(m) ?? []).filter(afterDay));
    const seasonalMedian = seasonal.length ? median(seasonal.map(total)) : 0;
    const baselineMedian = baseline.length ? median(baseline.map(total)) : 0;
    const useSeasonal = seasonal.filter(rows => rows.length).length >= 2 && seasonalMedian > baselineMedian * 1.25;
    if (!useSeasonal && baseline.filter(rows => rows.length).length < Math.max(3, Math.ceil(baseline.length / 2))) continue;
    const sample = useSeasonal ? seasonal : baseline;
    const sampleMonths = useSeasonal ? seasonMonths : previousMonths;
    const remaining = useSeasonal ? seasonalMedian : baselineMedian;
    const count = median(sample.map(m => m.length));
    const prices = sample.flat().map(t => t.amountAgorot);
    const estimate = count >= 2 ? Math.round((remaining + count * median(prices)) / 2) : remaining;
    const already = currentByCategory.get(key) ?? [];
    const historicalEarly = median(sampleMonths.map(m => total((byMonth.get(m) ?? []).filter(t => !afterDay(t)))));
    const excessActual = Math.max(0, total(already.filter(t => t.date <= today)) - historicalEarly);
    const amount = estimate - excessActual - total(already.filter(t => t.date > today));
    if (amount <= 0) continue;
    const t = series.reduce((latest, item) => item.date > latest.date ? item : latest);
    entries.push({ ...fromTransaction(t, 'category'), id: 'category:' + key, name: t.categoryName, amountAgorot: amount });
  }
}

/** One scope and one current month. All estimates are calculated on the device. */
export function forecastCashFlow(transactions: readonly Transaction[], orders: readonly StandingOrder[], today: IsoDate): ForecastEntry[] {
  const month = yearMonthOfDate(today);
  const byId = new Map(transactions.map(t => [t.id, t]));
  const records = [...byId.values()].filter(t => isValidIsoDate(t.date) && t.amountAgorot > 0 && Number.isSafeInteger(t.amountAgorot));
  const thisMonth = records.filter(t => t.date.startsWith(month));
  const planned = thisMonth.filter(t => t.date > today);
  const entries: ForecastEntry[] = planned.map(t => ({ ...fromTransaction(t, 'entered'), date: t.date }));
  const represented = new Set<string>();

  const monthEnd = dueDateIn(month, 31);
  const nearStart = addForecastDays(month + '-01', -7);
  const nearEnd = addForecastDays(monthEnd, 7);
  const refundStart = addForecastDays(month + '-01', -21);
  const postedOrders = new Set(thisMonth.map(t => t.standingOrderId));
  const currentMerchants = groups(thisMonth, transactionKey);

  for (const order of orders) {
    const key = merchantKey(order.name, order.type, currencyOf(order), order.categoryId);
    represented.add(key);
    const date = dueDatesUpTo(order, monthEnd).find(due => due.startsWith(month));
    if (!date || today > addForecastDays(date, 3) || postedOrders.has(order.id) ||
        currentMerchants.get(key)?.some(t => Math.abs(forecastDayGap(date, t.date)) <= 3
          && Math.abs(t.amountAgorot - order.amountAgorot) <= order.amountAgorot * 0.2)) continue;
    entries.push({
      id: 'order:' + order.id, type: order.type, name: order.name, category: order.categoryName,
      amountAgorot: order.amountAgorot, currency: currencyOf(order), date, source: 'order',
    });
  }

  const historyStart = addMonths(month, -36) + '-01';
  const history = records.filter(t => t.date >= historyStart && t.date < month && !t.standingOrderId && !represented.has(transactionKey(t)));
  const postedNearMonth = groups(records.filter(t => t.date >= nearStart && t.date <= nearEnd), transactionKey);
  const patterned = new Set<string>();
  for (const [key, series] of groups(history.filter(t => t.counterparty.trim() || hasForecastHolidayLabel(`${t.categoryName} ${t.note}`)), transactionKey)) {
    const sorted = [...series].sort((a, b) => a.date.localeCompare(b.date));
    const expected = projectSeries(sorted, month);
    if (expected === null) continue;
    patterned.add(key);
    const last = sorted[sorted.length - 1];
    for (const occurrence of openOccurrences(expected, postedNearMonth.get(key) ?? [], today)) {
      entries.push({
        ...fromTransaction(last, 'pattern'), id: `pattern:${key}:${occurrence.date}`,
        amountAgorot: occurrence.amount, date: occurrence.date, interval: occurrence.interval, intervalDays: occurrence.intervalDays,
      });
    }
  }

  const unclaimed = (t: Transaction) => {
    if (t.standingOrderId) return false;
    const key = transactionKey(t);
    return !represented.has(key) && !patterned.has(key);
  };
  addRefunds(entries, history, records.filter(t => t.date >= refundStart && t.date <= monthEnd), today, patterned);
  addCategoryForecasts(entries, history.filter(unclaimed), thisMonth.filter(unclaimed), records, today);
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

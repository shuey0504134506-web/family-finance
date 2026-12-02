import type { Transaction } from './types';
import { addMonths, monthDateRange } from './dates';
import { dueDateIn } from './standingOrder';
import { addForecastDays, forecastDayGap, forecastHolidays, nearestForecastHoliday, shiftBusinessDay } from './forecastCalendar';

export interface ProjectedOccurrence {
  date: string;
  amount: number;
  grace: number;
  interval?: number;
  intervalDays?: number;
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Math.round((sorted[middle] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2);
}

export function typicalAmount(values: readonly number[]): number {
  const middle = median(values);
  const rising = values.length >= 4 && values.slice(1).every((value, i) => value > values[i]);
  const falling = values.length >= 4 && values.slice(1).every((value, i) => value < values[i]);
  if (Math.max(...values) > 2 * middle) return middle;
  if ((rising || falling) && Math.abs(values[values.length - 1] - values[0]) >= middle * 0.1) {
    const steps = values.slice(1).map((value, i) => value - values[i]);
    return Math.max(1, values[values.length - 1] + median(steps));
  }
  return Math.round(values.reduce((sum, n) => sum + n, 0) / values.length);
}

export function installmentLabel(note: string): { index: number; count: number } | null {
  const match = /(?:תשלום|תשלומים|installment)\s*(\d{1,3})\s*(?:מתוך|of|\/)\s*(\d{1,3})(?!\d)/iu.exec(note);
  if (!match) return null;
  const index = Number(match[1]);
  const count = Number(match[2]);
  return index >= 1 && index <= count && count >= 2 ? { index, count } : null;
}

export function monthlyDay(month: string, series: readonly Transaction[]): string {
  const day = median(series.map(t => Number(t.date.slice(-2))));
  const raw = dueDateIn(month, day);
  // Adopt an observed business-day convention only if it explains more actual dates than a fixed day.
  let best = series.filter(t => t.date === dueDateIn(t.date.slice(0, 7), day)).length;
  let result = raw;
  for (const direction of [-1, 1] as const) {
    const score = series.filter(t => t.date === shiftBusinessDay(dueDateIn(t.date.slice(0, 7), day), direction)).length;
    if (score > best && score >= Math.ceil(series.length * 0.75)) {
      best = score;
      result = shiftBusinessDay(raw, direction);
    }
  }
  return result;
}

/** At most one calendar cadence per series. Input is sorted chronologically. */
export function projectSeries(series: readonly Transaction[], month: string): ProjectedOccurrence[] | null {
  const recent = series.slice(-5);
  const last = recent[recent.length - 1];
  const amounts = recent.map(t => t.amountAgorot);
  const counted = series.filter(t => installmentLabel(t.note) !== null).slice(-2);
  if (counted.length === 2 && counted[1].id === last.id) {
    const a = installmentLabel(counted[0].note)!;
    const b = installmentLabel(counted[1].note)!;
    if (b.count === a.count && b.index === a.index + 1 && addMonths(counted[0].date.slice(0, 7), 1) === last.date.slice(0, 7)) {
      const next = addMonths(last.date.slice(0, 7), 1);
      return b.index === b.count || next !== month ? [] :
        [{ date: monthlyDay(next, counted), amount: typicalAmount(counted.map(t => t.amountAgorot)), interval: 1, grace: 3 }];
    }
  }

  const { start, end } = monthDateRange(month);
  if (recent.length >= 4) {
    const gaps = recent.slice(1).map((t, i) => forecastDayGap(recent[i].date, t.date));
    const intervalDays = [7, 14].find(interval => gaps.every(gap => Math.abs(gap - interval) <= 1));
    if (intervalDays) {
      if (forecastDayGap(last.date, start) > intervalDays + 2) return [];
      const entries: ProjectedOccurrence[] = [];
      for (let date = addForecastDays(last.date, intervalDays); date <= end; date = addForecastDays(date, intervalDays)) {
        if (date >= start) entries.push({ date, amount: typicalAmount(amounts), intervalDays, grace: 2 });
      }
      return entries;
    }
  }

  if (recent.length < 2) return null;
  const holidayHistory = recent.map(t => ({
    t,
    holiday: nearestForecastHoliday(t.date, `${t.categoryName} ${t.counterparty} ${t.note}`),
  }));
  const holiday = holidayHistory[0].holiday;
  if (holiday && holidayHistory.every(row => row.holiday?.id === holiday.id)
    && new Set(holidayHistory.map(row => row.holiday!.date)).size === holidayHistory.length) {
    const offsets = holidayHistory.map(row => forecastDayGap(row.holiday!.date, row.t.date));
    const year = Number(month.slice(0, 4));
    return [year - 1, year, year + 1].flatMap(y => forecastHolidays(y))
      .filter(h => h.id === holiday.id && h.date > holidayHistory[holidayHistory.length - 1].holiday!.date)
      .map(h => addForecastDays(h.date, median(offsets)))
      .filter(date => date.startsWith(month))
      .map(date => ({ date, amount: typicalAmount(amounts), grace: 4 }));
  }

  const monthly = recent.slice(-4);
  const months = monthly.map(t => t.date.slice(0, 7));
  const gaps = [1, 2, 3, 4, 6, 12].find(interval =>
    (interval === 12 || months.length >= 3) && months.slice(1).every((m, i) => m === addMonths(months[i], interval)));
  if (!gaps) return null;
  const days = monthly.map(t => Number(t.date.slice(-2)));
  if (Math.max(...days) - Math.min(...days) > 10) return null;
  const next = addMonths(last.date.slice(0, 7), gaps);
  // Adjacent months matter when the observed business-day adjustment crosses a month boundary.
  const date = monthlyDay(next, monthly);
  return date.startsWith(month) ? [{ date, amount: typicalAmount(monthly.map(t => t.amountAgorot)), interval: gaps, grace: 3 }] : [];
}

import type { IsoDate } from './dates';

const DAY_MS = 86400000;
const utc = (iso: IsoDate) => Date.parse(iso + 'T00:00:00Z');

export const addForecastDays = (iso: IsoDate, days: number): IsoDate =>
  new Date(utc(iso) + days * DAY_MS).toISOString().slice(0, 10);

export const forecastDayGap = (from: IsoDate, to: IsoDate): number => (utc(to) - utc(from)) / DAY_MS;

const hebrew = new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', timeZone: 'UTC' });

const holidays = [
  { id: 'rosh', month: 'Tishri', day: 1, closed: 2, label: /ראש השנה/ },
  { id: 'kippur', month: 'Tishri', day: 10, closed: 1, label: /יום כיפור|יום הכיפורים/ },
  { id: 'sukkot', month: 'Tishri', day: 15, closed: 1, label: /סוכות|סכות/ },
  { id: 'atzeret', month: 'Tishri', day: 22, closed: 1, label: /שמחת תורה|שמיני עצרת/ },
  { id: 'hanukkah', month: 'Kislev', day: 25, closed: 0, label: /חנוכה/ },
  { id: 'purim', month: 'Adar', day: 14, closed: 0, label: /פורים/ },
  { id: 'pesach', month: 'Nisan', day: 15, closed: 1, label: /פסח/ },
  { id: 'pesach-end', month: 'Nisan', day: 21, closed: 1, label: /שביעי של פסח/ },
  { id: 'shavuot', month: 'Sivan', day: 6, closed: 1, label: /שבועות/ },
];

type HolidayDate = { id: string; date: IsoDate; closed: number; label: RegExp };
const calendar = new Map<number, HolidayDate[]>();

export function forecastHolidays(year: number): readonly HolidayDate[] {
  const cached = calendar.get(year);
  if (cached) return cached;
  const days: HolidayDate[] = [];
  for (let date = `${year}-01-01`; date.startsWith(String(year)); date = addForecastDays(date, 1)) {
    const [day, name] = hebrew.format(new Date(utc(date))).split(' ', 2);
    const month = name === 'Adar' ? hebrew.format(new Date(utc(date))).replace(/^\d+ /, '') : name;
    const holiday = holidays.find(h => (h.month === month || (h.id === 'purim' && month === 'Adar II')) && h.day === Number(day));
    if (holiday) days.push({ ...holiday, date });
  }
  calendar.set(year, days);
  return days;
}

const genericHoliday = /(?:^|\s)(?:חג|חגים)(?:\s|$)/;
export const hasForecastHolidayLabel = (text: string) => genericHoliday.test(text) || holidays.some(h => h.label.test(text));

export function nearestForecastHoliday(date: IsoDate, text: string): HolidayDate | undefined {
  if (!hasForecastHolidayLabel(text)) return undefined;
  const year = Number(date.slice(0, 4));
  const matches = [year - 1, year, year + 1].flatMap(y => forecastHolidays(y))
    .filter(h => forecastDayGap(h.date, date) >= -21 && forecastDayGap(h.date, date) <= 7);
  const explicit = matches.filter(h => h.label.test(text));
  const candidates = explicit.length ? explicit : genericHoliday.test(text) ? matches : [];
  return candidates.sort((a, b) => Math.abs(forecastDayGap(a.date, date)) - Math.abs(forecastDayGap(b.date, date)))[0];
}

export function shiftBusinessDay(date: IsoDate, direction: -1 | 1): IsoDate {
  let result = date;
  for (;;) {
    const weekday = new Date(utc(result)).getUTCDay();
    const year = Number(result.slice(0, 4));
    const closed = [year - 1, year].some(y => forecastHolidays(y).some(h => {
      const day = forecastDayGap(h.date, result);
      return day >= 0 && day < h.closed;
    }));
    if (weekday !== 5 && weekday !== 6 && !closed) return result;
    result = addForecastDays(result, direction);
  }
}

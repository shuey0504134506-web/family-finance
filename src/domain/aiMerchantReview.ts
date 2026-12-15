import type { AiMessage } from './aiChats';
import type { CurrencyCode } from './currency';
import { addMonths, formatDisplayDate } from './dates';
import { paymentLabelOf } from './payment';
import type { Transaction } from './types';

type Period = 'selected' | 'current' | 'previous' | `${number}-${number}`;
type MerchantQuery = { merchant: string; period: Period; detail: boolean };

const detailRequest = /^(?:(?:ת?פרט(?:י)?|פירוט|(?:תראה|תראי|הצג|הציגי)|רשימת)(?: לי)?(?: (?:את )?(?:כל )?(?:ההוצאות|העסקאות|הפעולות|הרכישות))?|(?:list|show)(?: me)?(?: (?:all |the )?(?:expenses|transactions|purchases|details))?|break it down)$/iu;
const retryRequest = /^(?:מה קרה|לא הבנתי|התשובה נקטעה|תמשיך|תמשיכי|continue|what happened)$/iu;
const cleanQuestion = (q: string) => q.trim().replace(/[?!.]+$/u, '').replace(/\s+/gu, ' ');

function directMerchantQuery(question: string): MerchantQuery | null {
  const he = question.match(/^(כמה (?:הוצאתי|הוצאנו|שילמתי|שילמנו)|(?:ת?פרט(?:י)?(?: לי)?(?: את)?|פירוט) (?:ההוצאות|העסקאות|הרכישות)) (?:ב[־-]?|אצל |ל[־-]?)(.+)$/iu);
  const en = question.match(/^(how much did (?:i|we) (?:spend|pay)|(?:list|show) (?:the )?(?:expenses|transactions|purchases)) (?:at|to) (.+)$/iu);
  const match = he ?? en;
  if (!match) return null;
  const tail = match[2].match(/^(.+?)(?: (החודש(?: הזה)?|בחודש (?:הקודם|שעבר)|this month|last month|(?:ב-?|in )?\d{4}-(?:0[1-9]|1[0-2])))?$/iu);
  if (!tail) return null;
  const [, merchant, date = ''] = tail;
  if (merchant.length > 100 || /\b(?:and|or|since|during|between)\b|(?:^| )(?:או|בין|ואצל|מאז|מתחילת|בשנת|בשנה|בשבוע|בחודש|בינואר|בפברואר|במרץ|באפריל|במאי|ביוני|ביולי|באוגוסט|בספטמבר|באוקטובר|בנובמבר|בדצמבר)(?: |$)/iu.test(merchant)) return null;
  const iso = date.match(/\d{4}-\d{2}/)?.[0] as Period | undefined;
  const period = iso ?? (/שעבר|הקודם|last month/iu.test(date) ? 'previous' : date ? 'current' : 'selected');
  return { merchant, period, detail: !/^(?:כמה|how much)/iu.test(match[1]) };
}

export function merchantExpenseQuestion(question: string, history: readonly AiMessage[]): MerchantQuery | null {
  const q = cleanQuestion(question);
  const direct = directMerchantQuery(q);
  if (direct) return direct;
  const detail = detailRequest.test(q);
  if (!detail && !retryRequest.test(q)) return null;
  let wantsDetails = detail;
  for (const message of history.slice(-10).reverse()) {
    if (message.role !== 'user') continue;
    const previous = cleanQuestion(message.text);
    if (detailRequest.test(previous)) { wantsDetails = true; continue; }
    if (retryRequest.test(previous)) continue;
    const anchor = directMerchantQuery(previous);
    return anchor ? { ...anchor, detail: wantsDetails || anchor.detail } : null;
  }
  return null;
}

const normalizeMerchant = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function inlineText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim().slice(0, 100)
    .replace(/[[\]*_`|<>]/gu, '');
}

export function answerMerchantExpenses(
  query: MerchantQuery,
  items: readonly Transaction[],
  selectedMonth: string,
  today: string,
  currency: CurrencyCode,
  lang: string,
  missingConversions: boolean,
): string | null {
  const name = normalizeMerchant(query.merchant);
  if (!name) return null;
  const currentMonth = today.slice(0, 7);
  const month = query.period === 'selected' ? selectedMonth
    : query.period === 'current' ? currentMonth
    : query.period === 'previous' ? addMonths(currentMonth, -1) : query.period;
  const rows = items.filter(t => t.type === 'expense' && t.yearMonth === month
    && ` ${normalizeMerchant(t.counterparty ?? '')} `.includes(` ${name} `))
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!rows.length) return null;
  const locale = lang === 'en' ? 'en' : 'he-IL';
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
  const amount = (minor: number) => format.format(minor / 100);
  const period = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${month}-01T00:00:00Z`));
  const merchant = inlineText(query.merchant);
  const sum = amount(rows.reduce((total, row) => total + row.amountAgorot, 0));
  const intro = lang === 'en'
    ? `**${merchant} · ${period}**\n\n${rows.length} recorded purchases totaling **${sum}**.`
    : `**${merchant} · ${period}**\n\n${rows.length} רכישות מתועדות בסכום כולל של **${sum}**.`;
  const shown = query.detail ? rows.slice(0, 15) : [];
  const details = shown.map(row => {
    const fields = [row.categoryName, paymentLabelOf(row), row.note].map(value => inlineText(value ?? '')).filter(Boolean);
    return `- **${formatDisplayDate(row.date)}** · ${amount(row.amountAgorot)}${fields.length ? ' · ' + fields.join(' · ') : ''}`;
  });
  const limit = query.detail && shown.length < rows.length
    ? (lang === 'en' ? `Showing ${shown.length} of ${rows.length} purchases.` : `מוצגות ${shown.length} מתוך ${rows.length} רכישות.`) : '';
  const coverage = missingConversions ? (lang === 'en'
    ? 'Some foreign-currency transactions were excluded because conversion rates were unavailable.'
    : 'פעולות במטבע זר ללא שער המרה זמין לא נכללו.') : '';
  return [intro, details.join('\n'), limit, coverage].filter(Boolean).join('\n\n');
}

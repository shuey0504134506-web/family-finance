// Only explicit, single-metric questions whose data source has a complete aggregate.
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR = /^(?:כמה (?:הוצאתי|הכנסתי)|מה סך (?:ההוצאות|ההכנסות)) ב(?:שנת |שנה )?(\d{4})$/u;
const DAILY = /^(?:עדכון יומי|מה קרה היום|מה (?:המצב|חדש) היום|כמה (?:הכנסתי|הוצאתי) היום)$/u;
const SAVINGS = /^(?:מה יעד החיסכון|כמה חסר ליעד החיסכון)(?: החודש)?$/u;
const SIMPLE = /^(?:כמה (?:סך הכל |בסך הכול )?(?:הוצאתי|הכנסתי)|מה (?:סך )?(?:ההוצאות|ההכנסות|היתרה))(?: (?:ב?החודש(?: הזה)?|בחודש (?:הקודם|שעבר)|ב-?\d{4}-\d{2}))?$/u;
const validMoney = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e12;

export function exactReview(summary, question, lang = 'he') {
  if (!summary || lang === 'en') return null;
  const q = String(question).normalize('NFKC').trim().replace(/[?!.]+$/, '').replace(/\s+/g, ' ');
  const year = q.match(YEAR)?.[1];
  const saving = SAVINGS.test(q);
  const daily = DAILY.test(q);
  if (!year && !saving && !daily && !SIMPLE.test(q)) return null;
  const omitted = Array.isArray(summary.coverage?.omitted) ? summary.coverage.omitted : [];
  const currency = summary.currency ?? 'ILS';
  if (!['ILS', 'USD', 'EUR', 'GBP'].includes(currency)) return null;
  const format = (value) => new Intl.NumberFormat('he-IL', { style: 'currency', currency }).format(value / 100);
  const minor = (value) => Math.round(value * 100);
  const limitation = summary.omittedForeignTransactions > 0 ? ' חלק מהפעולות במטבע זר לא נכללו בגלל שערי המרה חסרים.' : '';
  if (daily) {
    const totals = summary.todayTotals;
    if (!totals || omitted.includes('todayTotals') || totals.date !== summary.today
      || !/^\d{4}-\d{2}-\d{2}$/.test(totals.date) || !Number.isSafeInteger(totals.count)
      || totals.count < 0 || !validMoney(totals.expenses) || !validMoney(totals.income)) return null;
    const income = minor(totals.income);
    const expenses = minor(totals.expenses);
    const details = q.startsWith('כמה הוצאתי') ? `הוצאות: ${format(expenses)}.`
      : q.startsWith('כמה הכנסתי') ? `הכנסות: ${format(income)}.`
        : `הכנסות: ${format(income)}. הוצאות: ${format(expenses)}. הפרש: ${format(income - expenses)}.`;
    return `${totals.date}, ${totals.count} פעולות מתועדות. ${details}${limitation}`;
  }
  if (year) {
    const rows = Array.isArray(summary.yearlyTotals) ? summary.yearlyTotals.filter(row => String(row?.year) === year) : [];
    const field = /הוצאתי|הוצאות/.test(q) ? 'expenses' : 'income';
    if (rows.length !== 1 || omitted.includes('yearlyTotals') || !validMoney(rows[0][field])) return null;
    return `${field === 'expenses' ? 'הוצאות' : 'הכנסות'} בשנת ${year}: ${format(minor(rows[0][field]))}. לפי הסיכום השנתי הזמין של החשבון שנבחר.${limitation}`;
  }
  const previousMonth = /בחודש (?:הקודם|שעבר)$/.test(q);
  const mentionsCurrentMonth = /החודש(?: הזה)?$/.test(q);
  const referenceMonth = /^\d{4}-\d{2}-\d{2}$/.test(summary.today ?? '') ? summary.today.slice(0, 7) : null;
  let month = q.match(/\d{4}-\d{2}/)?.[0]
    ?? (previousMonth || mentionsCurrentMonth ? referenceMonth : summary.selectedMonth);
  if (!MONTH.test(month ?? '')) return null;
  if (previousMonth) {
    const [year, number] = month.split('-').map(Number);
    month = number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, '0')}`;
  }
  const rows = Array.isArray(summary.monthlyTotals) ? summary.monthlyTotals.filter(r => r?.month === month) : [];
  if (rows.length !== 1 || omitted.includes('monthlyTotals')) return null;
  const row = rows[0];
  if (saving) {
    const goal = summary.monthlySavingsGoal;
    if (!validMoney(goal) || goal < 0 || !validMoney(row.balance)) return null;
    const gap = Math.max(0, minor(goal) - minor(row.balance));
    return `יעד החיסכון ב-${month}: ${format(minor(goal))}. פער מול העודף החשבונאי: ${format(gap)}. החישוב מבוסס על ההפרש בין הכנסות להוצאות; הוא אינו מודד הפקדות לחיסכון.${limitation}`;
  }
  const field = /הוצאתי|הוצאות/.test(q) ? 'expenses' : /הכנסתי|הכנסות/.test(q) ? 'income' : 'balance';
  if (!validMoney(row[field])) return null;
  const label = { expenses: 'הוצאות', income: 'הכנסות', balance: 'הפרש הכנסות והוצאות' }[field];
  return `${label} ב-${month}: ${format(minor(row[field]))}. לפי הסיכום החודשי של החשבון שנבחר.${limitation}`;
}

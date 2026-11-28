import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from './local-analysis.mjs';
test('casual status uses the actual date totals rather than literal expense matches', () => {
  const answer = analyze({todayTotals:{date:'2026-11-28',income:30,expenses:12,count:2},matchedExpenseTotals:[{amount:320}]}, 'מה המצב');
  assert.match(answer,/2026-11-28/);
  assert.match(answer,/12/);
  assert.doesNotMatch(answer,/320/);
});

test('short debt item follow-up reads the named open debt, not unrelated expense notes', () => {
  const s = { debts: [
    { name: 'גמח ירקות', direction: 'אני חייב', amount: .01, paid: 0, note: '4 תפוחי אדמה', date: '2026-11-28' },
    { name: 'חנות אחרת', direction: 'אני חייב', amount: 100, paid: 0, note: 'לחם' },
    { name: 'גמח ירקות', direction: 'אני חייב', amount: 10, paid: 10, note: 'עגבניות' },
  ] };
  const answer = analyze(s, 'איזה מצרכים', [{ role: 'user', text: 'מה אני חייב לגמח ירקות?' }]);
  assert.match(answer, /4 תפוחי אדמה/);
  assert.doesNotMatch(answer, /לחם|עגבניות/);
});
const summary = { selectedMonth: '2026-01', monthlySavingsGoal: 100, monthlyTotals: [{month:'2025-12',income:200,expenses:50},{month:'2026-01',income:120.33,expenses:20.11}] };
test('precise integer-cent balance and previous month', () => {
  const answer = analyze(summary, 'סיכום החודש');
  assert.match(answer, /100\.22/);
  assert.match(answer, /29\.89/);
  assert.match(answer, /היעד הושג/);
});
test('topic expense query answers only matching transactions',()=>{
  const s={...summary, selectedMonthTransactions:'2026-01-01|E|10|מזון|shop|אשראי|לכבוד שבת\n2026-01-02|E|20|מזון|shop|אשראי|רגיל'};
  const answer=analyze(s,'כמה הוצאתי לכבוד שבת החודש?');
  assert.match(answer,/10\.00/);assert.doesNotMatch(answer,/סיכום מקומי/);
  assert.match(analyze(s,'כמה הוצאתי על דלק החודש?'),/לא נמצאו/);
});
test('missing month never invents totals', () => assert.match(analyze(summary, 'סיכום חודש 2026-02'), /אין נתונים/));
test('previous month and primary currency are respected', () => {
  const previous = analyze({...summary, currency: 'USD', omittedForeignTransactions: 1}, 'סיכום בחודש הקודם');
  assert.match(previous, /2025-12/);
  assert.match(previous, /\$/);
  assert.doesNotMatch(previous, /₪/);
  assert.match(previous, /שער ההמרה חסר/);
});
test('payment method ranking and follow-up', () => {
  const s = {...summary,selectedMonthTransactions:'2026-01-01|E|10|food|shop|אשראי|\n2026-01-02|E|20|food|shop|אשראי|\n2026-01-03|E|90|food|shop|מזומן|'};
  const q = 'איזו צורת תשלום אני משתמש בה הכי הרבה?';
  assert.match(analyze(s,q), /הוא אשראי/);
  assert.match(analyze(s,'למה',[{role:'user',text:q}]), /2 פעולות/);
});

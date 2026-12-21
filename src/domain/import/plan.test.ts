import {applyMerchantCategory,assignMissingCategories,selectReviewedRows} from './review';
import { describe, expect, it } from 'vitest';
import { buildImportTransactions, defaultChoice, defaultSelected, matchKey, reviewChoice, planRows, rowProblem } from './plan';
import type { ImportRow } from './parse';

const cats = [
  { id: 'food', name: 'מזון', type: 'expense' as const },
  { id: 'sal', name: 'משכורת', type: 'income' as const },
];
const row = (o: Partial<ImportRow> = {}): ImportRow => ({
  key: 'k1', sheet: 's', line: 2, date: '2026-10-05', type: 'expense', amountAgorot: 12050, currency: 'ILS', name: 'שופרסל דיל',
  details: '', card: '1234', issuerCategory: '', payment: 'credit', cardLumpSum: false, pending: false, refund: false, ...o,
});
const history = [
  { id: 'h1', type: 'expense' as const, amountAgorot: 9000, date: '2026-09-01', counterparty: 'שופרסל', paymentMethod: 'credit' as const, categoryId: 'food' },
];

describe('planRows', () => {
  it('מציע קטגוריה מההיסטוריה ומסמן שורה רגילה לייבוא', () => {
    const [p] = planRows([row()], 'household', history, cats);
    expect(p!.suggested).toEqual({ categoryId: 'food', source: 'history' });
    expect(defaultSelected(p!)).toBe(true);
    expect(p!.id).toMatch(/^imp-/);
  });
  it('כפילות סבירה לא מסומנת', () => {
    const dup = { ...history[0]!, id: 'x', amountAgorot: 12050, date: '2026-10-05', counterparty: 'שופרסל דיל' };
    const [p] = planRows([row()], 'household', [dup], cats);
    expect(p!.match.level).toBe('likely');
    expect(defaultSelected(p!)).toBe(false);
  });
  it('חיוב כרטיס מסכם, ממתין ומטבע לא נתמך לא מסומנים', () => {
    for (const o of [{ cardLumpSum: true }, { pending: true }, { currency: null }]) {
      const [p] = planRows([row(o as never)], 'household', [], cats);
      expect(defaultSelected(p!)).toBe(false);
    }
  });
});

describe('בניית פעולות', () => {
  it('בונה פעולה תקינה עם מזהה יציב והערה', () => {
    const [p] = planRows([row({ details: 'מקור: 100.00 USD' })], 'household', history, cats);
    const choice = defaultChoice(p!);
    const [t] = buildImportTransactions([{ planned: p!, choice }], { categories: cats, now: 1000 });
    expect(t).toMatchObject({
      id: p!.id, type: 'expense', amountAgorot: 12050, date: '2026-10-05', yearMonth: '2026-10', counterparty: 'שופרסל דיל',
      categoryId: 'food', categoryName: 'מזון', paymentMethod: 'credit', note: 'מקור: 100.00 USD · כרטיס 1234',
    });
    expect(t!.currency).toBeUndefined(); // שקל נשמר בלי שדה מטבע
  });
  it('שורה לא מסומנת או בלי קטגוריה לא נשמרת', () => {
    const [p] = planRows([row({ name: 'חנות חדשה' })], 'household', [], cats);
    const choice = defaultChoice(p!);
    expect(rowProblem(p!, choice, new Set(['food']))).toBe('חסרה קטגוריה');
    expect(buildImportTransactions([{ planned: p!, choice: { ...choice, selected: true } }], { categories: cats, now: 1 })).toEqual([]);
    expect(buildImportTransactions([{ planned: p!, choice: { ...choice, categoryId: 'food', selected: false } }], { categories: cats, now: 1 })).toEqual([]);
  });
  it('מטבע זר נשמר עם שדה מטבע, ועסק נוסף עם businessId', () => {
    const [p] = planRows([row({ currency: 'USD' })], 'business.b2', [], cats);
    const [t] = buildImportTransactions([{ planned: p!, choice: { ...defaultChoice(p!), categoryId: 'food', selected: true } }], { categories: cats, now: 1, businessId: 'b2' });
    expect(t).toMatchObject({ currency: 'USD', businessId: 'b2' });
  });
  it('הכנסה: זיכוי מסומן בהערה', () => {
    const [p] = planRows([row({ type: 'income', refund: true, name: 'החזר' })], 'household', [], cats);
    const [t] = buildImportTransactions([{ planned: p!, choice: { ...defaultChoice(p!), categoryId: 'sal', selected: true } }], { categories: cats, now: 1 });
    expect(t).toMatchObject({ type: 'income', note: 'כרטיס 1234 · זיכוי' });
  });
});

describe('safe review', () => {
  it('keeps the source ID and saves edited merchant and ISO date', () => {
    const original = row({ details: 'מקור: בדיקה' });
    const [p] = planRows([{ ...original, name: 'חנות בדיקה', date: '2026-05-10' }], 'household', [], cats);
    const [old] = planRows([original], 'household', [], cats);
    expect(p!.id).toBe(old!.id);
    const [t] = buildImportTransactions([{ planned: p!, choice: { ...defaultChoice(p!), categoryId: 'food', selected: true } }], { categories: cats, now: 1 });
    expect(t).toMatchObject({ counterparty: 'חנות בדיקה', date: '2026-05-10', yearMonth: '2026-05', note: 'מקור: בדיקה · כרטיס 1234' });
  });
  it('rejects an invalid date and prevents reimport from overwriting an existing ID', () => {
    const [p] = planRows([row({ date: '' })], 'household', [], cats);
    const choice = { ...defaultChoice(p!), categoryId: 'food', selected: true };
    expect(rowProblem(p!, choice, new Set(['food']))).toBeTruthy();
    expect(buildImportTransactions([{ planned: p!, choice }], { categories: cats, now: 1 })).toEqual([]);
    const [existing] = planRows([row()], 'household', [{ ...history[0]!, id: p!.id }], cats);
    expect(buildImportTransactions([{ planned: existing!, choice }], { categories: cats, now: 1 })).toEqual([]);
  });
});

it('requires a decision when a selected 42 ILS row moves from the 17th to the 3rd', () => {
  const manual = { ...history[0]!, counterparty: 'חנות דמה', date: '2026-12-03', amountAgorot: 4200 };
  const edited = (day: string, name = manual.counterparty) =>
    planRows([row({ name, amountAgorot: 4200, date: '2026-12-' + day })], 'household', [manual], cats)[0]!;
  const original = defaultChoice(edited('17'));
  expect(original.selected).toBe(true);
  expect(reviewChoice(edited('18', 'חנות דמה חדשה'), original).choice.selected).toBe(true);
  const planned = edited('03');
  const pendingChoices = { [planned.id]: original };
  expect(selectReviewedRows([planned], pendingChoices, () => false)).toEqual(pendingChoices);
  expect(reviewChoice(planned, original)).toMatchObject({ pending: true, choice: { selected: false } });
  const save = (choice: typeof original) => buildImportTransactions([{ planned, choice }], { categories: cats, now: 1 });
  expect(save(original)).toHaveLength(0);
  const approved = { ...original, approvedMatch: matchKey(planned) };
  expect(save(approved)).toHaveLength(1);
  expect(reviewChoice(edited('04'), approved).pending).toBe(true);
  for (const p of [planned, edited('17')]) {
    expect(reviewChoice(p, { selected: false })).toMatchObject({ pending: false, choice: { selected: false } });
  }
});

it('keeps exact minor units and source order when invalid rows are interleaved', () => {
  const source = [
    row({ key: 'one', amountAgorot: 1, currency: 'USD' }),
    row({ key: 'invalid', amountAgorot: 0 }),
    row({ key: 'last', amountAgorot: 101 }),
  ];
  const planned = planRows(source, 'business.synthetic', [], cats);
  const plannedWithChoices = planned.map(p => ({
    planned: p, choice: { ...defaultChoice(p), categoryId: 'food', selected: true },
  }));
  const records = buildImportTransactions(plannedWithChoices, { categories: cats, businessId: 'synthetic', now: 77 });
  expect(records.map(x => [x.id, x.amountAgorot, x.currency, x.businessId])).toEqual([
    [planned[0]!.id, 1, 'USD', 'synthetic'],
    [planned[2]!.id, 101, undefined, 'synthetic'],
  ]);
});

it('preserves manual and cleared categories when assigning matching merchants', () => {
  const first = planRows([row()], 'household', [], cats)[0]!;
  const rows = [
    first,
    { ...first, id: 'same' },
    { ...first, id: 'manual' },
    { ...first, id: 'cleared' },
    { ...first, id: 'income', row: { ...first.row, type: 'income' as const } },
  ];
  const original = { manual: { categoryId: 'chosen' }, cleared: { categoryId: '' } };
  const result = applyMerchantCategory(rows, original, first, 'food');
  expect(result).toEqual({ ...original, [first.id]: { categoryId: 'food' }, same: { categoryId: 'food' } });
  expect(assignMissingCategories(rows, result, 'expense', 'fallback')).toEqual({
    ...result, cleared: { categoryId: 'fallback' },
  });
  expect(result.cleared).toEqual({ categoryId: '' });
});

import { describe, expect, it } from 'vitest';
import {
  budgetStatus,
  budgetUsage,
  buildBudgetRowsFromMap,
  effectiveMonthly,
  overallBudgetId,
  splitBudgets,
} from './budget';

describe('budgetUsage (דוגמת התקציב מהמסמך)', () => {
  it('12,000 תקציב, 8,000 נוצל -> נשאר 4,000, 66.7%', () => {
    const usage = budgetUsage(1_200_000, 800_000);
    expect(usage.remainingAgorot).toBe(400_000);
    expect(usage.percentUsed).toBe(66.7);
    expect(usage.status).toBe('ok');
  });

  it('מזון: 2,500 תקציב, 1,900 נוצל -> נשאר 600', () => {
    const usage = budgetUsage(250_000, 190_000);
    expect(usage.remainingAgorot).toBe(60_000);
    expect(usage.percentUsed).toBe(76);
    expect(usage.status).toBe('approaching');
  });

  it('92% -> קרובים מאוד לתקרה', () => {
    expect(budgetUsage(100_000, 92_000).percentUsed).toBe(92);
    expect(budgetUsage(100_000, 92_000).status).toBe('near');
  });

  it('בחריגה היתרה שלילית', () => {
    const usage = budgetUsage(100_000, 120_000);
    expect(usage.remainingAgorot).toBe(-20_000);
    expect(usage.status).toBe('over');
  });

  it('אין אחוז כשאין תקציב', () => {
    expect(budgetUsage(0, 5000).percentUsed).toBeNull();
    expect(budgetUsage(0, 0).percentUsed).toBeNull();
  });
});

describe('budgetStatus - ספים', () => {
  const budget = 100_000;
  const at = (percent: number) => budgetStatus(budget, percent * 1000);

  it('מתחת ל-75% תקין', () => {
    expect(at(0)).toBe('ok');
    expect(at(74)).toBe('ok');
  });

  it('75% עד מתחת ל-90% מתקרבים', () => {
    expect(at(75)).toBe('approaching');
    expect(at(89)).toBe('approaching');
  });

  it('90% עד 100% כולל קרובים מאוד', () => {
    expect(at(90)).toBe('near');
    expect(at(100)).toBe('near');
  });

  it('מעל 100% חריגה', () => {
    expect(budgetStatus(budget, 100_001)).toBe('over');
    expect(at(101)).toBe('over');
  });

  it('תקציב אפס: חריגה רק אם נוצל משהו', () => {
    expect(budgetStatus(0, 0)).toBe('ok');
    expect(budgetStatus(0, 1)).toBe('over');
  });
});

describe('buildBudgetRowsFromMap', () => {
  const category = (id: string, name: string, active = true, type: 'income' | 'expense' = 'expense') => ({
    id,
    scope: 'household' as const,
    type,
    name,
    active,
    isDefault: true,
    sortOrder: 0,
    createdAt: 0,
    updatedAt: 0,
  });
  it('מציג רק קטגוריות הוצאה, וממיין קודם חריגות ואז קטגוריות בלי תקציב', () => {
    const rows = buildBudgetRowsFromMap(
      [category('a', 'אחת'), category('b', 'שתיים'), category('c', 'שלוש'), category('i', 'הכנסה', true, 'income')],
      new Map([['a', 100_000], ['b', 100_000]]),
      new Map([
        ['a', 50_000],
        ['b', 120_000],
        ['c', 1],
      ]),
    );
    expect(rows.map((r) => r.categoryId)).toEqual(['b', 'a', 'c']);
    expect(rows[0].usage?.status).toBe('over');
    expect(rows[1].usage?.status).toBe('ok');
    expect(rows[2].usage).toBeNull();
  });

  it('קטגוריה מושבתת מוצגת רק אם יש בה הוצאות או תקציב', () => {
    const rows = buildBudgetRowsFromMap(
      [category('a', 'אחת', false), category('b', 'שתיים', false), category('c', 'שלוש', false)],
      new Map([['a', 100]]),
      new Map([['b', 5]]),
    );
    expect(rows.map((r) => r.categoryId).sort()).toEqual(['a', 'b']);
  });
});

describe('תקציב כללי ופרטני', () => {
  const doc = (id: string, scope: 'business' | 'household', amountAgorot: number, categoryId = id) => ({
    id,
    scope,
    categoryId,
    amountAgorot,
    createdAt: 0,
    updatedAt: 0,
  });

  it('מפריד תקציב כללי מפרטניים, ומתעלם מתחום אחר', () => {
    const split = splitBudgets(
      [
        doc(overallBudgetId('household'), 'household', 900_000),
        doc('food', 'household', 300_000),
        doc('bills', 'household', 200_000),
        doc('fuel', 'business', 999),
      ],
      'household',
    );
    expect(split.overallAgorot).toBe(900_000);
    expect(split.categoriesTotalAgorot).toBe(500_000);
    expect([...split.byCategory.keys()].sort()).toEqual(['bills', 'food']);
  });

  it('לכל עסק תקציב כללי וקטגוריות משלו', () => {
    expect(overallBudgetId('business')).toBe('overall-business');
    expect(overallBudgetId('business', 'main')).toBe('overall-business');
    expect(overallBudgetId('business', 'b2')).toBe('overall-business-b2');
    const budgets = [
      doc('overall-business', 'business', 100),
      { ...doc('overall-business-b2', 'business', 200), businessId: 'b2' },
      doc('fuel', 'business', 10),
      { ...doc('rent', 'business', 20), businessId: 'b2' },
    ];
    const main = splitBudgets(budgets, 'business');
    expect(main.overallAgorot).toBe(100);
    expect([...main.byCategory.keys()]).toEqual(['fuel']);
    const second = splitBudgets(budgets, 'business', 'b2');
    expect(second.overallAgorot).toBe(200);
    expect([...second.byCategory.keys()]).toEqual(['rent']);
  });
});

describe('תקציב לחודש מסוים ותקציב שנתי', () => {
  const doc = (id: string, categoryId: string, amountAgorot: number, period?: string) => ({
    id,
    scope: 'household' as const,
    categoryId,
    amountAgorot,
    createdAt: 0,
    updatedAt: 0,
    ...(period ? { period } : {}),
  });
  const overall = overallBudgetId('household');
  const budgets = [
    doc(overall, overall, 900_000),
    doc('food', 'food', 300_000),
    doc('bills', 'bills', 200_000),
    doc('food@2026-10', 'food', 450_000, '2026-10'),
    doc(`${overall}@2026-10`, overall, 1_000_000, '2026-10'),
    doc('food@2026', 'food', 3_000_000, '2026'),
    doc(`${overall}@2026-03y`, overall, 9_000_000, '2026-03y'),
  ];

  it('splitBudgets בלי תקופה מתעלם מתקציבי חודש ושנה', () => {
    const s = splitBudgets(budgets, 'household');
    expect(s.overallAgorot).toBe(900_000);
    expect(s.byCategory.get('food')).toBe(300_000);
    expect(s.categoriesTotalAgorot).toBe(500_000);
  });

  it('חודש עם תקציב מיוחד דורס את הקבוע פריט-פריט', () => {
    const e = effectiveMonthly(budgets, 'household', undefined, '2026-10');
    expect(e.overallAgorot).toBe(1_000_000);
    expect(e.overallOverridden).toBe(true);
    expect(e.byCategory.get('food')).toBe(450_000);
    expect(e.byCategory.get('bills')).toBe(200_000);
    expect([...e.overriddenCategories]).toEqual(['food']);
    expect(e.categoriesTotalAgorot).toBe(650_000);
  });

  it('חודש בלי תקציב מיוחד משתמש בקבוע', () => {
    const e = effectiveMonthly(budgets, 'household', undefined, '2026-11');
    expect(e.overallAgorot).toBe(900_000);
    expect(e.overallAgorot === 900_000 && e.overallOverridden).toBe(false);
    expect(e.byCategory.get('food')).toBe(300_000);
  });

  it('תקציב שנתי נבחר לפי מזהה התקופה, בלי לבלבל עם תקציב חודשי', () => {
    expect(splitBudgets(budgets, 'household', undefined, '2026').byCategory.get('food')).toBe(3_000_000);
    expect(splitBudgets(budgets, 'household', undefined, '2026').overallAgorot).toBeNull();
    expect(splitBudgets(budgets, 'household', undefined, '2026-03y').overallAgorot).toBe(9_000_000);
  });
});

import { effectiveSavingsGoal, savingsGoalId, savingsProgress } from './budget';

describe('יעד חיסכון חודשי', () => {
  const mk = (categoryId: string, amountAgorot: number, period?: string) =>
    ({ id: period ? `${categoryId}@${period}` : categoryId, scope: 'household', categoryId, amountAgorot, createdAt: 1, updatedAt: 1, ...(period ? { period } : {}) }) as never;
  it('יעד מיוחד לחודש דורס את הקבוע', () => {
    const id = savingsGoalId('household');
    const list = [mk(id, 100000), mk(id, 250000, '2026-10')];
    expect(effectiveSavingsGoal(list, 'household', undefined, '2026-10')).toBe(250000);
    expect(effectiveSavingsGoal(list, 'household', undefined, '2026-11')).toBe(100000);
    expect(effectiveSavingsGoal([], 'household', undefined, '2026-11')).toBeNull();
  });
  it('היעד לא נספר כתקציב קטגוריה', () => {
    const id = savingsGoalId('household');
    const split = splitBudgets([mk(id, 100000), mk('food', 50000)], 'household');
    expect(split.categoriesTotalAgorot).toBe(50000);
    expect(split.byCategory.has(id)).toBe(false);
    expect(split.savingsGoalAgorot).toBe(100000);
  });
  it('התקדמות: רחוק, קרוב, הושג, עברנו', () => {
    expect(savingsProgress(100000, 20000)).toMatchObject({ status: 'far', percent: 20, missingAgorot: 80000 });
    expect(savingsProgress(100000, 80000).status).toBe('close');
    expect(savingsProgress(100000, 100000)).toMatchObject({ status: 'reached', missingAgorot: 0 });
    expect(savingsProgress(100000, 130000)).toMatchObject({ status: 'exceeded', exceededAgorot: 30000, percent: 100 });
    expect(savingsProgress(100000, -5000)).toMatchObject({ status: 'far', percent: 0, missingAgorot: 105000 });
  });
});

it('preserves explicit zero overrides and category order in a second business', () => {
  const make = (categoryId: string, amountAgorot: number, period?: string, businessId = 'b2') => ({
    id: categoryId + (period ?? ''), scope: 'business' as const, categoryId, amountAgorot,
    period, businessId, createdAt: 0, updatedAt: 0,
  });
  const overall = overallBudgetId('business', 'b2');
  const goal = savingsGoalId('business', 'b2');
  const result = effectiveMonthly([
    make('fuel', 450), make('food', 500), make('food', 0, '2026-10'),
    make('new', 200, '2026-10'), make('fuel', 1000, '2026-10', 'main'),
    make(overall, 1000), make(overall, 0, '2026-10'),
    make(goal, 100), make(goal, 0, '2026-10'), make('fuel', 700, '2026'),
  ], 'business', 'b2', '2026-10');
  expect([...result.byCategory]).toEqual([['fuel', 450], ['food', 0], ['new', 200]]);
  expect([...result.overriddenCategories]).toEqual(['food', 'new']);
  expect(result).toMatchObject({
    overallAgorot: 0, overallOverridden: true, categoriesTotalAgorot: 650, savingsGoalAgorot: 0,
  });
});

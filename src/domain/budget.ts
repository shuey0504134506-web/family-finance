import { mulDivRound, type Agorot } from './money';
import { DEFAULT_BUSINESS_ID, inSpace } from './spaces';

/**
 * ניצול תקציב וסטטוס התראה.
 * ספים: מתחת ל-75% תקין | 75-90% מתקרבים | 90-100% קרובים מאוד | מעל 100% חריגה.
 */
export type BudgetStatus = 'ok' | 'approaching' | 'near' | 'over';

export interface BudgetUsage {
  budgetAgorot: Agorot;
  usedAgorot: Agorot;
  /** יכול להיות שלילי בחריגה */
  remainingAgorot: Agorot;
  /** אחוז ניצול עם ספרה עשרונית אחת, או null כשאין תקציב להשוות אליו */
  percentUsed: number | null;
  status: BudgetStatus;
}

export function budgetStatus(budgetAgorot: Agorot, usedAgorot: Agorot): BudgetStatus {
  if (budgetAgorot <= 0) return usedAgorot > 0 ? 'over' : 'ok';
  // משווים בחשבון שלם: used/budget מול הספים, בלי מספרים עשרוניים.
  const scaled = usedAgorot * 100;
  if (scaled > budgetAgorot * 100) return 'over';
  if (scaled >= budgetAgorot * 90) return 'near';
  if (scaled >= budgetAgorot * 75) return 'approaching';
  return 'ok';
}

export function budgetUsage(budgetAgorot: Agorot, usedAgorot: Agorot): BudgetUsage {
  const percentUsed =
    budgetAgorot > 0 ? mulDivRound(usedAgorot, 1000, budgetAgorot) / 10 : null;
  return {
    budgetAgorot,
    usedAgorot,
    remainingAgorot: budgetAgorot - usedAgorot,
    percentUsed,
    status: budgetStatus(budgetAgorot, usedAgorot),
  };
}

export const BUDGET_STATUS_LABELS: Record<BudgetStatus, string> = {
  ok: 'מצב תקין',
  approaching: 'מתקרבים לתקציב',
  near: 'קרובים מאוד לתקרה',
  over: 'חריגה',
};

import type { Budget, Category, Scope } from './types';

export interface BudgetRow {
  categoryId: string;
  categoryName: string;
  /** null = לא הוגדר תקציב לקטגוריה */
  usage: BudgetUsage | null;
  usedAgorot: Agorot;
}

/** שורות מסך התקציב, לפי תקציב מחושב במפה: מזהה קטגוריה -> סכום. */
export function buildBudgetRowsFromMap(
  categories: readonly Category[],
  budgetByCategory: ReadonlyMap<string, Agorot>,
  usedByCategory: ReadonlyMap<string, Agorot>,
): BudgetRow[] {
  const severity: Record<BudgetStatus, number> = { over: 0, near: 1, approaching: 2, ok: 3 };

  const rows = categories
    .filter((c) => c.type === 'expense')
    .filter(
      (c) => c.active || (usedByCategory.get(c.id) ?? 0) > 0 || budgetByCategory.has(c.id),
    )
    .map<BudgetRow>((c) => {
      const used = usedByCategory.get(c.id) ?? 0;
      const budget = budgetByCategory.get(c.id);
      return {
        categoryId: c.id,
        categoryName: c.name,
        usedAgorot: used,
        usage: budget === undefined ? null : budgetUsage(budget, used),
      };
    });

  return rows.sort((a, b) => {
    if (!a.usage && !b.usage) return 0;
    if (!a.usage) return 1;
    if (!b.usage) return -1;
    return severity[a.usage.status] - severity[b.usage.status];
  });
}

// ---------- תקציב כללי + תקציבים פרטניים ----------

/** מזהה מסמך התקציב הכללי של תחום. אינו מתנגש עם מזהי קטגוריות. */
export function overallBudgetId(scope: Scope, businessId?: string): string {
  // העסק הראשון (וכל נתון ישן) שומר על המזהה המקורי.
  if (scope === 'business' && businessId && businessId !== DEFAULT_BUSINESS_ID) {
    return `overall-business-${businessId}`;
  }
  return `overall-${scope}`;
}

/** מזהה מסמך יעד החיסכון החודשי של תחום. נשמר כמסמך תקציב רגיל, כך שהוא נשמר, מסונכרן ומגובה כמו שאר התקציבים. */
export function savingsGoalId(scope: Scope, businessId?: string): string {
  if (scope === 'business' && businessId && businessId !== DEFAULT_BUSINESS_ID) {
    return `savings-goal-business-${businessId}`;
  }
  return `savings-goal-${scope}`;
}

/** יעד החיסכון לחודש: יעד מיוחד לחודש אם נקבע, אחרת היעד הקבוע; null אם לא הוגדר. */
export function effectiveSavingsGoal(
  budgets: readonly Budget[],
  scope: Scope,
  businessId: string | undefined,
  yearMonth: string,
): Agorot | null {
  const id = savingsGoalId(scope, businessId);
  const space = { key: '', scope, businessId: scope === 'business' ? businessId || DEFAULT_BUSINESS_ID : '' };
  let general: Agorot | null = null;
  let own: Agorot | null = null;
  for (const b of budgets) {
    if (b.categoryId !== id || !inSpace(b, space)) continue;
    if (b.period === yearMonth) own = b.amountAgorot;
    else if (!b.period) general = b.amountAgorot;
  }
  return own ?? general;
}

export interface SavingsProgress {
  goalAgorot: Agorot;
  /** כמה נחסך החודש (יתרה; יכולה להיות שלילית) */
  savedAgorot: Agorot;
  /** כמה חסר ליעד, 0 אם הושג */
  missingAgorot: Agorot;
  /** כמה מעבר ליעד, 0 אם לא הושג */
  exceededAgorot: Agorot;
  /** 0-100 לסרגל */
  percent: number;
  status: 'far' | 'close' | 'reached' | 'exceeded';
}

/** כמה קרובים ליעד החיסכון: היתרה החודשית מול היעד. מ-75% נחשב "קרוב". */
export function savingsProgress(goalAgorot: Agorot, savedAgorot: Agorot): SavingsProgress {
  const reached = savedAgorot >= goalAgorot;
  const percent = savedAgorot <= 0 ? 0 : Math.min(100, Math.floor((savedAgorot * 100) / goalAgorot));
  return {
    goalAgorot,
    savedAgorot,
    missingAgorot: reached ? 0 : goalAgorot - savedAgorot,
    exceededAgorot: savedAgorot > goalAgorot ? savedAgorot - goalAgorot : 0,
    percent,
    status: savedAgorot > goalAgorot ? 'exceeded' : reached ? 'reached' : savedAgorot * 4 >= goalAgorot * 3 ? 'close' : 'far',
  };
}

export interface SplitBudgets {
  /** התקציב החודשי הכללי, או null אם לא הוגדר */
  overallAgorot: Agorot | null;
  /** תקציבים פרטניים לפי מזהה קטגוריה */
  byCategory: Map<string, Agorot>;
  /** סכום כל התקציבים הפרטניים */
  categoriesTotalAgorot: Agorot;
  /** יעד החיסכון החודשי באותה רמה (קבוע או לתקופה), או null */
  savingsGoalAgorot: Agorot | null;
}

/** מזהה מסמך תקציב: בלי תקופה הוא מזהה הקטגוריה, ועם תקופה `${מזהה}@${תקופה}`. */
export function budgetDocId(baseId: string, period?: string): string {
  return period ? `${baseId}@${period}` : baseId;
}

function emptyBudgetSplit(): SplitBudgets {
  return { overallAgorot: null, byCategory: new Map(), categoriesTotalAgorot: 0, savingsGoalAgorot: null };
}

function budgetCollector(scope: Scope, businessId?: string) {
  const overallId = overallBudgetId(scope, businessId);
  const goalId = savingsGoalId(scope, businessId);
  const space = { key: '', scope, businessId: scope === 'business' ? businessId || DEFAULT_BUSINESS_ID : '' };
  return {
    includes: (budget: Budget) => inSpace(budget, space),
    add(target: SplitBudgets, budget: Budget) {
      const { categoryId, amountAgorot } = budget;
      if (categoryId === goalId) target.savingsGoalAgorot = amountAgorot;
      else if (categoryId === overallId) target.overallAgorot = amountAgorot;
      else {
        target.byCategory.set(categoryId, amountAgorot);
        target.categoriesTotalAgorot += amountAgorot;
      }
    },
  };
}

/**
 * מפריד את מסמכי התקציב של תחום לתקציב כללי ולתקציבים פרטניים.
 * בלי period: רק התקציבים החודשיים הקבועים. עם period ('YYYY-MM' או 'YYYY'): רק מסמכי התקופה הזו.
 */
export function splitBudgets(
  budgets: readonly Budget[],
  scope: Scope,
  businessId?: string,
  period?: string,
): SplitBudgets {
  const collector = budgetCollector(scope, businessId);
  const result = emptyBudgetSplit();
  for (const budget of budgets) {
    if (collector.includes(budget) && (budget.period ?? undefined) === period) collector.add(result, budget);
  }
  return result;
}

export interface EffectiveBudgets extends SplitBudgets {
  /** התקציב הכללי של החודש נקבע במיוחד לחודש הזה */
  overallOverridden: boolean;
  /** קטגוריות שיש להן תקציב מיוחד לחודש הזה */
  overriddenCategories: Set<string>;
}

/**
 * התקציב בפועל לחודש מסוים: התקציב הקבוע, כשכל פריט שנקבע במיוחד לחודש הזה דורס את הקבוע.
 * הדריסה היא פריט-פריט: קטגוריה בלי תקציב מיוחד ממשיכה לפי הקבוע.
 */
export function effectiveMonthly(
  budgets: readonly Budget[],
  scope: Scope,
  businessId: string | undefined,
  yearMonth: string,
): EffectiveBudgets {
  const collector = budgetCollector(scope, businessId);
  const general = emptyBudgetSplit();
  const month = emptyBudgetSplit();
  for (const budget of budgets) {
    if (!collector.includes(budget)) continue;
    const period = budget.period ?? undefined;
    if (period === undefined) collector.add(general, budget);
    if (period === yearMonth) collector.add(month, budget);
  }
  const byCategory = new Map(general.byCategory);
  for (const [id, amount] of month.byCategory) byCategory.set(id, amount);
  let total = 0;
  for (const amount of byCategory.values()) total += amount;
  return {
    overallAgorot: month.overallAgorot ?? general.overallAgorot,
    byCategory,
    categoriesTotalAgorot: total,
    savingsGoalAgorot: month.savingsGoalAgorot ?? general.savingsGoalAgorot,
    overallOverridden: month.overallAgorot !== null,
    overriddenCategories: new Set(month.byCategory.keys()),
  };
}

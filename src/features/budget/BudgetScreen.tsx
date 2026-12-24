import { periodBudgetRows } from '../../domain/budgetRows';
import { Link } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { Amount } from '../../components/Amount';
import { MonthSwitcher } from '../../components/MonthSwitcher';
import { ScreenHeader } from '../../components/ScreenHeader';
import { budgetDocId, effectiveMonthly, overallBudgetId, savingsGoalId, splitBudgets } from '../../domain/budget';
import { formatMonthYear } from '../../domain/dates';
import { householdTotals, totalsByCategory, totalsOf, transferFromBusinesses } from '../../domain/summary';
import { businessIdOf, inSpace, type Space } from '../../domain/spaces';
import type { Budget, TransactionRecord } from '../../domain/types';
import { useBudgets } from '../../hooks/useBudgets';
import { useAnnualPeriod } from '../../hooks/useAnnualPeriod';
import { useCategories } from '../../hooks/useCategories';
import { useMonthTransactions } from '../../hooks/useMonthTransactions';
import { useTransactionsUpTo } from '../../hooks/useTransactionsUpTo';
import { deleteBudget, saveBudget } from '../../services/budgetService';
import { useReadyAuth } from '../auth/AuthContext';
import { useMonth } from '../month/MonthContext';
import { useSettings } from '../settings/SettingsContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useSpaces } from '../spaces/SpacesContext';
import { useSyncNotice } from '../sync/SyncNotice';
import { type Mode, type Target } from './budgetPeriod';
import { SavingsGoalLine } from './SavingsGoalLine';
import { BudgetLine } from './BudgetLine';
import { CategoryExpenses } from './CategoryExpenses';

/**
 * תקציב לפי קטגוריית הוצאה ותקציב כללי (נפרד לכל עסק ולמשק הבית).
 * חודשי: תקציב קבוע לכל החודשים, ואפשר לקבוע לחודש מסוים תקציב מיוחד שדורס את הקבוע באותו חודש.
 * שנתי: תקציב לכל שנה בנפרד, והניצול מחושב מהוצאות השנה.
 */
export function BudgetScreen() {
  return <BudgetContent space={useSpace()} />;
}

function BudgetContent({ space }: { space: Space }) {
  const scope = space.scope;
  const { nameOf, countedIds } = useSpaces();
  const { user } = useReadyAuth();
  const month = useMonth();
  const { reportFailure } = useSyncNotice();
  const { categories } = useCategories(user.uid, space);
  const { budgets, loading: budgetsLoading, error: budgetsError } = useBudgets(user.uid);
  const [mode, setMode] = useState<Mode>('monthly');
  const [editing, setEditing] = useState<string | null>(null);

  const settings = useSettings();
  const { period: annual, ready: annualReady } = useAnnualPeriod(
    user.uid,
    scope,
    month.selected,
    settings.annualMode,
  );
  const monthlyTx = useMonthTransactions(user.uid, scope, month.selected, mode === 'monthly');
  const yearTx = useTransactionsUpTo(user.uid, scope, annual.endYm, mode === 'annual' && annualReady);

  const transactions = mode === 'monthly' ? monthlyTx : yearTx;
  const periodItems = useMemo(() => {
    const own = transactions.items.filter((t) => scope === 'household' || businessIdOf(t) === space.businessId);
    return mode === 'monthly' ? own : own.filter((t) => annual.months.includes(t.yearMonth));
  }, [transactions.items, mode, annual, scope, space.businessId]);

  const period = mode === 'monthly' ? month.selected : annual.id;
  const overallId = overallBudgetId(scope, space.businessId);
  const goalId = savingsGoalId(scope, space.businessId);

  // תקציב מחושב לתקופה שמוצגת: קבוע + דריסות (חודשי), או תקציבי השנה (שנתי)
  const view = useMemo(() => {
    if (mode === 'monthly') {
      const e = effectiveMonthly(budgets, scope, space.businessId, month.selected);
      const general = splitBudgets(budgets, scope, space.businessId);
      const own = splitBudgets(budgets, scope, space.businessId, month.selected);
      return {
        overall: e.overallAgorot,
        byCategory: e.byCategory,
        categoriesTotal: e.categoriesTotalAgorot,
        general,
        own,
      };
    }
    const annualSplit = splitBudgets(budgets, scope, space.businessId, annual.id);
    return {
      overall: annualSplit.overallAgorot,
      byCategory: annualSplit.byCategory,
      categoriesTotal: annualSplit.categoriesTotalAgorot,
      general: annualSplit,
      own: annualSplit,
    };
  }, [mode, budgets, scope, space.businessId, month.selected, annual.id]);

  const expenseByCategory = useMemo(() => totalsByCategory(periodItems, 'expense'), [periodItems]);
  const totalExpenses = useMemo(
    () => [...expenseByCategory.values()].reduce((a, b) => a + b, 0),
    [expenseByCategory],
  );
  // הוצאות התקופה לפי קטגוריה, מהחדשה לישנה, להצגה מתחת לכל קטגוריה
  const expensesByCategory = useMemo(() => {
    const map = new Map<string, TransactionRecord[]>();
    for (const t of periodItems) {
      if (t.type !== 'expense') continue;
      const list = map.get(t.categoryId);
      if (list) list.push(t);
      else map.set(t.categoryId, [t]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1));
    }
    return map;
  }, [periodItems]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rows = useMemo(
    () => periodBudgetRows(categories, space, periodItems, view.byCategory, expenseByCategory),
    [categories, space, periodItems, view.byCategory, expenseByCategory],
  );
  const categoriesUsed = useMemo(() => {
    let used = 0;
    for (const row of rows) if (row.usage) used += row.usedAgorot;
    return used;
  }, [rows]);

  const loading = budgetsLoading || transactions.loading || (mode === 'annual' && !annualReady);
  const failSave = () => reportFailure('לא הצלחנו לסנכרן את התקציב. יש לנסות שוב.');
  const failRemove = () => reportFailure('לא הצלחנו לסנכרן את מחיקת התקציב.');

  const docOf = (baseId: string, per?: string): Budget | undefined =>
    budgets.find((b) => b.id === budgetDocId(baseId, per) && inSpace(b, space));

  const save = (baseId: string, target: Target, amountAgorot: number) => {
    const per = mode === 'annual' ? period : target === 'period' ? period : undefined;
    saveBudget(user.uid, scope, baseId, amountAgorot, docOf(baseId, per)?.createdAt, space.businessId, per).catch(
      failSave,
    );
  };
  const remove = (baseId: string, target: Target) => {
    const per = mode === 'annual' ? period : target === 'period' ? period : undefined;
    deleteBudget(user.uid, baseId, per).catch(failRemove);
  };

  const monthly = mode === 'monthly';
  const goal = view.own.savingsGoalAgorot ?? view.general.savingsGoalAgorot;
  const needsTransfer = monthly && scope === 'household' && countedIds.length > 0 && goal !== null;
  const {
    items: businessItems,
    error: businessError,
    loading: businessLoading,
  } = useMonthTransactions(user.uid, 'business', month.selected, needsTransfer);
  const savingsBalance = useMemo(() => {
    if (!monthly || goal === null) return 0;
    if (!needsTransfer) return totalsOf(periodItems).balanceAgorot;
    if (businessError) return 'error';
    if (businessLoading) return 'loading';
    const included = new Set(countedIds);
    const net = transferFromBusinesses(
      businessItems.filter((t) => included.has(businessIdOf(t))),
      settings.businessTransferMode,
    );
    return householdTotals(periodItems, net).balanceAgorot;
  }, [
    monthly,
    goal,
    needsTransfer,
    periodItems,
    countedIds,
    businessItems,
    businessError,
    businessLoading,
    settings.businessTransferMode,
  ]);
  const periodLabel = monthly ? formatMonthYear(month.selected) : annual.label;
  const generalOf = (baseId: string, isOverall: boolean): number | null =>
    isOverall ? view.general.overallAgorot : (view.general.byCategory.get(baseId) ?? null);
  const ownOf = (baseId: string, isOverall: boolean): number | null =>
    isOverall ? view.own.overallAgorot : (view.own.byCategory.get(baseId) ?? null);

  // תקציב שנתי של שנה נוכחית: כמה אפשר להוציא בכל חודש שנשאר
  const monthsLeftInYear = (() => {
    const idx = annual.months.indexOf(month.current);
    return idx >= 0 ? 12 - idx : null;
  })();

  const lineProps = (baseId: string, isOverall: boolean, used: number) => ({
    used,
    // בחודשי: "קבוע" הוא התקציב לכל החודשים ו"תקופה" הוא הדריסה. בשנתי יש תקציב אחד לשנה.
    generalAmount: generalOf(baseId, isOverall),
    periodAmount: monthly ? ownOf(baseId, isOverall) : null,
    periodLabel: monthly ? periodLabel : null,
    unit: monthly ? ('חודשי' as const) : ('שנתי' as const),
    monthsLeft: monthly ? null : monthsLeftInYear,
    onSave: (target: Target, amount: number) => {
      save(baseId, target, amount);
      setEditing(null);
    },
    onRemove: (target: Target) => {
      remove(baseId, target);
      setEditing(null);
    },
  });

  // "התאמה לסכום התקציבים לפי קטגוריה": נשמר באותה רמה שהקטגוריות בפועל מוגדרות בה
  const matchTarget: Target = monthly && view.own.byCategory.size > 0 ? 'period' : 'general';

  return (
    <div className={`app-shell scope-${scope}`}>
      <ScreenHeader title={`תקציב · ${nameOf(space)}`} />
      <main className="content budget-content" aria-busy={loading}>
        <MonthSwitcher label={periodLabel} stepMonths={monthly ? 1 : 12} />
        <div className="segmented" role="group" aria-label="סוג תקציב">
          {(
            [
              ['monthly', 'חודשי'],
              ['annual', 'שנתי'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={mode === value ? 'is-active' : ''}
              aria-pressed={mode === value}
              onClick={() => {
                setMode(value);
                setEditing(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="setup-tip budget-tip">
          {monthly ? (
            <p>
              <strong>תקציב לחודש אחד</strong> בחרו חודש למעלה ובעריכת התקציב בחרו ״לחודש זה בלבד״. התקציב הקבוע
              יישאר בשאר החודשים.
            </p>
          ) : (
            <p>
              <strong>תקציב שנתי</strong> הניצול כולל את כל הוצאות השנה שנבחרה. בשנה הנוכחית מוצג גם מספר החודשים
              שנותרו.
            </p>
          )}
          <Link to="/settings?s=manage&panel=formulas">הגדרות חישוב השנה</Link>
          <p>
            <strong>פעולות במטבע אחר</strong> נכללות בתקציב לאחר המרה למטבע הראשי לפי שער יום הפעולה.
          </p>
        </div>

        {budgetsError || transactions.error ? (
          <div className="card error-card" role="alert">
            לא הצלחנו לטעון את הנתונים. יש לבדוק את החיבור ולנסות שוב.
          </div>
        ) : loading ? (
          <div className="card notice-card" role="status">
            טוען נתונים…
          </div>
        ) : (
          <>
            <BudgetLine
              key={`overall-${period}-${mode}`}
              id="overall"
              title={monthly ? 'תקציב חודשי כללי' : 'תקציב שנתי כללי'}
              editing={editing === 'overall'}
              onEdit={() => setEditing('overall')}
              onCancel={() => setEditing(null)}
              noBudgetText="לא הוגדר תקציב כללי. אפשר להגדיר אותו גם בלי תקציבים לפי קטגוריה."
              extra={
                view.categoriesTotal > 0 && view.categoriesTotal !== view.overall ? (
                  <>
                    <div className="muted small">
                      סכום התקציבים לפי קטגוריה: <Amount agorot={view.categoriesTotal} />, מתוכם נוצל{' '}
                      <Amount agorot={categoriesUsed} />.
                    </div>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => save(overallId, matchTarget, view.categoriesTotal)}
                    >
                      התאמה לסכום התקציבים לפי קטגוריה (<Amount agorot={view.categoriesTotal} />)
                    </button>
                  </>
                ) : view.categoriesTotal > 0 ? (
                  <div className="muted small">
                    סכום התקציבים לפי קטגוריה: <Amount agorot={view.categoriesTotal} />, מתוכם נוצל{' '}
                    <Amount agorot={categoriesUsed} />.
                  </div>
                ) : null
              }
              {...lineProps(overallId, true, totalExpenses)}
            />

            {monthly && (
              <SavingsGoalLine
                key={`goal-${period}`}
                balance={savingsBalance}
                generalAmount={view.general.savingsGoalAgorot}
                periodAmount={view.own.savingsGoalAgorot}
                periodLabel={periodLabel}
                editing={editing === 'savings'}
                onEdit={() => setEditing('savings')}
                onCancel={() => setEditing(null)}
                onSave={(target, amount) => {
                  save(goalId, target, amount);
                  setEditing(null);
                }}
                onRemove={(target) => {
                  remove(goalId, target);
                  setEditing(null);
                }}
              />
            )}

            <div className="budget-section-heading">
              <h2 className="section-title">תקציב לפי קטגוריה</h2>
              <Link className="link-btn" to={`/${space.key}/categories`}>
                ניהול קטגוריות
              </Link>
            </div>

            <ul className="budget-list">
              {rows.map((row) => (
                <li key={row.categoryId} className="card budget-row">
                  <BudgetLine
                    key={`${row.categoryId}-${period}-${mode}`}
                    id={row.categoryId}
                    bare
                    title={row.categoryName}
                    editing={editing === row.categoryId}
                    onEdit={() => setEditing(row.categoryId)}
                    onCancel={() => setEditing(null)}
                    noBudgetText=""
                    {...lineProps(row.categoryId, false, row.usedAgorot)}
                  />
                  <CategoryExpenses
                    id={row.categoryId}
                    items={expensesByCategory.get(row.categoryId) ?? []}
                    open={expanded.has(row.categoryId)}
                    onToggle={() => toggleExpanded(row.categoryId)}
                    monthly={monthly}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}

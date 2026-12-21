import {Link} from 'react-router-dom';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { currencySymbol } from '../../domain/currency';
import { Amount } from '../../components/Amount';
import { MonthSwitcher } from '../../components/MonthSwitcher';
import { ScreenHeader } from '../../components/ScreenHeader';
import {
  BUDGET_STATUS_LABELS,
  budgetDocId,
  budgetUsage,
  buildBudgetRowsFromMap,
  effectiveMonthly,
  overallBudgetId,
  savingsGoalId,
  splitBudgets,
} from '../../domain/budget';
import { formatDisplayDate, formatMonthYear } from '../../domain/dates';
import { MAX_TRANSACTION_AGOROT, parseShekelsToAgorot } from '../../domain/money';
import { householdTotals, totalsByCategory, totalsOf, transferFromBusinesses } from '../../domain/summary';
import { SavingsBar } from './SavingsBar';
import { businessIdOf, inSpace, type Space } from '../../domain/spaces';
import type { Budget, Category, TransactionRecord } from '../../domain/types';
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

/**
 * תקציב לפי קטגוריית הוצאה ותקציב כללי (נפרד לכל עסק ולמשק הבית).
 * חודשי: תקציב קבוע לכל החודשים, ואפשר לקבוע לחודש מסוים תקציב מיוחד שדורס את הקבוע באותו חודש.
 * שנתי: תקציב לכל שנה בנפרד, והניצול מחושב מהוצאות השנה.
 */
export function BudgetScreen() {
  return <BudgetContent space={useSpace()} />;
}

type Mode = 'monthly' | 'annual';
type Target = 'general' | 'period';

function BudgetContent({ space }: { space: Space }) {
  const scope = space.scope;
  const { nameOf, countedIds } = useSpaces();
  const { user } = useReadyAuth();
  const month = useMonth();
  const { reportFailure } = useSyncNotice();
  const { categories } = useCategories(user.uid,space);
  const { budgets, loading: budgetsLoading, error: budgetsError } = useBudgets(user.uid);
  const [mode, setMode] = useState<Mode>('monthly');
  const [editing, setEditing] = useState<string | null>(null);

  const settings = useSettings();
  const { period: annual, ready: annualReady } = useAnnualPeriod(user.uid, scope, month.selected, settings.annualMode);
  const monthlyTx = useMonthTransactions(user.uid, scope, month.selected, mode === 'monthly');
  const yearTx = useTransactionsUpTo(user.uid, scope, annual.endYm, mode === 'annual' && annualReady);

  const ofSpace = (items: readonly TransactionRecord[]) =>
    items.filter((t) => scope === 'household' || businessIdOf(t) === space.businessId);
  const transactions = mode === 'monthly' ? monthlyTx : yearTx;
  const periodItems = useMemo(() => {
    const own = ofSpace(transactions.items);
    return mode === 'monthly' ? own : own.filter((t) => annual.months.includes(t.yearMonth));
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const rows = useMemo(() => {
    const own = categories.filter((c) => inSpace(c, space) && (c.active || view.byCategory.has(c.id)));
    // הוצאות בקטגוריה שנמחקה: מופיעות כשורה בשם שנשמר בפעולה, כדי שהסכום לא ייעלם מהמסך
    const known = new Set(own.map((c) => c.id));
    const orphans: Category[] = [];
    for (const t of periodItems) {
      if (t.type !== 'expense' || known.has(t.categoryId)) continue;
      known.add(t.categoryId);
      orphans.push({
        id: t.categoryId,
        scope,
        type: 'expense',
        name: t.categoryName,
        active: true,
        isDefault: false,
        sortOrder: Number.MAX_SAFE_INTEGER,
        createdAt: 0,
        updatedAt: 0,
      });
    }
    const ordered=[...own,...orphans];
    const order=new Map(ordered.map((c,i)=>[c.id,i]));
    return buildBudgetRowsFromMap(ordered,view.byCategory,expenseByCategory).sort((a,b)=>order.get(a.categoryId)!-order.get(b.categoryId)!);
  }, [categories, space, scope, periodItems, view.byCategory, expenseByCategory]);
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
    saveBudget(user.uid, scope, baseId, amountAgorot, docOf(baseId, per)?.createdAt, space.businessId, per).catch(failSave);
  };
  const remove = (baseId: string, target: Target) => {
    const per = mode === 'annual' ? period : target === 'period' ? period : undefined;
    deleteBudget(user.uid, baseId, per).catch(failRemove);
  };

  const monthly = mode === 'monthly';
  const goal = view.own.savingsGoalAgorot ?? view.general.savingsGoalAgorot;
  const needsTransfer = monthly && scope === 'household' && countedIds.length > 0 && goal !== null;
  const { items: businessItems, error: businessError, loading: businessLoading } =
    useMonthTransactions(user.uid, 'business', month.selected, needsTransfer);
  const savingsBalance = useMemo(() => {
    if (!monthly || goal === null) return 0;
    if (!needsTransfer) return totalsOf(periodItems).balanceAgorot;
    if (businessError) return 'error';
    if (businessLoading) return 'loading';
    const included = new Set(countedIds);
    const net = transferFromBusinesses(
      businessItems.filter(t => included.has(businessIdOf(t))), settings.businessTransferMode,
    );
    return householdTotals(periodItems, net).balanceAgorot;
  }, [monthly, goal, needsTransfer, periodItems, countedIds, businessItems, businessError, businessLoading, settings.businessTransferMode]);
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
            <p><strong>תקציב לחודש אחד</strong> בחרו חודש למעלה ובעריכת התקציב בחרו ״לחודש זה בלבד״. התקציב הקבוע יישאר בשאר החודשים.</p>
          ) : (
            <p><strong>תקציב שנתי</strong> הניצול כולל את כל הוצאות השנה שנבחרה. בשנה הנוכחית מוצג גם מספר החודשים שנותרו.</p>
          )}
          <Link to="/settings?s=manage&panel=formulas">הגדרות חישוב השנה</Link>
          <p><strong>פעולות במטבע אחר</strong> נכללות בתקציב לאחר המרה למטבע הראשי לפי שער יום הפעולה.</p>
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
                    <button type="button" className="link-btn" onClick={() => save(overallId, matchTarget, view.categoriesTotal)}>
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
              <Link className="link-btn" to={`/${space.key}/categories`}>ניהול קטגוריות</Link>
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

/**
 * יעד חיסכון חודשי: סכום שרוצים לחסוך (הכנסות פחות הוצאות) בכל חודש.
 * אפשר יעד קבוע לכל החודשים, ויעד מיוחד לחודש שנבחר.
 */
function SavingsGoalLine({
  balance,
  generalAmount,
  periodAmount,
  periodLabel,
  editing,
  onEdit,
  onCancel,
  onSave,
  onRemove,
}: {
  balance: number | 'loading' | 'error';
  generalAmount: number | null;
  periodAmount: number | null;
  periodLabel: string;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (target: Target, amountAgorot: number) => void;
  onRemove: (target: Target) => void;
}) {
  const effective = periodAmount ?? generalAmount;
  const [target, setTarget] = useState<Target>('general');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const amountFor = (t: Target) => (t === 'period' ? periodAmount : generalAmount);
  const fill = (t: Target) => {
    const current = amountFor(t) ?? generalAmount;
    setText(current === null ? '' : String(current / 100));
    setError('');
  };
  const open = () => {
    const initial: Target = periodAmount !== null ? 'period' : 'general';
    setTarget(initial);
    fill(initial);
    onEdit();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const amount = parseShekelsToAgorot(text);
    if (amount === null || amount <= 0 || amount > MAX_TRANSACTION_AGOROT) {
      setError('יש להזין סכום תקין גדול מאפס. לדוגמה: 2,000');
      return;
    }
    onSave(target, amount);
  };
  return (
    <section className="card budget-row" aria-label="יעד חיסכון חודשי">
      <div className="row-between">
        <strong>יעד חיסכון חודשי</strong>
        {effective !== null && <Amount agorot={effective} />}
      </div>
      {effective !== null && (balance === 'loading' ? <div role="status">טוען נתונים…</div>
        : balance === 'error' ? <p role="alert">לא ניתן לחשב את החיסכון ללא נתוני העסקים.</p>
        : <SavingsBar goal={effective} balance={balance} />)}
      {periodAmount !== null && <div className="small tone-gold">יעד מיוחד לחודש זה</div>}
      {periodAmount !== null && generalAmount !== null && (
        <div className="muted small">
          היעד הקבוע לכל החודשים: <Amount agorot={generalAmount} />
        </div>
      )}
      {effective === null && <div className="muted small">הגדירו יעד כדי לעקוב אחר החיסכון כאן ובמסך הבית.</div>}
      {editing ? (
        <form className="budget-edit" onSubmit={submit} noValidate>
          <div className="segmented" role="group" aria-label="תחולת היעד">
            {(
              [
                ['general', 'לכל החודשים'],
                ['period', 'לחודש זה בלבד'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={target === value ? 'is-active' : ''}
                aria-pressed={target === value}
                onClick={() => {
                  setTarget(value);
                  fill(value);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <label htmlFor="b-savings" className="small">
            {`יעד חיסכון חודשי (${currencySymbol()})`}
          </label>
          <input
            id="b-savings"
            className={`input${error ? ' input-error' : ''}`}
            inputMode="decimal"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {error && <div className="field-error">{error}</div>}
          <div className="budget-actions">
            <button type="submit" className="btn btn-primary">
              שמירה
            </button>
            <button type="button" className="btn btn-secondary" onClick={onCancel}>
              ביטול
            </button>
            {amountFor(target) !== null && (
              <button type="button" className="btn btn-danger-outline" onClick={() => onRemove(target)}>
                {target === 'period' ? `הסרת היעד המיוחד (${periodLabel})` : 'הסרת היעד הקבוע'}
              </button>
            )}
          </div>
        </form>
      ) : (
        <button type="button" className="link-btn" onClick={open}>
          {effective !== null ? 'שינוי יעד' : 'הגדרת יעד חיסכון'}
        </button>
      )}
    </section>
  );
}

/**
 * שורת תקציב (כללי או קטגוריה): סרגל ניצול, סטטוס ועריכה.
 * חודשי: אפשר לשמור "לכל החודשים" או "לחודש זה בלבד" (דורס את הקבוע).
 * שנתי: תקציב אחד לשנה.
 */
function BudgetLine({
  id,
  title,
  bare,
  used,
  generalAmount,
  periodAmount,
  periodLabel,
  unit,
  monthsLeft,
  editing,
  onEdit,
  onCancel,
  onSave,
  onRemove,
  noBudgetText,
  extra,
}: {
  id: string;
  title: string;
  bare?: boolean;
  used: number;
  generalAmount: number | null;
  periodAmount: number | null;
  /** null = אין בחירה בין קבוע לתקופה (תקציב שנתי) */
  periodLabel: string | null;
  unit: 'חודשי' | 'שנתי';
  monthsLeft: number | null;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (target: Target, amountAgorot: number) => void;
  onRemove: (target: Target) => void;
  noBudgetText: string;
  extra?: ReactNode;
}) {
  const choosable = periodLabel !== null;
  const effective = periodAmount ?? generalAmount;
  const overridden = periodAmount !== null;
  const usage = effective === null ? null : budgetUsage(effective, used);
  const percent = usage?.percentUsed ?? 0;

  const [target, setTarget] = useState<Target>('general');
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  const amountFor = (t: Target): number | null => (t === 'period' ? periodAmount : generalAmount);
  const open = () => {
    const initial: Target = choosable && overridden ? 'period' : 'general';
    setTarget(initial);
    const current = amountFor(initial) ?? (initial === 'period' ? generalAmount : null);
    setText(current === null ? '' : String(current / 100));
    setError('');
    onEdit();
  };
  const pickTarget = (t: Target) => {
    setTarget(t);
    const current = amountFor(t) ?? generalAmount;
    setText(current === null ? '' : String(current / 100));
    setError('');
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const amount = parseShekelsToAgorot(text);
    if (amount === null || amount <= 0 || amount > MAX_TRANSACTION_AGOROT) {
      setError('יש להזין סכום תקין גדול מאפס. לדוגמה: 1,500');
      return;
    }
    onSave(target, amount);
  };

  const remainingText =
    usage && monthsLeft !== null && usage.remainingAgorot > 0 ? (
      <div className="muted small">
        עוד {monthsLeft} חודשים בשנה: עד <Amount agorot={Math.floor(usage.remainingAgorot / monthsLeft)} /> בחודש.
      </div>
    ) : null;

  const body = (
    <>
      <div className="row-between">
        <strong>{title}</strong>
        {usage && <span className={`budget-status budget-${usage.status}`}>{BUDGET_STATUS_LABELS[usage.status]}</span>}
      </div>

      {overridden && choosable && <div className="small tone-gold">תקציב מיוחד לחודש זה</div>}

      {usage ? (
        <>
          <div
            className={`budget-bar budget-${usage.status}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, Math.round(percent))}
            aria-label={`ניצול תקציב ${title}`}
          >
            <div style={{ width: `${Math.min(100, percent)}%` }} />
          </div>
          <div className="row-between small">
            <span>
              נוצל <Amount agorot={usage.usedAgorot} /> מתוך <Amount agorot={usage.budgetAgorot} /> ({percent}%)
            </span>
            <span className={usage.remainingAgorot < 0 ? 'tone-expense' : 'muted'}>
              {usage.remainingAgorot < 0 ? 'חריגה של ' : 'נותר '}
              <Amount agorot={Math.abs(usage.remainingAgorot)} />
            </span>
          </div>
          {overridden && generalAmount !== null && (
            <div className="muted small">
              התקציב הקבוע לכל החודשים: <Amount agorot={generalAmount} />
            </div>
          )}
          {remainingText}
        </>
      ) : (
        <div className="muted small">
          {noBudgetText && <>{noBudgetText} </>}
          {unit === 'חודשי' ? 'הוצאות החודש' : 'הוצאות השנה'}: <Amount agorot={used} />
        </div>
      )}

      {extra}

      {editing ? (
        <form className="budget-edit" onSubmit={submit} noValidate>
          {choosable && (
            <div className="segmented" role="group" aria-label="תחולת התקציב">
              <button type="button" className={target === 'general' ? 'is-active' : ''} aria-pressed={target === 'general'} onClick={() => pickTarget('general')}>
                לכל החודשים
              </button>
              <button type="button" className={target === 'period' ? 'is-active' : ''} aria-pressed={target === 'period'} onClick={() => pickTarget('period')}>
                לחודש זה בלבד
              </button>
            </div>
          )}
          <label htmlFor={`b-${id}`} className="small">
            {`תקציב ${unit} (${currencySymbol()})`}
          </label>
          <input
            id={`b-${id}`}
            className={`input${error ? ' input-error' : ''}`}
            inputMode="decimal"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {error && <div className="field-error">{error}</div>}
          <div className="budget-actions">
            <button type="submit" className="btn btn-primary">
              שמירה
            </button>
            <button type="button" className="btn btn-secondary" onClick={onCancel}>
              ביטול
            </button>
            {amountFor(target) !== null && (
              <button type="button" className="btn btn-danger-outline" onClick={() => onRemove(target)}>
                {!choosable ? 'הסרת התקציב' : target === 'period' ? 'הסרת התקציב המיוחד (חזרה לקבוע)' : 'הסרת התקציב הקבוע'}
              </button>
            )}
          </div>
        </form>
      ) : (
        <button type="button" className="link-btn" onClick={open}>
          {usage ? 'שינוי תקציב' : 'הגדרת תקציב'}
        </button>
      )}
    </>
  );

  return bare ? body : <section className="card budget-row" aria-label={title}>{body}</section>;
}

/** רשימת ההוצאות של קטגוריה בתקופה, נפתחת בלחיצה. הסכומים כבר אחרי המרה למטבע הראשי, כמו בניצול התקציב. */
function CategoryExpenses({
  id,
  items,
  open,
  onToggle,
  monthly,
}: {
  id: string;
  items: readonly TransactionRecord[];
  open: boolean;
  onToggle: () => void;
  monthly: boolean;
}) {
  if (items.length === 0) return null;
  const listId = `cat-exp-${id}`;
  return (
    <div className="cat-expenses">
      <button type="button" className="link-btn" aria-expanded={open} aria-controls={listId} onClick={onToggle}>
        {open
          ? 'הסתרת ההוצאות'
          : `${monthly ? 'הצגת ההוצאות של החודש' : 'הצגת ההוצאות של השנה'} (${items.length})`}
      </button>
      {open && (
        <ul id={listId} className="cat-expense-list">
          {items.map((t) => (
            <li key={t.id} className="cat-expense-row">
              <span className="cat-expense-name">
                {t.counterparty || t.categoryName}
                <span className="cat-expense-date">{formatDisplayDate(t.date)}</span>
              </span>
              <Amount agorot={t.amountAgorot} className="tone-expense" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

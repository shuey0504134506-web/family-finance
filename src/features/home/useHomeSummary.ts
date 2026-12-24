import { spaceBalance } from '../../domain/spaceBalance';
import { useIsWide } from '../../hooks/useIsWide';
import { useMemo } from 'react';
import { useMonthTransactions } from '../../hooks/useMonthTransactions';
import { addMonths, todayIso } from '../../domain/dates';
import { businessIdOf } from '../../domain/spaces';
import { householdTotals, totalsOf, transferFromBusinesses } from '../../domain/summary';
import { useReadyAuth } from '../auth/AuthContext';
import { useMonth } from '../month/MonthContext';
import { useSettings } from '../settings/SettingsContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useSpaces } from '../spaces/SpacesContext';
import { useTransactionsUpTo } from '../../hooks/useTransactionsUpTo';
import { useBudgets } from '../../hooks/useBudgets';
import { effectiveSavingsGoal } from '../../domain/budget';
import { previousStageHeadline, sinceStartText, uptoDayOfMonth } from './homeText';
import { homeMonthLoading } from './homeLoading';
import { homeTransactionFeeds } from './homeFeeds';

export function useHomeSummary() {
  const { user } = useReadyAuth();
  const settings = useSettings();
  const month = useMonth();
  const space = useSpace();
  const scope = space.scope;
  const { spaces, countedIds } = useSpaces();

  const hasHousehold = spaces.some((s) => s.scope === 'household');
  const isBusiness = scope === 'business';
  const feeds = homeTransactionFeeds(scope, countedIds.length, hasHousehold, month.status);

  // משק הבית זקוק גם לנתוני העסקים של החודש כדי לחשב את ההכנסה מהם.
  const business = useMonthTransactions(user.uid, 'business', month.selected, feeds.monthBusiness);
  const household = useMonthTransactions(user.uid, 'household', month.selected, feeds.monthHousehold);

  // השוואה לחודש הקודם באותו שלב (רק בחודש הנוכחי)
  const compare = month.status === 'current';
  const prevMonth = addMonths(month.selected, -1);
  const prevBusiness = useMonthTransactions(user.uid, 'business', prevMonth, feeds.previousBusiness);
  const prevHousehold = useMonthTransactions(user.uid, 'household', prevMonth, feeds.previousHousehold);

  const ownBusinessItems = useMemo(
    () => (isBusiness ? business.items.filter((t) => businessIdOf(t) === space.businessId) : []),
    [isBusiness, business.items, space.businessId],
  );
  const businessTotals = useMemo(() => totalsOf(ownBusinessItems), [ownBusinessItems]);
  const transferAgorot = useMemo(() => {
    const counted = new Set(countedIds);
    return transferFromBusinesses(
      business.items.filter((t) => counted.has(businessIdOf(t))),
      settings.businessTransferMode,
    );
  }, [business.items, countedIds, settings.businessTransferMode]);
  const householdSummary = useMemo(
    () => householdTotals(household.items, transferAgorot),
    [household.items, transferAgorot],
  );

  const comparisonDay = Number(todayIso().slice(8, 10));
  const previousStage = useMemo(() => {
    if (!compare || prevBusiness.loading || prevHousehold.loading) return null;
    if (prevBusiness.error || prevHousehold.error) return null;
    const businessRows = uptoDayOfMonth(prevBusiness.items, comparisonDay);
    const homeRows = uptoDayOfMonth(prevHousehold.items, comparisonDay);
    return (
      spaceBalance(
        businessRows,
        homeRows,
        isBusiness ? space.businessId : null,
        countedIds,
        settings.businessTransferMode,
      )?.balanceAgorot ?? null
    );
  }, [
    compare,
    comparisonDay,
    prevBusiness.loading,
    prevBusiness.items,
    prevBusiness.error,
    prevHousehold.loading,
    prevHousehold.items,
    prevHousehold.error,
    isBusiness,
    space.businessId,
    countedIds,
    settings.businessTransferMode,
  ]);
  // הוצאות החודש הקודם להשוואה בכרטיס "לאן הלך הכסף": במלואו, ועד אותו יום בחודש הנוכחי
  const prevScopeItems = useMemo(
    () =>
      isBusiness ? prevBusiness.items.filter((t) => businessIdOf(t) === space.businessId) : prevHousehold.items,
    [isBusiness, prevBusiness.items, prevHousehold.items, space.businessId],
  );
  const prevStageScopeItems = useMemo(
    () => (compare ? uptoDayOfMonth(prevScopeItems, comparisonDay) : undefined),
    [compare, prevScopeItems, comparisonDay],
  );
  const previousHeadline = previousStage === null ? null : previousStageHeadline(previousStage);

  const wide = useIsWide();
  const today = month.today;
  // שלוש הפעולות האחרונות של המרחב (עד 12 במסך רחב) והחודש שמוצגים, במטבע המקורי
  const scopeRecords = useMemo(
    () => (isBusiness ? business.all.filter((t) => businessIdOf(t) === space.businessId) : household.all),
    [isBusiness, business.all, household.all, space.businessId],
  );
  const recent = useMemo(() => {
    return scopeRecords
      .filter((t) => t.date <= today)
      .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
      .slice(0, wide ? 12 : 3);
  }, [scopeRecords, wide, today]);

  const activeItems = isBusiness ? ownBusinessItems : household.items;

  // מאז תחילת התיעוד: כל ההיסטוריה, כולל פעולות עם תאריך עתידי שכבר הוזנו, לפי אותם כללים כמו בסיכום החודשי
  const allBusiness = useTransactionsUpTo(user.uid, 'business', '9999-12', feeds.historyBusiness);
  const allHousehold = useTransactionsUpTo(user.uid, 'household', '9999-12', feeds.historyHousehold);
  const sinceStart = useMemo(() => {
    if (allBusiness.loading || allHousehold.loading || allBusiness.error || allHousehold.error) return null;
    return spaceBalance(
      allBusiness.items,
      allHousehold.items,
      isBusiness ? space.businessId : null,
      countedIds,
      settings.businessTransferMode,
    );
  }, [
    allBusiness.items,
    allBusiness.loading,
    allBusiness.error,
    allHousehold.items,
    allHousehold.loading,
    allHousehold.error,
    isBusiness,
    space.businessId,
    countedIds,
    settings.businessTransferMode,
  ]);
  const sinceStartHeadline = sinceStart === null ? null : sinceStartText(sinceStart.balanceAgorot);

  const { budgets, loading: budgetsLoading } = useBudgets(user.uid);
  const savingsGoal = effectiveSavingsGoal(budgets, scope, space.businessId, month.selected);

  const active = isBusiness ? business : household;
  // Only the current month's required data blocks its totals. Independent
  // historical comparisons, cumulative balances and budgets arrive separately.
  const loading = homeMonthLoading(isBusiness, countedIds.length, household.loading, business.loading);
  const monthError = active.error || (!isBusiness && countedIds.length > 0 ? business.error : null);
  const previousLoading = isBusiness ? prevBusiness.loading : prevHousehold.loading;
  const previousError = isBusiness ? prevBusiness.error : prevHousehold.error;
  const totals = isBusiness ? businessTotals : householdSummary;

  function retry() {
    active.retry();
    if (!isBusiness && countedIds.length && business.error) business.retry();
  }
  return {
    space,
    scope,
    spaces,
    countedIds,
    month,
    isBusiness,
    activeItems,
    scopeRecords,
    today,
    recent,
    householdSummary,
    previousStage,
    previousHeadline,
    prevScopeItems,
    prevStageScopeItems,
    sinceStart,
    sinceStartHeadline,
    savingsGoal,
    budgetsLoading,
    loading,
    monthError,
    previousLoading,
    previousError,
    totals,
    history: isBusiness ? allBusiness : allHousehold,
    retry,
  };
}

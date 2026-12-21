import { MultiCurrencySummary } from "../../components/MultiCurrencySummary";
import { useIsWide } from "../../hooks/useIsWide";
import { useLayoutEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Amount } from "../../components/Amount";
import { Icon } from "../../components/Icon";
import { AppHeader } from "../../components/AppHeader";
import { FutureTransactionsCard } from "./FutureTransactionsCard";
import { HomeGreeting } from "./HomeGreeting";
import { AiEntryButton } from "../ai/AiEntryButton";
import { AiActionEntryButton } from "../transactions/AiActionEntry";
import { ScopeTabs } from "../../components/ScopeTabs";
import { useMonthTransactions } from "../../hooks/useMonthTransactions";
import { useSwipe } from "../../hooks/useSwipe";
import { neighborSpace } from "../../domain/display";
import { addMonths, formatDisplayDate, todayIso } from "../../domain/dates";
import { currencyOf } from "../../domain/currency";
import { businessIdOf } from "../../domain/spaces";
import { useBusinessLogo } from "../../hooks/useBusinessLogo";
import {
  householdTotals,
  totalsOf,
  transferFromBusinesses,
} from "../../domain/summary";
import { useReadyAuth } from "../auth/AuthContext";
import { useMonth } from "../month/MonthContext";
import { useSettings } from "../settings/SettingsContext";
import { CurrentSpaceContext, useSpace } from "../spaces/SpaceRoute";
import { useSpaces } from "../spaces/SpacesContext";
import { useTransactionsUpTo } from "../../hooks/useTransactionsUpTo";
import { useCompactToFit } from "./useCompactToFit";
import { SpendingCard } from "./SpendingCard";
import { BalanceFrame } from "./BalanceFrame";
import { SavingsMeter } from "./SavingsMeter";
import { useBudgets } from "../../hooks/useBudgets";
import { effectiveSavingsGoal } from "../../domain/budget";
import {
  earliestDate,
  notStartedText,
  previousStageHeadline,
  sinceStartText,
  uptoDayOfMonth,
} from "./homeText";
import { TotalsTiles } from "./TotalsTiles";
import { homeMonthLoading } from "./homeLoading";
import { homeTransactionFeeds } from "./homeFeeds";

/**
 * מסך הבית של מרחב אחד: עסק מסוים או משק הבית, לפי הנתיב.
 * כל הנתונים מתייחסים לחודש שנבחר בכותרת.
 *
 * מניעת ספירה כפולה: למשק הבית עובר רק נטו כל עסק (הכנסות פחות הוצאות),
 * כסכום נגזר, והכנסות העסקים הגולמיות אינן נכנסות להכנסות משק הבית.
 * רק עסקים שנספרים במכשיר הזה (מוצגים, או שסומן "הכל משתקף") נכנסים לחישוב.
 */
const AVATARS: [string, string][] = [
  ["#e6eef9", "#2f5fa8"],
  ["#e3f3ee", "#2f7d6d"],
  ["#ece9fb", "#5b58c9"],
  ["#fbeede", "#b46a1f"],
  ["#fbe6e2", "#b8402e"],
];
/** צבע קבוע לכל קטגוריה, מחושב משמה. */
function avatarStyle(name: string): { background: string; color: string } {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [background, color] = AVATARS[h % AVATARS.length] as [string, string];
  return { background, color };
}

export function HomeScreen({preview=false}:{preview?:boolean}={}) {
  const navigate = useNavigate();
  // חזרה למסך הבית ממסך שגלל למטה (למשל סקירת AI) מתחילה מראש העמוד ולא מהאמצע
  useLayoutEffect(() => {
    if(!preview)window.scrollTo(0, 0);
  }, [preview]);
  const { user, profile } = useReadyAuth();
  const settings = useSettings();
  const month = useMonth();
  const space = useSpace();
  const scope = space.scope;
  const { spaces, countedIds, nameOf } = useSpaces();

  const hasHousehold = spaces.some((s) => s.scope === "household");
  const isBusiness = scope === "business";
  const feeds = homeTransactionFeeds(scope, countedIds.length, hasHousehold, month.status);

  // משק הבית זקוק גם לנתוני העסקים של החודש כדי לחשב את ההכנסה מהם.
  const business = useMonthTransactions(
    user.uid,
    "business",
    month.selected,
    feeds.monthBusiness,
  );
  const household = useMonthTransactions(
    user.uid,
    "household",
    month.selected,
    feeds.monthHousehold,
  );

  // השוואה לחודש הקודם באותו שלב (רק בחודש הנוכחי)
  const compare = month.status === "current";
  const prevMonth = addMonths(month.selected, -1);
  const prevBusiness = useMonthTransactions(
    user.uid,
    "business",
    prevMonth,
    feeds.previousBusiness,
  );
  const prevHousehold = useMonthTransactions(
    user.uid,
    "household",
    prevMonth,
    feeds.previousHousehold,
  );

  const ownBusinessItems = useMemo(
    () =>
      isBusiness
        ? business.items.filter((t) => businessIdOf(t) === space.businessId)
        : [],
    [isBusiness, business.items, space.businessId],
  );
  const businessTotals = useMemo(
    () => totalsOf(ownBusinessItems),
    [ownBusinessItems],
  );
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

  const previousStage = useMemo(() => {
    if (!compare || prevBusiness.loading || prevHousehold.loading) return null;
    if (prevBusiness.error || prevHousehold.error) return null;
    const day = Number(todayIso().slice(8, 10));
    const bizAll = uptoDayOfMonth(prevBusiness.items, day);
    if (isBusiness) {
      const own = bizAll.filter((t) => businessIdOf(t) === space.businessId);
      return own.length === 0 ? null : totalsOf(own).balanceAgorot;
    }
    const hh = uptoDayOfMonth(prevHousehold.items, day);
    const counted = new Set(countedIds);
    const prevTransfer = transferFromBusinesses(
      bizAll.filter((t) => counted.has(businessIdOf(t))),
      settings.businessTransferMode,
    );
    if (hh.length === 0 && prevTransfer === 0) return null;
    return householdTotals(hh, prevTransfer).balanceAgorot;
  }, [
    compare,
    prevBusiness,
    prevHousehold,
    isBusiness,
    space.businessId,
    countedIds,
    settings.businessTransferMode,
  ]);
  // הוצאות החודש הקודם להשוואה בכרטיס "לאן הלך הכסף": במלואו, ועד אותו יום בחודש הנוכחי
  const prevScopeItems = useMemo(
    () =>
      isBusiness
        ? prevBusiness.items.filter((t) => businessIdOf(t) === space.businessId)
        : prevHousehold.items,
    [isBusiness, prevBusiness.items, prevHousehold.items, space.businessId],
  );
  const prevStageScopeItems = useMemo(
    () =>
      compare
        ? uptoDayOfMonth(prevScopeItems, Number(todayIso().slice(8, 10)))
        : undefined,
    [compare, prevScopeItems],
  );
  const previousHeadline =
    previousStage === null ? null : previousStageHeadline(previousStage);

  const wide = useIsWide();
  const today = month.today;
  // שלוש הפעולות האחרונות של המרחב (עד 12 במסך רחב) והחודש שמוצגים, במטבע המקורי
  const recent = useMemo(() => {
    const list = isBusiness
      ? business.all.filter((t) => businessIdOf(t) === space.businessId)
      : household.all;
    return list.filter(t => t.date <= today)
      .sort((a, b) =>
        a.date === b.date
          ? b.createdAt - a.createdAt
          : a.date < b.date
            ? 1
            : -1,
      )
      .slice(0, wide ? 12 : 3);
  }, [isBusiness, business.all, household.all, space.businessId, wide, today]);

  const activeItems = isBusiness ? ownBusinessItems : household.items;

  // מאז תחילת התיעוד: כל ההיסטוריה, כולל פעולות עם תאריך עתידי שכבר הוזנו, לפי אותם כללים כמו בסיכום החודשי
  const allBusiness = useTransactionsUpTo(
    user.uid,
    "business",
    "9999-12",
    feeds.historyBusiness,
  );
  const allHousehold = useTransactionsUpTo(
    user.uid,
    "household",
    "9999-12",
    feeds.historyHousehold,
  );
  const sinceStart = useMemo(() => {
    if (
      allBusiness.loading ||
      allHousehold.loading ||
      allBusiness.error ||
      allHousehold.error
    )
      return null;
    if (isBusiness) {
      const own = allBusiness.items.filter(
        (t) => businessIdOf(t) === space.businessId,
      );
      if (own.length === 0) return null;
      return {
        balanceAgorot: totalsOf(own).balanceAgorot,
        since: earliestDate(own),
      };
    }
    const counted = new Set(countedIds);
    const countedBusinessItems = allBusiness.items.filter((t) => counted.has(businessIdOf(t)));
    const transfer = transferFromBusinesses(countedBusinessItems, settings.businessTransferMode);
    if (allHousehold.items.length === 0 && transfer === 0) return null;
    return {
      balanceAgorot: householdTotals(allHousehold.items, transfer)
        .balanceAgorot,
      since: earliestDate([
        ...allHousehold.items,
        ...countedBusinessItems,
      ]),
    };
  }, [
    allBusiness,
    allHousehold,
    isBusiness,
    space.businessId,
    countedIds,
    settings.businessTransferMode,
  ]);
  const sinceStartHeadline =
    sinceStart === null ? null : sinceStartText(sinceStart.balanceAgorot);

  const { budgets, loading: budgetsLoading } = useBudgets(user.uid);
  const savingsGoal = effectiveSavingsGoal(
    budgets,
    scope,
    space.businessId,
    month.selected,
  );

  const next = neighborSpace(spaces, space.key, 1);
  const previous = neighborSpace(spaces, space.key, -1);
  const swipe=useSwipe(space.key,next,previous,target=>navigate('/'+target.key,{replace:true}));

  const active = isBusiness ? business : household;
  // Only the current month's required data blocks its totals. Independent
  // historical comparisons, cumulative balances and budgets arrive separately.
  const loading = homeMonthLoading(isBusiness, countedIds.length, household.loading, business.loading);
  const monthError = active.error || (!isBusiness && countedIds.length > 0 ? business.error : null);
  const previousLoading = isBusiness ? prevBusiness.loading : prevHousehold.loading;
  const previousError = isBusiness ? prevBusiness.error : prevHousehold.error;
  const totals = isBusiness ? businessTotals : householdSummary;
  const title = nameOf(space);
  useCompactToFit(
    `${space.key}|${loading}|${monthError ? 1 : 0}|${month.status}|${month.selected}|${previousHeadline ? 1 : 0}|${budgetsLoading ? "" : savingsGoal ?? ""}|${totals.incomeAgorot === 0 && totals.expenseAgorot === 0 ? 1 : 0}|${totals.balanceAgorot}`,
  );
  const logo = useBusinessLogo(user.uid, isBusiness ? space.businessId : "");
  const manyBusinesses = countedIds.length > 1;
  const businessIncomeLabel = manyBusinesses ? "הכנסה מהעסקים" : "הכנסה מהעסק";
  const businessLossLabel = manyBusinesses ? "הפסד מהעסקים" : "הפסד מהעסק";

  return (
    <><div className={`app-shell has-hero home-clean scope-${scope}`} {...(preview?{}:swipe.handlers)}>
      <AppHeader />

      <main className="content" aria-busy={loading}>
        <HomeGreeting firstName={profile.firstName} />
        <h1 className="scope-title">
          {logo ? (
            <img
              className="scope-logo"
              src={logo}
              alt=""
              width={36}
              height={36}
            />
          ) : (
            <Icon name={isBusiness ? "business" : "household"} />
          )}{" "}
          {title}
        </h1>

        {monthError ? (
          <div className="card error-card" role="alert">
            <p>לא הצלחנו לטעון את הנתונים.</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => { active.retry(); if (!isBusiness && countedIds.length > 0 && business.error) business.retry(); }}
            >
              ניסיון חוזר
            </button>
          </div>
        ) : month.status === "future" ? (
          <div className="card notice-card" role="status">
            {notStartedText(month.selected, month.current)}
          </div>
        ) : loading ? (
          <div className="card notice-card" role="status">
            טוען נתונים…
          </div>
        ) : (
          <BalanceFrame
            incomeAgorot={totals.incomeAgorot}
            expenseAgorot={totals.expenseAgorot}
            balanceAgorot={totals.balanceAgorot}
            fromBusinessAgorot={
              isBusiness ? undefined : householdSummary.fromBusinessAgorot
            }
            status={month.status}
            yearMonth={month.selected}
            currentYearMonth={month.current}
            savings={
              budgetsLoading || savingsGoal === null ? undefined : (
                <SavingsMeter
                  goalAgorot={savingsGoal}
                  savedAgorot={totals.balanceAgorot}
                  onOpen={() => navigate(`/${space.key}/budget`)}
                />
              )
            }
          />
        )}

        {!loading && !monthError && previousHeadline && (
          <p className="previous-stage">
            <span className="previous-stage-text">{previousHeadline.text}</span>
            {previousHeadline.amountAgorot !== null && (
              <span className="previous-stage-amount">
                <Amount
                  agorot={previousHeadline.amountAgorot}
                  className={
                    previousStage !== null && previousStage < 0
                      ? "tone-expense"
                      : "tone-income"
                  }
                />
              </span>
            )}
          </p>
        )}

        <TotalsTiles
          incomeAgorot={totals.incomeAgorot}
          expenseAgorot={totals.expenseAgorot}
          loading={loading || Boolean(monthError)}
          onOpenIncome={() => navigate(`/${space.key}/list/income`)}
          onOpenExpense={() => navigate(`/${space.key}/list/expense`)}
        />

        {!monthError && (
          <div className="add-actions">
            <button
              type="button"
              className="btn btn-income"
              onClick={() => navigate(`/${space.key}/add/income`)}
            >
              הוספת הכנסה
            </button>
            <button
              type="button"
              className="btn btn-expense"
              onClick={() => navigate(`/${space.key}/add/expense`)}
            >
              הוספת הוצאה
            </button>
          </div>
        )}

        {!monthError && <AiEntryButton />}
        {!monthError && <AiActionEntryButton />}

        {!loading && !monthError && (
          <MultiCurrencySummary
            items={
              isBusiness
                ? business.all.filter(
                    (t) => businessIdOf(t) === space.businessId,
                  )
                : household.all
            }
            primaryIncomeAgorot={totals.incomeAgorot}
            primaryExpenseAgorot={totals.expenseAgorot}
          />
        )}

        {!loading && !monthError && recent.length > 0 && (
          <section className="card recent-card" aria-labelledby="recent-title">
            <h2 id="recent-title" className="recent-title">
              פעולות אחרונות
            </h2>
            <ul className="recent-list">
              {recent.map((t) => (
                <li key={t.id} className="recent-row">
                  <span
                    className="recent-avatar"
                    style={avatarStyle(t.counterparty || t.categoryName)}
                    aria-hidden="true"
                  >
                    {(t.counterparty || t.categoryName || "·").trim().charAt(0)}
                  </span>
                  <span className="recent-name">
                    {t.counterparty || t.categoryName}
                    <span className="recent-date">
                      {formatDisplayDate(t.date)}
                    </span>
                  </span>
                  <Amount
                    agorot={t.amountAgorot}
                    currency={currencyOf(t)}
                    className={
                      t.type === "income" ? "tone-income" : "tone-expense"
                    }
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        {!loading && !monthError && month.status !== "future" && (
          <div className="home-comparison">
          <SpendingCard
            key={`${space.key}|${month.selected}`}
            scope={scope}
            businessId={space.businessId}
            selected={month.selected}
            monthItems={activeItems}
            prevItems={prevScopeItems}
            prevStageItems={prevStageScopeItems}
            previousLoading={previousLoading}
            previousError={Boolean(previousError)}
            onOpenBreakdown={() => navigate(`/${space.key}/budget`)}
          />
          </div>
        )}

        {month.status === "current" && (
          <FutureTransactionsCard
            uid={user.uid}
            space={space}
            today={today}
            records={isBusiness ? allBusiness.all : allHousehold.all}
            loading={isBusiness ? allBusiness.loading : allHousehold.loading}
            error={Boolean(isBusiness ? allBusiness.error : allHousehold.error)}
          />
        )}

        {sinceStart && sinceStartHeadline && (
          <section className="card since-card" aria-label="מתחילת התיעוד">
            <div className="since-text">{sinceStartHeadline.text}</div>
            {sinceStartHeadline.amountAgorot !== null && (
              <Amount
                agorot={sinceStartHeadline.amountAgorot}
                className={`since-amount ${sinceStartHeadline.tone === "minus" ? "tone-expense" : "tone-income"}`}
              />
            )}
            {sinceStart.since && (
              <div className="since-note">{`מאז ${formatDisplayDate(sinceStart.since)}`}</div>
            )}
          </section>
        )}

        {!isBusiness && countedIds.length > 0 && !loading && !monthError && (
          <section
            className="card business-income-card"
            aria-label={
              householdSummary.fromBusinessAgorot < 0
                ? businessLossLabel
                : businessIncomeLabel
            }
          >
            <div className="row-between">
              <span>
                <Icon name="business" />{" "}
                {householdSummary.fromBusinessAgorot < 0
                  ? `${businessLossLabel} (נטו)`
                  : `${businessIncomeLabel} (נטו)`}
              </span>
              <Amount
                agorot={Math.abs(householdSummary.fromBusinessAgorot)}
                className={
                  householdSummary.fromBusinessAgorot < 0
                    ? "tone-expense"
                    : "tone-income"
                }
              />
            </div>
            <p className="muted small">
              {householdSummary.fromBusinessAgorot < 0
                ? "העסקים הפסידו החודש, וההפסד מקטין את הכנסות משק הבית."
                : "רק נטו העסק (הכנסות פחות הוצאות) נחשב הכנסה של משק הבית, כדי שלא ייספר פעמיים."}
            </p>
          </section>
        )}
      </main>

      {spaces.length > 1 && <ScopeTabs active={space} />}
    </div>
    {!preview&&swipe.preview&&<div className="space-preview" aria-hidden="true" ref={node=>node?.setAttribute('inert','')}>
      <CurrentSpaceContext.Provider value={swipe.preview}><HomeScreen preview/></CurrentSpaceContext.Provider>
    </div>}</>
  );
}

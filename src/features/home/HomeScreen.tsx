import { useHomeSummary } from './useHomeSummary';
import { MultiCurrencySummary } from '../../components/MultiCurrencySummary';
import { useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Amount } from '../../components/Amount';
import { Icon } from '../../components/Icon';
import { AppHeader } from '../../components/AppHeader';
import { FutureTransactionsCard } from './FutureTransactionsCard';
import { HomeGreeting } from './HomeGreeting';
import { AiEntryButton } from '../ai/AiEntryButton';
import { AiActionEntryButton } from '../transactions/AiActionEntry';
import { ScopeTabs } from '../../components/ScopeTabs';
import { useSwipe } from '../../hooks/useSwipe';
import { neighborSpace } from '../../domain/display';
import { formatDisplayDate } from '../../domain/dates';
import { currencyOf } from '../../domain/currency';
import { useBusinessLogo } from '../../hooks/useBusinessLogo';
import { useReadyAuth } from '../auth/AuthContext';
import { CurrentSpaceContext } from '../spaces/SpaceRoute';
import { useSpaces } from '../spaces/SpacesContext';
import { useCompactToFit } from './useCompactToFit';
import { SpendingCard } from './SpendingCard';
import { BalanceFrame } from './BalanceFrame';
import { SavingsMeter } from './SavingsMeter';
import { notStartedText } from './homeText';
import { TotalsTiles } from './TotalsTiles';

/**
 * מסך הבית של מרחב אחד: עסק מסוים או משק הבית, לפי הנתיב.
 * כל הנתונים מתייחסים לחודש שנבחר בכותרת.
 *
 * מניעת ספירה כפולה: למשק הבית עובר רק נטו כל עסק (הכנסות פחות הוצאות),
 * כסכום נגזר, והכנסות העסקים הגולמיות אינן נכנסות להכנסות משק הבית.
 * רק עסקים שנספרים במכשיר הזה (מוצגים, או שסומן "הכל משתקף") נכנסים לחישוב.
 */
const AVATARS: [string, string][] = [
  ['#e6eef9', '#2f5fa8'],
  ['#e3f3ee', '#2f7d6d'],
  ['#ece9fb', '#5b58c9'],
  ['#fbeede', '#b46a1f'],
  ['#fbe6e2', '#b8402e'],
];
/** צבע קבוע לכל קטגוריה, מחושב משמה. */
function avatarStyle(name: string): { background: string; color: string } {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [background, color] = AVATARS[h % AVATARS.length] as [string, string];
  return { background, color };
}

export function HomeScreen({ preview = false }: { preview?: boolean } = {}) {
  const navigate = useNavigate();
  // חזרה למסך הבית ממסך שגלל למטה (למשל סקירת AI) מתחילה מראש העמוד ולא מהאמצע
  useLayoutEffect(() => {
    if (!preview) window.scrollTo(0, 0);
  }, [preview]);
  const { user, profile } = useReadyAuth();
  const { nameOf } = useSpaces();
  const {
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
    history,
    retry,
  } = useHomeSummary();
  const next = neighborSpace(spaces, space.key, 1);
  const previous = neighborSpace(spaces, space.key, -1);
  const swipe = useSwipe(space.key, next, previous, (target) => navigate('/' + target.key, { replace: true }));

  const title = nameOf(space);
  useCompactToFit(
    `${space.key}|${loading}|${monthError ? 1 : 0}|${month.status}|${month.selected}|${previousHeadline ? 1 : 0}|${budgetsLoading ? '' : (savingsGoal ?? '')}|${totals.incomeAgorot === 0 && totals.expenseAgorot === 0 ? 1 : 0}|${totals.balanceAgorot}`,
  );
  const logo = useBusinessLogo(user.uid, isBusiness ? space.businessId : '');
  const manyBusinesses = countedIds.length > 1;
  const businessIncomeLabel = manyBusinesses ? 'הכנסה מהעסקים' : 'הכנסה מהעסק';
  const businessLossLabel = manyBusinesses ? 'הפסד מהעסקים' : 'הפסד מהעסק';

  return (
    <>
      <div className={`app-shell has-hero home-clean scope-${scope}`} {...(preview ? {} : swipe.handlers)}>
        <AppHeader />

        <main className="content" aria-busy={loading}>
          <HomeGreeting firstName={profile.firstName} />
          <h1 className="scope-title">
            {logo ? (
              <img className="scope-logo" src={logo} alt="" width={36} height={36} />
            ) : (
              <Icon name={isBusiness ? 'business' : 'household'} />
            )}{' '}
            {title}
          </h1>

          {monthError ? (
            <div className="card error-card" role="alert">
              <p>לא הצלחנו לטעון את הנתונים.</p>
              <button type="button" className="btn btn-secondary" onClick={retry}>
                ניסיון חוזר
              </button>
            </div>
          ) : month.status === 'future' ? (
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
              fromBusinessAgorot={isBusiness ? undefined : householdSummary.fromBusinessAgorot}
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
                    className={previousStage !== null && previousStage < 0 ? 'tone-expense' : 'tone-income'}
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
              items={scopeRecords}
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
                      {(t.counterparty || t.categoryName || '·').trim().charAt(0)}
                    </span>
                    <span className="recent-name">
                      {t.counterparty || t.categoryName}
                      <span className="recent-date">{formatDisplayDate(t.date)}</span>
                    </span>
                    <Amount
                      agorot={t.amountAgorot}
                      currency={currencyOf(t)}
                      className={t.type === 'income' ? 'tone-income' : 'tone-expense'}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!loading && !monthError && month.status !== 'future' && (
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

          {month.status === 'current' && (
            <FutureTransactionsCard
              uid={user.uid}
              space={space}
              today={today}
              records={history.all}
              loading={history.loading}
              error={Boolean(history.error)}
            />
          )}

          {sinceStart && sinceStartHeadline && (
            <section className="card since-card" aria-label="מתחילת התיעוד">
              <div className="since-text">{sinceStartHeadline.text}</div>
              {sinceStartHeadline.amountAgorot !== null && (
                <Amount
                  agorot={sinceStartHeadline.amountAgorot}
                  className={`since-amount ${sinceStartHeadline.tone === 'minus' ? 'tone-expense' : 'tone-income'}`}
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
              aria-label={householdSummary.fromBusinessAgorot < 0 ? businessLossLabel : businessIncomeLabel}
            >
              <div className="row-between">
                <span>
                  <Icon name="business" />{' '}
                  {householdSummary.fromBusinessAgorot < 0
                    ? `${businessLossLabel} (נטו)`
                    : `${businessIncomeLabel} (נטו)`}
                </span>
                <Amount
                  agorot={Math.abs(householdSummary.fromBusinessAgorot)}
                  className={householdSummary.fromBusinessAgorot < 0 ? 'tone-expense' : 'tone-income'}
                />
              </div>
              <p className="muted small">
                {householdSummary.fromBusinessAgorot < 0
                  ? 'העסקים הפסידו החודש, וההפסד מקטין את הכנסות משק הבית.'
                  : 'רק נטו העסק (הכנסות פחות הוצאות) נחשב הכנסה של משק הבית, כדי שלא ייספר פעמיים.'}
              </p>
            </section>
          )}
        </main>

        {spaces.length > 1 && <ScopeTabs active={space} />}
      </div>
      {!preview && swipe.preview && (
        <div className="space-preview" aria-hidden="true" ref={(node) => node?.setAttribute('inert', '')}>
          <CurrentSpaceContext.Provider value={swipe.preview}>
            <HomeScreen preview />
          </CurrentSpaceContext.Provider>
        </div>
      )}
    </>
  );
}

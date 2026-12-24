import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MonthStatus } from '../../domain/dates';
import { businessSpace, HOUSEHOLD_SPACE, type Space } from '../../domain/spaces';
import type { TransactionRecord } from '../../domain/types';

const fixture = vi.hoisted(() => ({
  monthLoading: false, extrasLoading: true,
  space: null as Space | null, countedIds: [] as string[],
  status: 'current' as MonthStatus,
  queries: [] as string[],
}));
const expense = { id: 'synthetic', type: 'expense', amountAgorot: 12300, date: '2026-11-01', yearMonth: '2026-11', categoryId: 'food', categoryName: 'מזון', counterparty: 'דוגמה', createdAt: 1 } as TransactionRecord;
vi.mock('react-router-dom', () => ({ useNavigate: () => () => undefined }));
vi.mock('../auth/AuthContext', () => ({ useReadyAuth: () => ({ user: { uid: 'synthetic' }, profile: { firstName: 'דוגמה' } }) }));
vi.mock('../settings/SettingsContext', () => ({ useSettings: () => ({ businessTransferMode: 'allow-negative' }) }));
vi.mock('../month/MonthContext', () => ({ useMonth: () => ({ selected: fixture.status === 'future' ? '2026-12' : '2026-11', current: '2026-11', today: '2026-11-15', status: fixture.status }) }));
vi.mock('../spaces/SpaceRoute', () => ({ useSpace: () => fixture.space }));
vi.mock('../spaces/SpacesContext', () => ({ useSpaces: () => ({
  spaces: [HOUSEHOLD_SPACE, businessSpace('synthetic-business')],
  countedIds: fixture.countedIds,
  nameOf: () => 'משק הבית',
}) }));
vi.mock('../../hooks/useMonthTransactions', () => ({
  useMonthTransactions: (_uid: string, scope: string, month: string, enabled: boolean) => {
    if (enabled) fixture.queries.push(`month:${scope}:${month}`);
    const rows = enabled && month === '2026-11' && !fixture.monthLoading ? [expense] : [];
    return { items: rows, all: rows, loading: enabled && (month === '2026-11' ? fixture.monthLoading : fixture.extrasLoading),
      error: null, retry: () => undefined };
  },
}));
vi.mock('../../hooks/useTransactionsUpTo', () => ({
  useTransactionsUpTo: (_uid: string, scope: string, month: string, enabled: boolean) => {
    if (enabled) fixture.queries.push(`history:${scope}:${month}`);
    return { items: [], all: [], loading: enabled && fixture.extrasLoading, error: null };
  },
}));
vi.mock('../../hooks/useBudgets', () => ({ useBudgets: () => ({ budgets: [], loading: fixture.extrasLoading }) }));
vi.mock('../../hooks/useBusinessLogo', () => ({ useBusinessLogo: () => null }));
vi.mock('../../hooks/useIsWide', () => ({ useIsWide: () => false }));
vi.mock('../../hooks/useSwipe', () => ({ useSwipe: () => ({}) }));
vi.mock('./useCompactToFit', () => ({ useCompactToFit: () => undefined }));
vi.mock('../../components/AppHeader', () => ({ AppHeader: () => null }));
vi.mock('../../components/ScopeTabs', () => ({ ScopeTabs: () => null }));
vi.mock('../../components/MultiCurrencySummary', () => ({ MultiCurrencySummary: () => null }));
vi.mock('../ai/AiEntryButton', () => ({ AiEntryButton: () => <button>סקירת AI</button> }));
vi.mock('../transactions/AiActionEntry', () => ({ AiActionEntryButton: () => null }));
vi.mock('./SpendingCard', () => ({ SpendingCard: ({ previousLoading }: { previousLoading: boolean }) => <div data-previous-loading={previousLoading}>לאן הלך הכסף</div> }));
import { HomeScreen } from './HomeScreen';

beforeEach(() => {
  fixture.monthLoading = false;
  fixture.extrasLoading = true;
  fixture.space = HOUSEHOLD_SPACE;
  fixture.countedIds = [];
  fixture.status = 'current';
  fixture.queries.length = 0;
});

describe('HomeScreen progressive loading', () => {
  it('renders real current-month totals and AI navigation even when every extra query is pending', () => {
    fixture.monthLoading = false; fixture.extrasLoading = true;
    const html = renderToStaticMarkup(<HomeScreen />);
    expect(html).toContain('aria-busy="false"');
    expect(html).toContain('123');
    expect(html).toContain('סקירת AI');
    expect(html).toContain('data-previous-loading="true"');
    expect(html).not.toContain('מתחילת התיעוד');
  });
  it('keeps the navigation visible but does not display a false zero while the current month is pending', () => {
    fixture.monthLoading = true; fixture.extrasLoading = true;
    const html = renderToStaticMarkup(<HomeScreen />);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('סקירת AI');
    expect(html).toContain('טוען נתונים');
    expect(html).not.toContain('לאן הלך הכסף');
    expect(html).not.toContain('0 ₪');
  });
});


describe('HomeScreen transaction feeds', () => {
  it('does not request business feeds when no business contributes to Home', () => {
    renderToStaticMarkup(<HomeScreen />);
    expect(fixture.queries).toEqual([
      'month:household:2026-11', 'month:household:2026-10', 'history:household:9999-12',
    ]);
  });

  it('requests both scopes when a business contributes to household totals', () => {
    fixture.countedIds = ['synthetic-business'];
    renderToStaticMarkup(<HomeScreen />);
    expect(fixture.queries).toEqual([
      'month:business:2026-11', 'month:household:2026-11', 'month:business:2026-10',
      'month:household:2026-10', 'history:business:9999-12', 'history:household:9999-12',
    ]);
  });

  it('does not request household feeds on a business screen', () => {
    fixture.space = businessSpace('synthetic-business');
    renderToStaticMarkup(<HomeScreen />);
    expect(fixture.queries).toEqual([
      'month:business:2026-11', 'month:business:2026-10', 'history:business:9999-12',
    ]);
  });

  it('keeps previous-month feeds off on a future-month screen', () => {
    fixture.status = 'future';
    fixture.countedIds = ['synthetic-business'];
    renderToStaticMarkup(<HomeScreen />);
    expect(fixture.queries).toEqual([
      'month:business:2026-12', 'month:household:2026-12', 'history:business:9999-12',
      'history:household:9999-12',
    ]);
  });
});

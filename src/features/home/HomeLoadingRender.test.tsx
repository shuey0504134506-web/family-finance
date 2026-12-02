import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { TransactionRecord } from '../../domain/types';

const fixture = vi.hoisted(() => ({ monthLoading: false, extrasLoading: true }));
const expense = { id: 'synthetic', type: 'expense', amountAgorot: 12300, date: '2026-11-01', yearMonth: '2026-11', categoryId: 'food', categoryName: 'מזון', counterparty: 'דוגמה', createdAt: 1 } as TransactionRecord;
vi.mock('react-router-dom', () => ({ useNavigate: () => () => undefined }));
vi.mock('../auth/AuthContext', () => ({ useReadyAuth: () => ({ user: { uid: 'synthetic' }, profile: { firstName: 'דוגמה' } }) }));
vi.mock('../settings/SettingsContext', () => ({ useSettings: () => ({ businessTransferMode: 'allow-negative' }) }));
vi.mock('../month/MonthContext', () => ({ useMonth: () => ({ selected: '2026-11', current: '2026-11', today: '2026-11-15', status: 'current' }) }));
vi.mock('../spaces/SpaceRoute', () => ({ useSpace: () => ({ key: 'household', scope: 'household' }) }));
vi.mock('../spaces/SpacesContext', () => ({ useSpaces: () => ({ spaces: [{ key: 'household', scope: 'household' }], countedIds: [], nameOf: () => 'משק הבית' }) }));
vi.mock('../../hooks/useMonthTransactions', () => ({ useMonthTransactions: (_uid: string, _scope: string, month: string, enabled: boolean) => ({ items: enabled && month === '2026-11' && !fixture.monthLoading ? [expense] : [], all: enabled && month === '2026-11' && !fixture.monthLoading ? [expense] : [], loading: enabled && (month === '2026-11' ? fixture.monthLoading : fixture.extrasLoading), error: null, retry: () => undefined }) }));
vi.mock('../../hooks/useTransactionsUpTo', () => ({ useTransactionsUpTo: () => ({ items: [], all: [], loading: fixture.extrasLoading, error: null }) }));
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

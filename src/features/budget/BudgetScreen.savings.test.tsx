import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { budgetDocId, savingsGoalId } from '../../domain/budget';
import type { YearMonth } from '../../domain/dates';
import { businessSpace, HOUSEHOLD_SPACE, type Space } from '../../domain/spaces';
import type { Budget, Scope } from '../../domain/types';
import { BudgetScreen } from './BudgetScreen';

const data = vi.hoisted(() => ({
  month: '2026-12' as YearMonth,
  space: undefined as Space | undefined,
  state: 'ready' as 'ready' | 'loading' | 'error',
  budgets: [] as Budget[],
  businessMonths: [] as YearMonth[],
}));

vi.mock('../auth/AuthContext', () => ({ useReadyAuth: () => ({ user: { uid: 'synthetic' } }) }));
vi.mock('../month/MonthContext', () => ({ useMonth: () => ({
  selected: data.month, current: '2026-12', status: data.month === '2026-12' ? 'current' : 'past',
}) }));
vi.mock('../settings/SettingsContext', () => ({ useSettings: () => ({ businessTransferMode: 'allow-negative' }) }));
vi.mock('../spaces/SpaceRoute', () => ({ useSpace: () => data.space }));
vi.mock('../spaces/SpacesContext', () => ({ useSpaces: () => ({ nameOf: () => 'Synthetic', countedIds: ['included'] }) }));
vi.mock('../sync/SyncNotice', () => ({ useSyncNotice: () => ({ reportFailure: vi.fn() }) }));
vi.mock('../../hooks/useBudgets', () => ({ useBudgets: () => ({ budgets: data.budgets }) }));
vi.mock('../../hooks/useCategories', () => ({ useCategories: () => ({ categories: [] }) }));
vi.mock('../../hooks/useAnnualPeriod', () => ({ useAnnualPeriod: () => ({
  ready: true, period: { id: '2026', endYm: '2026-12', label: '2026', months: [] },
}) }));
vi.mock('../../hooks/useTransactionsUpTo', () => ({ useTransactionsUpTo: () => ({ items: [] }) }));
vi.mock('../../services/budgetService', () => ({ saveBudget: vi.fn(), deleteBudget: vi.fn() }));
vi.mock('../../hooks/useMonthTransactions', () => ({
  useMonthTransactions: (_uid: string, scope: Scope, month: YearMonth, enabled: boolean) => {
    if (!enabled) return { items: [], loading: false, error: null };
    const first = month === '2026-12';
    const income = (amountAgorot: number, businessId?: string) => ({ type: 'income', amountAgorot, businessId });
    if (scope === 'household') return { items: [income(first ? 10000 : 20000)] };
    data.businessMonths.push(month);
    return {
      items: data.state === 'ready' ? [
        income(first ? 25000 : 20000, 'included'),
        { type: 'expense', amountAgorot: 10000, businessId: 'included', categoryId: 'synthetic-expense' },
        income(first ? 90000 : 70000, 'excluded'),
      ] : [],
      loading: data.state === 'loading',
      error: data.state === 'error' ? Error('synthetic read failed') : null,
    };
  },
}));

function goal(scope: Scope, amountAgorot: number, businessId?: string, period?: YearMonth): Budget {
  const categoryId = savingsGoalId(scope, businessId);
  return { id: budgetDocId(categoryId, period), scope, categoryId, amountAgorot, businessId, period, createdAt: 0, updatedAt: 0 };
}

function render() {
  return renderToStaticMarkup(<MemoryRouter><BudgetScreen /></MemoryRouter>);
}

describe('monthly savings through the budget screen', () => {
  beforeEach(() => {
    data.month = '2026-12';
    data.state = 'ready';
    data.space = HOUSEHOLD_SPACE;
    data.businessMonths = [];
    data.budgets = [goal('household', 50000), goal('household', 100000, undefined, '2026-11'), goal('business', 50000, 'included')];
  });

  it('counts only the included business net for the selected month and its override', () => {
    expect(render()).toContain('aria-valuenow="50"');
    data.month = '2026-11';
    const html = render();
    expect(html).toContain('aria-valuenow="30"');
    expect(html).toContain('יעד מיוחד לחודש זה');
    expect(data.businessMonths).toEqual(['2026-12', '2026-11']);
  });

  it.each(['loading', 'error'] as const)('does not show household-only progress while business data is %s', (state) => {
    data.state = state;
    const html = render();
    expect(html).not.toContain('role="progressbar"');
    expect(html).toContain(state === 'loading' ? 'role="status"' : 'role="alert"');
  });

  it('shows only its own net for a business view', () => {
    data.space = businessSpace('included');
    expect(render()).toContain('aria-valuenow="30"');
    expect(data.businessMonths).toEqual(['2026-12']);
  });

  it('does not open a household business subscription without a goal', () => {
    data.budgets = [];
    expect(render()).not.toContain('role="progressbar"');
    expect(data.businessMonths).toEqual([]);
  });
});

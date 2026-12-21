import { beforeEach, expect, it, vi } from 'vitest';
import { businessSpace, HOUSEHOLD_SPACE } from '../domain/spaces';
import { budgetDocId, effectiveMonthly, splitBudgets } from '../domain/budget';
import type { Budget, Category } from '../domain/types';
import { renameTransactionCategory } from './renameTransactionCategory';

const fixture = vi.hoisted(() => {
  type Data = Record<string, unknown>;
  type Query = { path: string; field: string; value: unknown };
  const docs = new Map<string, Data>();
  const auth = { currentUser: { uid: 'demo-owner' } };
  const state = { pending: false, failCommit: false, changeAccountBeforeWrites: false, transactions: 0 };
  const path = (_db: unknown, ...parts: string[]) => parts.join('/');
  const missing = (p: string) => ({ data: () => structuredClone(docs.get(p)) });
  const sdk = {
    doc: path, collection: path,
    where: (field: string, _op: string, value: unknown) => ({ field, value }),
    query: (path: string, condition: Omit<Query, 'path'>): Query => ({ path, ...condition }),
    getDocsFromServer: async (input: Query | string) => {
      const query = typeof input === "string" ? {path:input,field:"",value:undefined} : input;
      return ({
      metadata: { hasPendingWrites: state.pending },
      docs: [...docs].filter(([p, data]) => p.startsWith(query.path + '/') && data[query.field] === query.value)
        .map(([p]) => ({ id: p.slice(query.path.length + 1) })),
    }); },
    runTransaction: async (_db: unknown, run: (tx: {
      get: (p: string) => Promise<ReturnType<typeof missing>>;
      set: (p: string, data: Data) => void;
    }) => Promise<void>) => {
      state.transactions++;
      const writes = new Map<string, Data>();
      await run({
        get: async p => {
          if (writes.size) throw Error('Read after write');
          if (state.changeAccountBeforeWrites) auth.currentUser = { uid: 'other-demo-owner' };
          return missing(p);
        },
        set: (p, data) => { writes.set(p, structuredClone(data)); },
      });
      if (state.failCommit) throw Error('Demo transaction failed');
      for (const [p, data] of writes) docs.set(p, data);
    },
  };
  return { docs, auth, state, sdk };
});
vi.mock('../firebase/config', () => ({ auth: fixture.auth }));
vi.mock('./moveStore', () => ({ moveStore: async () => ({ db: {}, sdk: fixture.sdk }) }));

const owner = 'demo-owner';
const base = 'users/' + owner + '/';
const read = (path: string) => fixture.docs.get(base + path);
const put = (path: string, value: Record<string, unknown>) => fixture.docs.set(base + path, value);
const starter: Category = {
  id: 'target', name: 'Old name', scope: 'business', businessId: 'studio', type: 'expense',
  active: true, isDefault: false, sortOrder: 1, createdAt: 6, updatedAt: 6,
};
const space = businessSpace('studio');
const refData = {
  type: 'expense', categoryId: 'target', categoryName: 'Old name', amountAgorot: 4500, businessId: 'studio', updatedAt: 6,
};
function seed(path: string, extra: Record<string, unknown> = {}) {
  put(path, { id: path.split('/').at(-1), ...refData, ...extra });
}

beforeEach(() => {
  fixture.docs.clear();
  fixture.auth.currentUser = { uid: owner };
  Object.assign(fixture.state, { pending: false, failCommit: false, changeAccountBeforeWrites: false, transactions: 0 });
  put('categories/target', { ...starter });
});

it('renames in the selected business across years and standing orders without changing financial fields', async () => {
  seed('businessTransactions/old', { date: '2022-06-01', currency: 'USD', note: 'Demo note' });
  seed('businessTransactions/new', { date: '2026-01-01', amountAgorot: 1200 });
  seed('businessTransactions/other', { businessId: 'shop' });
  seed('businessTransactions/income', { type: 'income' });
  seed('householdTransactions/home', { businessId: undefined });
  seed('standingOrders/continuing', { scope: 'business', nextDate: '2027-01-01' });
  seed('standingOrders/shop', { scope: 'business', businessId: 'shop' });
  seed('standingOrders/home', { scope: 'household', businessId: undefined });
  seed('budgets/target');
  seed('attachments/old', { images: ['demo-receipt'] });

  const before = new Map(fixture.docs);
  await renameTransactionCategory(owner, false, space, starter, 'Materials');
  expect(read('categories/target')).toEqual({ ...starter, name: 'Materials', updatedAt: expect.any(Number) });
  for (const path of ['businessTransactions/old', 'businessTransactions/new', 'standingOrders/continuing']) {
    expect(read(path)).toEqual({ ...before.get(base + path), categoryName: 'Materials', updatedAt: expect.any(Number) });
  }
  for (const path of ['businessTransactions/other', 'businessTransactions/income', 'householdTransactions/home',
    'standingOrders/shop', 'standingOrders/home', 'budgets/target', 'attachments/old']) {
    expect(read(path)).toEqual(before.get(base + path));
  }
  expect(fixture.docs.size).toBe(before.size);
});

it('preserves legacy default business semantics and excludes a separate business', async () => {
  const legacy = { ...starter, businessId: undefined };
  put('categories/target', legacy);
  seed('businessTransactions/legacy', { businessId: undefined });
  seed('businessTransactions/new', { businessId: 'main' });
  seed('businessTransactions/other');
  await renameTransactionCategory(owner, true, businessSpace('main'), legacy, 'Legacy materials');
  expect(read('businessTransactions/legacy')?.categoryName).toBe('Legacy materials');
  expect(read('businessTransactions/new')?.categoryName).toBe('Legacy materials');
  expect(read('businessTransactions/other')?.categoryName).toBe('Old name');
});

it('rejects stale and case-insensitive conflicting names without writing history', async () => {
  seed('businessTransactions/old');
  put('categories/conflict', { ...starter, id: 'conflict', name: 'Supplies' });
  const before = new Map(fixture.docs);
  await expect(renameTransactionCategory(owner, false, space, starter, 'supplies')).rejects.toThrow('stale');
  await expect(renameTransactionCategory(owner, false, space, { ...starter, name: 'Stale label' }, 'Materials'))
    .rejects.toThrow('stale');
  await expect(renameTransactionCategory(owner, false, HOUSEHOLD_SPACE, starter, 'Materials')).rejects.toThrow('Invalid category change');
  expect(fixture.docs).toEqual(before);
});

it('keeps category, history, and order unchanged on pending sync, account switch, and rejected commit', async () => {
  seed('businessTransactions/old');
  seed('standingOrders/incomplete', { scope: 'business' });
  const before = new Map(fixture.docs);
  fixture.state.pending = true;
  await expect(renameTransactionCategory(owner, false, space, starter, 'Materials')).rejects.toThrow('pending');
  expect(fixture.state.transactions).toBe(0);
  fixture.state.pending = false;
  fixture.state.changeAccountBeforeWrites = true;
  await expect(renameTransactionCategory(owner, false, space, starter, 'Materials')).rejects.toThrow('account changed');
  fixture.state.changeAccountBeforeWrites = false;
  fixture.auth.currentUser = { uid: owner };
  fixture.state.failCommit = true;
  await expect(renameTransactionCategory(owner, false, space, starter, 'Materials')).rejects.toThrow('Demo transaction failed');
  expect(fixture.docs).toEqual(before);
});

it('renames home records without updating a business record with the same category ID', async () => {
  const home = { ...starter, scope: 'household' as const, businessId: undefined };
  put('categories/target', home);
  seed('householdTransactions/home', { businessId: undefined });
  seed('businessTransactions/studio');
  seed('standingOrders/home', { scope: 'household', businessId: undefined });
  seed('standingOrders/studio', { scope: 'business' });
  await renameTransactionCategory(owner, false, HOUSEHOLD_SPACE, home, 'Home materials');
  expect(read('householdTransactions/home')?.categoryName).toBe('Home materials');
  expect(read('standingOrders/home')?.categoryName).toBe('Home materials');
  expect(read('businessTransactions/studio')?.categoryName).toBe('Old name');
  expect(read('standingOrders/studio')?.categoryName).toBe('Old name');
});

it('keeps business monthly and annual budget projections stable across a rename', async () => {
  const inputs = [[undefined, 579], ['2026-12', 0], ['2026', 16665]] as const;
  const rows = inputs.map(([period, amountAgorot]): Budget => ({
    id: budgetDocId('target', period), categoryId: 'target', amountAgorot,
    scope: 'business', businessId: 'studio', createdAt: 3, updatedAt: 5,
    ...(period ? { period } : {}),
  }));
  for (const row of rows) put('budgets/' + row.id, { ...row });
  const otherOwnerPath = 'users/other-demo-owner/businessTransactions/history';
  fixture.docs.set(otherOwnerPath, { id: 'history', ...refData });
  seed('businessTransactions/history');

  await renameTransactionCategory(owner, false, space, starter, 'Materials');

  const actual = rows.map(({ id }) => {
    const saved = read('budgets/' + id);
    if (!saved) throw Error('Budget missing after category rename');
    return saved as Budget & Record<string, unknown>;
  });
  expect(actual).toEqual(rows);
  expect(effectiveMonthly(actual, 'business', 'studio', '2026-11').byCategory.get('target')).toBe(579);
  expect(effectiveMonthly(actual, 'business', 'studio', '2026-12').byCategory.get('target')).toBe(0);
  expect(splitBudgets(actual, 'business', 'studio', '2026').byCategory.get('target')).toBe(16665);
  expect(read('businessTransactions/history')?.categoryName).toBe('Materials');
  expect(fixture.docs.get(otherOwnerPath)).toEqual({ id: 'history', ...refData });
});

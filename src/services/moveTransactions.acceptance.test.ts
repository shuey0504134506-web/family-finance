import {beforeEach, describe, expect, it, vi} from 'vitest';
import {countedBusinessIds, defaultDisplayPrefs} from '../domain/display';
import {businessIdOf, type Business} from '../domain/spaces';
import {householdTotals, totalsOf, transferFromBusinesses} from '../domain/summary';
import type {Transaction} from '../domain/types';
import {getAttachments} from './attachmentService';
import {loadHousehold, moveSelected} from './moveTransactions';

const fake = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const docs = new Map<string, Row>();
  const state = {
    attempt: 0, failAt: 0, loseReplyAt: 0, switchAfterCommit: false, pending: false,
    switchAfterCollection: '', reads: [] as string[],
  };
  const auth = {currentUser: {uid: 'demo-owner'}};
  const key = (_db: unknown, ...parts: string[]) => parts.join('/');
  const read = (path: string) => ({
    id: path.slice(path.lastIndexOf('/') + 1),
    data: () => structuredClone(docs.get(path)),
    exists: () => docs.has(path),
  });
  const sdk = {
    doc: key, collection: key,
    getDoc: async (path: string) => read(path),
    getDocsFromServer: async (path: string) => {
      state.reads.push(path);
      await Promise.resolve();
      if (state.switchAfterCollection && path.endsWith('/' + state.switchAfterCollection)) auth.currentUser = {uid: 'new-demo-owner'};
      return {
        metadata: {hasPendingWrites: state.pending},
        docs: [...docs.keys()].filter(k => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/')).map(read),
      };
    },
    runTransaction: async (_db: unknown, work: (tx: {
      get: (path: string) => Promise<ReturnType<typeof read>>; set: (path: string, data: Row) => void; delete: (path: string) => void;
    }) => Promise<void>) => {
      const attempt = ++state.attempt;
      const writes = new Map<string, Row | null>();
      await work({
        get: async path => {
          if (writes.size) throw Error('mock requires reads before writes');
          return read(path);
        },
        set: (path, data) => {writes.set(path, structuredClone(data));},
        delete: path => {writes.set(path, null);},
      });
      if (attempt === state.failAt) throw Error('simulated failure before commit');
      for (const [k, v] of writes) {
        if (v) docs.set(k, v);
        else docs.delete(k);
      }
      if (state.switchAfterCommit) auth.currentUser = {uid: 'new-demo-owner'};
      if (attempt === state.loseReplyAt) throw Error('simulated lost reply after commit');
    },
  };
  return {docs, sdk, state, auth};
});
vi.mock('./moveStore', () => ({moveStore: async () => ({db: null, sdk: fake.sdk})}));
vi.mock('../firebase/config', () => ({db: null, auth: fake.auth}));
vi.mock('firebase/firestore', () => ({doc: fake.sdk.doc, getDoc: fake.sdk.getDoc}));

const uid = 'demo-owner';
const path = (collection: string, id: string) => ['users', uid, collection, id].join('/');
const target: Business = {id: 'studio', name: 'Studio', excludeFromHousehold: true, sortOrder: 0, createdAt: 1, updatedAt: 1};
const second: Business = {...target, id: 'other-business', name: 'Other Business', excludeFromHousehold: false};
const row = (id: string, type: Transaction['type'], amountAgorot: number): Transaction => ({
  id, type, amountAgorot, date: '2025-11-22', yearMonth: '2025-11', year: 2025, month: 11,
  counterparty: id, categoryId: 'home-category', categoryName: type === 'income' ? 'Project' : 'Supplies',
  paymentMethod: 'credit', note: '', titheStatus: 'exempt', isTithePayment: false, currency: 'ILS',
  createdAt: 1, updatedAt: 1,
});
const put = (collection: string, id: string, data: object) => fake.docs.set(path(collection, id), {...data});
const collectionRows = (collection: string) => [...fake.docs.entries()]
  .filter(([k]) => k.startsWith(path(collection, ''))).map(([,row]) => row as unknown as Transaction);

beforeEach(() => {
  fake.docs.clear();
  fake.auth.currentUser = {uid};
  Object.assign(fake.state, {attempt: 0, failAt: 0, loseReplyAt: 0, switchAfterCommit: false, pending: false, switchAfterCollection: '', reads: []});
  put('businesses', target.id, target);
  put('businesses', second.id, second);
});

describe('move existing household records to a business (synthetic store)', () => {
  it('moves only the selection, retains the receipt and historical values, and excludes the target net', async () => {
    const sale = row('sale', 'income', 80_000);
    const oldBill = {...row('historic-bill', 'expense', 15_000), standingOrderId: 'order'};
    const grocery = row('grocery', 'expense', 4_000);
    for (const r of [sale, oldBill, grocery]) put('householdTransactions', r.id, r);
    const otherSale = {...row('other-sale', 'income', 10_000), businessId: second.id};
    put('businessTransactions', otherSale.id, otherSale);
    const untouched = {standingOrders: {id: 'order', nextDate: '2026-12-22'}, budgets: {id: 'limit', amount: 10_000}, debts: {id: 'debt', amount: 20_000}};
    for (const [kind, v] of Object.entries(untouched)) put(kind, v.id, v);
    const receipt = 'data:image/png;base64,aGVsbG8=';
    put('attachments', oldBill.id, {images: [receipt], updatedAt: 7});
    const snapshot = [...fake.docs.entries()];
    const preview = await loadHousehold(uid, false);
    expect(preview).toHaveLength(3);
    expect([...fake.docs.entries()]).toEqual(snapshot);
    const selected = preview.filter(r => [sale.id, oldBill.id].includes(r.id));
    const progress = vi.fn();
    await moveSelected(uid, false, target, selected, progress);
    expect(progress.mock.calls).toEqual([[2]]);
    expect(collectionRows('householdTransactions')).toEqual([grocery]);
    const allBusiness = collectionRows('businessTransactions');
    const studioRows = allBusiness.filter(r => r.businessId === target.id);
    expect(studioRows.map(r => r.id).sort()).toEqual([oldBill.id, sale.id].sort());
    for (const original of selected) {
      const moved = studioRows.find(r => r.id === original.id)!;
      const expected = {...original};
      delete expected.standingOrderId;
      expect({...moved, businessId: undefined, updatedAt: original.updatedAt, categoryId: original.categoryId})
        .toEqual({...expected, businessId: undefined});
      expect(fake.docs.get(path('categories', moved.categoryId))).toMatchObject({businessId: target.id, scope: 'business', type: moved.type});
    }
    expect(await getAttachments(uid, studioRows.find(r => r.id === oldBill.id)!.id)).toEqual([receipt]);
    expect(fake.docs.get(path('attachments', oldBill.id))).toEqual({images: [receipt], updatedAt: 7});
    for (const [kind, v] of Object.entries(untouched)) expect(fake.docs.get(path(kind, v.id))).toEqual(v);
    expect(fake.docs.get(path('businessTransactions', otherSale.id))).toEqual(otherSale);
    const counted = countedBusinessIds([target, second], defaultDisplayPrefs('both', [target, second]));
    const transfer = transferFromBusinesses(allBusiness.filter(r => counted.includes(businessIdOf(r))));
    expect(totalsOf(studioRows).balanceAgorot).toBe(65_000);
    expect(householdTotals(collectionRows('householdTransactions'), transfer)).toMatchObject({ownIncomeAgorot: 0, fromBusinessAgorot: 10_000, balanceAgorot: 6_000});
    expect(new Set([...collectionRows('householdTransactions'), ...allBusiness].map(r => r.id)).size).toBe(4);
  });

  it('reports only 90 committed rows after an interrupted transfer, then reloads and moves one remaining row', async () => {
    for (let i = 0; i < 91; i++) {
      const r = row('expense-' + i, 'expense', 1200 + i);
      put('householdTransactions', r.id, r);
    }
    const before = await loadHousehold(uid, false);
    fake.state.failAt = 2;
    const progress = vi.fn();
    await expect(moveSelected(uid, false, target, before, progress)).rejects.toThrow('before commit');
    expect(progress.mock.calls).toEqual([[90]]);
    const remaining = await loadHousehold(uid, false);
    expect(remaining).toEqual(before.slice(90));
    expect(collectionRows('businessTransactions')).toHaveLength(90);
    const retryProgress = vi.fn();
    await moveSelected(uid, false, target, remaining, retryProgress);
    expect(retryProgress.mock.calls).toEqual([[1]]);
    expect(await loadHousehold(uid, false)).toEqual([]);
    const moved = collectionRows('businessTransactions');
    expect(moved.map(r => [r.id, r.amountAgorot]).sort()).toEqual(before.map(r => [r.id, r.amountAgorot]).sort());
    expect(new Set(moved.map(r => r.categoryId)).size).toBe(1);
  });

  it('discards a completed preview read after switching accounts', async () => {
    const r = row('old-owner-row', 'expense', 3000);
    put('householdTransactions', r.id, r);
    fake.state.switchAfterCollection = 'householdTransactions';
    await expect(loadHousehold(uid, false)).rejects.toThrow('Account changed');
    expect(fake.state.reads).toEqual([path('householdTransactions', '').slice(0, -1)]);
  });

  it('stops before discovery or writes if the active account changed', async () => {
    const r = row('old-owner-row', 'expense', 3000);
    put('householdTransactions', r.id, r);
    fake.auth.currentUser = {uid: 'new-demo-owner'};
    await expect(moveSelected(uid, false, target, [r], vi.fn())).rejects.toThrow('Account changed');
    expect(fake.state.reads).toEqual([]);
    expect(fake.state.attempt).toBe(0);
  });

  it('does not start a transaction after the account changes during category discovery', async () => {
    const r = row('old-owner-row', 'expense', 3000);
    put('householdTransactions', r.id, r);
    fake.state.switchAfterCollection = 'categories';
    await expect(moveSelected(uid, false, target, [r], vi.fn())).rejects.toThrow('Account changed');
    expect(fake.state.attempt).toBe(0);
    expect(collectionRows('householdTransactions')).toEqual([r]);
  });

  it('does not publish progress to the new session after an old-account commit', async () => {
    const r = row('old-owner-row', 'expense', 3000);
    put('householdTransactions', r.id, r);
    fake.state.switchAfterCommit = true;
    const progress = vi.fn();
    await expect(moveSelected(uid, false, target, [r], progress)).rejects.toThrow('Account changed');
    expect(progress).not.toHaveBeenCalled();
    expect(collectionRows('householdTransactions')).toEqual([]);
    expect(collectionRows('businessTransactions')).toHaveLength(1);
  });

  it('reloads only uncommitted rows when a completion reply is lost after a write', async () => {
    for (let i = 0; i < 91; i++) {
      const r = row('expense-' + i, 'expense', 1200 + i);
      put('householdTransactions', r.id, r);
    }
    const before = await loadHousehold(uid, false);
    const progress = vi.fn();
    fake.state.loseReplyAt = 1;
    await expect(moveSelected(uid, false, target, before, progress)).rejects.toThrow('after commit');
    expect(progress).not.toHaveBeenCalled();
    const remaining = await loadHousehold(uid, false);
    expect(remaining).toEqual(before.slice(90));
    await moveSelected(uid, false, target, remaining, progress);
    expect(progress.mock.calls).toEqual([[1]]);
    expect(await loadHousehold(uid, false)).toEqual([]);
    expect(collectionRows('businessTransactions').map(r => [r.id, r.amountAgorot]).sort())
      .toEqual(before.map(r => [r.id, r.amountAgorot]).sort());
  });

});

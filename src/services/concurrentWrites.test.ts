import { beforeEach, expect, it, vi } from 'vitest';
import type { Debt } from '../domain/debt';
import type { Transaction, StandingOrder } from '../domain/types';
import { saveDebt } from './debtService';
import { saveCustomMethods } from './paymentMethodsService';
import { linkTransactionsToOrder, runDueOrders, saveStandingOrder } from './standingOrderService';

const state = vi.hoisted(() => new Map<string, object>());
vi.mock('../firebase/config', () => ({ db: '' }));
vi.mock('../firebase/cacheFirst', () => ({ onSnapshot: vi.fn() }));
vi.mock('./transactionService', () => ({ transactionsCollection: () => 'ledger' }));
vi.mock('firebase/firestore', () => {
  const path = (...parts: string[]) => parts.filter(Boolean).join('/');
  return {
    doc: path, collection: path,
    runTransaction: async (_db: unknown, work: (tx: unknown) => Promise<unknown>) => {
      const writes = new Map<string, object>();
      const result = await work({
        get(key: string) {
          const value = structuredClone(state.get(key));
          return { data: () => value, exists: () => value !== undefined };
        },
        set(key: string, data: object) { writes.set(key, data); },
      });
      for (const [key, row] of writes) state.set(key, row);
      return result;
    },
  };
});
beforeEach(() => { state.clear(); });

it('applies stale device payment deltas exactly once and rejects an overpayment', async () => {
  const base = {id:'d', payments:[], amountAgorot:100, createdAt:1, updatedAt:1} as unknown as Debt;
  const pay = (id: string) => saveDebt('u', { ...base, payments: [{id, amountAgorot:40, date:'2026-12-23'}] }, base, true);
  await saveDebt('u', base, null);
  await pay('one');
  await pay('two');
  await pay('one');
  await expect(pay('three')).rejects.toThrow('payment conflict');
  expect((state.get('users/u/debts/d') as Debt).payments.map(p => p.id)).toEqual(['one', 'two']);
});

it('preserves the other payment list when a stale client adds a method', async () => {
  await saveCustomMethods('u', 'income', { kind:'add', label:'A' });
  await saveCustomMethods('u', 'expense', { kind:'add', label:'B' });
  expect(state.get('users/u/settings/paymentMethods')).toMatchObject({income:['A'],expense:['B']});
});

it('claims a suggestion once and advances the live cycle only once', async () => {
  const row = {id:'old', createdAt:1, updatedAt:1} as Transaction;
  state.set('ledger/old', row);
  const order = {id:'a', name:'Rent', scope:'household', amountAgorot:500, paymentMethod:'cash',
    active:true, dayOfMonth:5, nextDue:'2026-11-05', createdAt:2, updatedAt:2} as StandingOrder;
  await linkTransactionsToOrder('u', 'household', [row], order, 2);
  await expect(linkTransactionsToOrder('u', 'household', [row], {...order,id:'b'}, 3)).rejects.toThrow();
  expect(state.has('users/u/standingOrders/b')).toBe(false);
  expect(await runDueOrders('u', [order], '2026-11-30', 4)).toBe(1);
  expect(await runDueOrders('u', [order], '2026-11-30', 5)).toBe(0);
  await expect(saveStandingOrder('u', {...order,dayOfMonth:20,nextDue:'2026-11-20'}, order)).rejects.toThrow();
  expect(state.get('users/u/standingOrders/a')).toMatchObject({nextDue:'2026-12-05'});
});

it('merges same-list custom method operations against current data and is retry-safe', async () => {
  const add = (label: string) => saveCustomMethods('u', 'income', {kind:'add',label});
  const remove = (label: string) => saveCustomMethods('u', 'income', {kind:'remove',label});
  await add('A'); await add('B'); await add('A');
  await saveCustomMethods('u', 'expense', {kind:'add',label:'E'});
  expect(state.get('users/u/settings/paymentMethods')).toMatchObject({income:['A','B'],expense:['E']});
  await remove('A'); await add('C'); await remove('A');
  expect(state.get('users/u/settings/paymentMethods')).toMatchObject({income:['B','C'],expense:['E']});
  await expect(add('b')).rejects.toThrow();
  expect(state.get('users/u/settings/paymentMethods')).toMatchObject({income:['B','C'],expense:['E']});
});

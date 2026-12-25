import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { importedTransactionId } from '../domain/import/ids';
import { businessSpace, HOUSEHOLD_SPACE } from '../domain/spaces';
import type { Transaction } from '../domain/types';

const store = vi.hoisted(() => ({
  docs: new Map<string, unknown>(),
  sizes: [] as number[],
  ack: vi.fn<() => Promise<void>>(),
}));

vi.mock('../firebase/config', () => ({ db: {} }));
vi.mock('./transactionService', () => ({
  transactionsCollection: (uid: string, scope: string) => `users/${uid}/${scope}Transactions`,
}));
vi.mock('firebase/firestore', () => ({
  doc: (collection: string, id: string) => `${collection}/${id}`,
  runTransaction: async (_db: unknown, run: (tx: unknown) => Promise<void>) => {
    const writes = new Map<string, unknown>();
    await run({
      get: async (ref: string) => ({ exists: () => store.docs.has(ref) }),
      set: (ref: string, item: unknown) => { writes.set(ref, item); },
    });
    store.sizes.push(writes.size);
    for (const [ref, item] of writes) store.docs.set(ref, item);
    return store.ack();
  },
}));

import { commitImport } from './importService';

const uid = 'synthetic-owner';
const row: Transaction = {
  id: 'synthetic-import', type: 'expense', amountAgorot: 1234, date: '2026-12-17',
  yearMonth: '2026-12', year: 2026, month: 12, counterparty: 'Synthetic merchant',
  categoryId: 'food', categoryName: 'מזון', paymentMethod: 'cash', note: '',
  titheStatus: 'exempt', isTithePayment: false, createdAt: 1, updatedAt: 2,
};

beforeEach(() => {
  vi.useFakeTimers();
  store.docs.clear();
  store.sizes.length = 0;
  store.ack.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

it('writes 200+200+1 in the requested business and reuses the same document ids on repeat', async () => {
  const space = businessSpace('synthetic-shop');
  const items = Array.from({ length: 401 }, (_, i): Transaction => ({
    ...row, id: importedTransactionId(space.key, `synthetic-row-${i}`), businessId: space.businessId,
  }));

  for (let retry = 0; retry < 2; retry++) {
    const write = await commitImport(uid, space, items);
    expect(write.outcome).toBe('synced');
    await expect(write.settled).resolves.toBeUndefined();
  }
  expect(vi.getTimerCount()).toBe(0);
  expect(store.sizes).toEqual([200, 200, 1, 0, 0, 0]);
  expect(store.docs.size).toBe(401);
  expect([...store.docs.keys()]).toEqual(items.map(t => `users/${uid}/businessTransactions/${t.id}`));
  expect(store.docs.get(`users/${uid}/businessTransactions/${items[0]!.id}`)).toEqual(items[0]);
});

it('reports queued at four seconds and exposes the original late failure', async () => {
  let reject!: (error: Error) => void;
  store.ack.mockReturnValueOnce(new Promise<void>((_, fail) => { reject = fail; }));
  const returned = vi.fn();
  const importing = commitImport(uid, HOUSEHOLD_SPACE, [row]);
  void importing.then(returned);
  await vi.advanceTimersByTimeAsync(3_999);
  expect(returned).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  const write = await importing;
  expect(write.outcome).toBe('queued');

  const error = new Error('synthetic late failure');
  const settled = expect(write.settled).rejects.toBe(error);
  reject(error);
  await settled;
});

it('rejects rather than reports queued if acknowledgment already failed', async () => {
  const error = new Error('synthetic early failure');
  store.ack.mockRejectedValueOnce(error);
  await expect(commitImport(uid, HOUSEHOLD_SPACE, [row])).rejects.toBe(error);
  expect(vi.getTimerCount()).toBe(0);
});

it('preserves edits made on another device before retry', async () => {
  const ref = 'users/' + uid + '/householdTransactions/' + row.id;
  store.docs.set(ref, { ...row, note: 'edited' });
  await commitImport(uid, HOUSEHOLD_SPACE, [row]);
  expect(store.docs.get(ref)).toMatchObject({ note: 'edited' });
});

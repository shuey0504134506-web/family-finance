import { beforeEach, expect, it, vi } from 'vitest';
import type { RestorePlan } from '../domain/restore';

const fixture = vi.hoisted(() => ({
  auth: { currentUser: { uid: 'synthetic-owner' } },
  stored: new Map<string, unknown>(),
  transactionReadCounts: [] as number[],
  settingsWrites: vi.fn(),
}));

vi.mock('../firebase/config', () => ({ auth: fixture.auth, db: {} }));
vi.mock('./localAccount', () => ({ isLocalAccount: () => true }));
vi.mock('./recoveryStore', () => ({}));
vi.mock('./deviceUser', () => ({}));
vi.mock('firebase/auth', () => ({}));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...parts: string[]) => parts.join('/'),
  setDoc: fixture.settingsWrites,
  runTransaction: async (
    _db: unknown,
    fn: (tx: { get: (ref: string) => Promise<{ exists: () => boolean }>; set: (ref: string, data: unknown) => void }) => Promise<number>,
  ) => {
    let reads = 0;
    const pending = new Map<string, unknown>();
    const added = await fn({
      get: async ref => { reads += 1; return { exists: () => fixture.stored.has(ref) }; },
      set: (ref, data) => { pending.set(ref, data); },
    });
    fixture.transactionReadCounts.push(reads);
    for (const [ref, data] of pending) fixture.stored.set(ref, data);
    return added;
  },
}));

import { applyRestore } from './accountService';

const uid = 'synthetic-owner';
const household = `users/${uid}/householdTransactions`;
const attachments = `users/${uid}/attachments`;
const receipt = { transactionId: 'entry-1', marker: 'synthetic-receipt' };
const restorePlan: RestorePlan = {
  businesses: [], categories: [], debts: [], standingOrders: [], budgets: [],
  tasks: [], shoppingItems: [], businessTransactions: [], extraSettings: [],
  householdTransactions: Array.from({ length: 26 }, (_, i) => ({
    id: `entry-${i}`, data: { amountAgorot: 1234, counterparty: 'synthetic-merchant' },
  })),
  attachments: Array.from({ length: 6 }, (_, i) => ({ id: `receipt-${i}`, data: receipt })),
  settings: { titheBps: 1000 },
  invalid: 0,
};

beforeEach(() => {
  fixture.stored.clear();
  fixture.transactionReadCounts.length = 0;
  fixture.settingsWrites.mockReset();
});

it('restores only missing documents, preserves receipts, and adds nothing on retry', async () => {
  const existing = { amountAgorot: 700 };
  fixture.stored.set(`${household}/entry-0`, existing);
  await expect(applyRestore(uid, restorePlan, false)).resolves.toBe(31);
  expect(fixture.stored.get(`${household}/entry-0`)).toBe(existing);
  expect(fixture.stored.get(`${household}/entry-1`)).toEqual({ amountAgorot: 1234, counterparty: 'synthetic-merchant' });
  expect(fixture.stored.get(`${attachments}/receipt-1`)).toEqual(receipt);
  expect(fixture.transactionReadCounts).toEqual([25, 1, 5, 1]);
  expect(fixture.settingsWrites).not.toHaveBeenCalled();
  await expect(applyRestore(uid, restorePlan, false)).resolves.toBe(0);
  expect(fixture.stored.size).toBe(32);
});

it('replaces main settings only when explicitly requested', async () => {
  await applyRestore(uid, restorePlan, true);
  expect(fixture.settingsWrites).toHaveBeenCalledExactlyOnceWith(`users/${uid}/settings/main`, {
    titheBps: 1000, updatedAt: expect.any(Number),
  });
});

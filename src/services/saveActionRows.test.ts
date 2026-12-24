import { beforeEach, expect, it, vi } from 'vitest';
import { businessSpace, HOUSEHOLD_SPACE } from '../domain/spaces';
import type { Row } from '../domain/aiActionRows';
import type { Category } from '../domain/types';
import { saveActionRows } from './saveActionRows';

const batch = vi.hoisted(() => ({ set: vi.fn(), commit: vi.fn() }));
vi.mock('../firebase/config', () => ({ db: {}, auth: { currentUser: { uid: 'u' } } }));
vi.mock('firebase/firestore', () => ({
  doc: (_: unknown, ...path: string[]) => path.join('/'),
  writeBatch: () => batch,
}));
vi.mock('./transactionService', () => ({ transactionsCollection: vi.fn() }));
vi.mock('./moveStore', () => ({ moveStore: vi.fn() }));

const check: Row = {
  id: 'c',
  kind: 'transaction',
  type: 'expense',
  amountText: '12.34',
  date: '2026-12-22',
  currency: 'ILS',
  counterparty: 'test',
  categoryId: 'food',
  payment: 'check',
  title: 'item',
  remind: 'none',
  note: '',
  remindDate: '',
  direction: '',
  dueDate: '',
  debtCategory: '',
  createdAt: 1,
  titheStatus: 'liable',
  isTithePayment: false,
};
const item: Row = { ...check, id: 'g', kind: 'shopping' };
const category: Category = {
  id: 'food',
  name: 'food',
  scope: 'household',
  type: 'expense',
  active: true,
  isDefault: false,
  sortOrder: 0,
  createdAt: 1,
  updatedAt: 1,
};
beforeEach(() => {
  vi.clearAllMocks();
});

it('rejects a changed account before staging any data', async () => {
  await expect(saveActionRows('other', HOUSEHOLD_SPACE, [item], [], {}, undefined)).rejects.toThrow(
    'Account changed',
  );
  expect(batch.set).not.toHaveBeenCalled();
  expect(batch.commit).not.toHaveBeenCalled();
});
it('waits for the missing cheque date without committing preceding rows', async () => {
  expect(await saveActionRows('u', HOUSEHOLD_SPACE, [item, check], [category], {}, 'manual')).toBe(check);
  expect(batch.commit).not.toHaveBeenCalled();
});
it.each(['main', 'second'])(
  'commits a shopping item and pending cheque in business %s once',
  async (businessId) => {
    await saveActionRows(
      'u',
      businessSpace(businessId),
      [item, check],
      [{ ...category, scope: 'business', businessId }],
      { c: '2027-01-02' },
      'automatic',
    );
    expect(batch.set).toHaveBeenCalledTimes(2);
    expect(batch.set).toHaveBeenCalledWith('users/u/shoppingItems/g', expect.objectContaining({ businessId }));
    expect(batch.set).toHaveBeenCalledWith(
      'users/u/settings/cheque_c',
      expect.objectContaining({
        kind: 'cheque',
        issued: '2026-12-22',
        transaction: expect.objectContaining({ date: '2027-01-02', amountAgorot: 1234 }),
      }),
    );
    const transaction = batch.set.mock.calls[1][1].transaction;
    if (businessId === 'main') expect(transaction).not.toHaveProperty('businessId');
    else expect(transaction.businessId).toBe(businessId);
    expect(batch.commit).toHaveBeenCalledOnce();
  },
);

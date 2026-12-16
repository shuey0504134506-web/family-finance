import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../domain/types';

const writes = vi.hoisted(() => ({ order: vi.fn(), transaction: vi.fn() }));
vi.mock('./standingOrderService', () => ({ saveStandingOrder: writes.order }));
vi.mock('./transactionService', () => ({ saveTransaction: writes.transaction }));

import { queueTransactionFormSave } from './transactionFormSave';

const row: Transaction = {
  id: 'synthetic-entry', type: 'expense', amountAgorot: 1234,
  date: '2026-12-31', yearMonth: '2026-12', year: 2026, month: 12,
  counterparty: 'Synthetic shop', categoryId: 'food', categoryName: 'מזון',
  paymentMethod: 'cash', note: '', titheStatus: 'exempt', isTithePayment: false,
  businessId: 'synthetic-business', createdAt: 1, updatedAt: 2,
};
const scope = 'business';
const uid = 'synthetic-owner';

afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

describe('transaction form write queue', () => {
  it('queues a new order before its expense and does not wait for either server response', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T12:00:00Z'));
    const pending = new Promise(() => { /* simulated offline write */ });
    writes.order.mockReturnValue(pending);
    writes.transaction.mockReturnValue(pending);
    const transaction = { ...row, standingOrderId: 'synthetic-order' };
    const reportFailure = vi.fn();
    const order = queueTransactionFormSave({ uid, scope, transaction, reportFailure });
    expect(order).toMatchObject({
      id: 'synthetic-order', scope, businessId: 'synthetic-business', amountAgorot: 1234,
      dayOfMonth: 31, nextDue: '2027-01-31',
    });
    expect(writes.order).toHaveBeenCalledExactlyOnceWith(uid, order);
    expect(writes.transaction).toHaveBeenCalledExactlyOnceWith(uid, scope, transaction);
    expect(writes.order.mock.invocationCallOrder[0]).toBeLessThan(writes.transaction.mock.invocationCallOrder[0]);
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it('does not create a second order when editing a linked expense, or for a regular expense', () => {
    writes.transaction.mockResolvedValue(undefined);
    const reportFailure = vi.fn();
    const linked = { ...row, standingOrderId: 'already-linked' };
    expect(queueTransactionFormSave({ uid, scope, transaction: linked, existingOrderId: 'already-linked', reportFailure })).toBeNull();
    expect(queueTransactionFormSave({ uid, scope, transaction: row, reportFailure })).toBeNull();
    expect(writes.order).not.toHaveBeenCalled();
    expect(writes.transaction.mock.calls).toEqual([[uid, scope, linked], [uid, scope, row]]);
  });

  it('surfaces independent failures without preventing the other write from being queued', async () => {
    writes.order.mockRejectedValue(new Error('synthetic order write error'));
    writes.transaction.mockRejectedValue(new Error('synthetic entry write error'));
    const reportFailure = vi.fn();
    queueTransactionFormSave({ uid, scope, transaction: { ...row, standingOrderId: 'new' }, reportFailure });
    await Promise.resolve();
    expect(reportFailure.mock.calls.map(([message]) => message)).toEqual([
      'לא הצלחנו לשמור את הוראת הקבע. יש לנסות שוב.',
      'לא הצלחנו לסנכרן פעולה אחרונה, והיא לא נשמרה בשרת. יש לבדוק ולהזין אותה שוב.',
    ]);
  });
});

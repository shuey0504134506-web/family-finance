import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../domain/types';
import { findStandingOrderSuggestions } from './standingOrderSuggestions';

const first: Transaction = {
  id: 'synthetic-first', type: 'expense', amountAgorot: 3650, date: '2026-12-17',
  yearMonth: '2026-12', month: 12, year: 2026, counterparty: 'Synthetic shop',
  categoryId: 'food', categoryName: 'מזון', paymentMethod: 'cash', note: '',
  titheStatus: 'liable', isTithePayment: false, createdAt: 1, updatedAt: 1,
};
const later = { ...first, id: 'synthetic-later', date: '2027-01-17', yearMonth: '2027-01', month: 1, year: 2027 };

afterEach(() => vi.useRealTimers());

describe('optional standing-order suggestions', () => {
  it('returns existing matches on time and cancels the unused timer', async () => {
    vi.useFakeTimers();
    const loader = vi.fn().mockResolvedValue([later, { ...later, id: 'different', counterparty: 'Different business' }]);
    await expect(findStandingOrderSuggestions(first, loader)).resolves.toEqual([later]);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('returns no suggestions on failure', async () => {
    vi.useFakeTimers();
    await expect(findStandingOrderSuggestions(first, async () => { throw Error('offline'); })).resolves.toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops waiting after 1.5 seconds without letting a late read change the result', async () => {
    vi.useFakeTimers();
    let resolveLater!: (transactions: Transaction[]) => void;
    const read = new Promise<Transaction[]>((resolve) => { resolveLater = resolve; });
    const completed = vi.fn();
    const result = findStandingOrderSuggestions(first, () => read).then(completed);
    await vi.advanceTimersByTimeAsync(1499);
    expect(completed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await result;
    resolveLater([later]);
    await Promise.resolve();
    expect(completed).toHaveBeenCalledExactlyOnceWith([]);
  });
});

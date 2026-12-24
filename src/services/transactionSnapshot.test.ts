import { describe, expect, it, vi } from 'vitest';
import type { TransactionRecord } from '../domain/types';

const callbacks = vi.hoisted(() => ({ next: null as null | ((snapshot: {docs: unknown[]}) => void), error: null as null | ((error: Error) => void), starts: 0 }));
vi.mock('../firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn() }));
vi.mock('../firebase/cacheFirst', () => ({ onSnapshot: (_q: unknown, _options: unknown, next: typeof callbacks.next, error: typeof callbacks.error) => {
  callbacks.next = next; callbacks.error = error; callbacks.starts++;
  return () => undefined;
} }));
import { peekTransactionSnapshot, subscribeMonthTransactions, subscribeTransactionsUpTo } from './transactionService';

describe('warm transaction snapshots', () => {
  it('reuses the first snapshot synchronously, including a genuinely empty result, and isolates account and query keys', () => {
    vi.useFakeTimers();
    try {
      const stop = subscribeMonthTransactions('synthetic-a', 'household', '2026-11', () => undefined, () => undefined);
      expect(peekTransactionSnapshot('synthetic-a', 'household', 'month', '2026-11')).toBeNull();
      callbacks.next?.({ docs: [] });
      expect(peekTransactionSnapshot('synthetic-a', 'household', 'month', '2026-11')).toEqual([]);
      stop();
      const onChange = vi.fn();
      const again = subscribeMonthTransactions('synthetic-a', 'household', '2026-11', onChange, () => undefined);
      expect(onChange).toHaveBeenCalledWith([]);
      expect(callbacks.starts).toBe(1);
      expect(peekTransactionSnapshot('synthetic-b', 'household', 'month', '2026-11')).toBeNull();
      expect(peekTransactionSnapshot('synthetic-a', 'business', 'month', '2026-11')).toBeNull();
      expect(peekTransactionSnapshot('synthetic-a', 'household', 'month', '2026-10')).toBeNull();
      expect(peekTransactionSnapshot('synthetic-a', 'household', 'upTo', '2026-11')).toBeNull();
      again();
      vi.advanceTimersByTime(60_000);
      expect(peekTransactionSnapshot('synthetic-a', 'household', 'month', '2026-11')).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it('invalidates a failed historical subscription', () => {
    const stop = subscribeTransactionsUpTo('synthetic-c','household','9999-12', () => undefined, () => undefined);
    callbacks.next?.({ docs: [] });
    expect(peekTransactionSnapshot('synthetic-c','household','upTo','9999-12')).toEqual([]);
    callbacks.error?.(new Error('test failure'));
    expect(peekTransactionSnapshot('synthetic-c','household','upTo','9999-12')).toBeNull();
    vi.useFakeTimers(); stop(); vi.runAllTimers(); vi.useRealTimers();
  });
});

it('preserves monthly tie order, historical order and offline-to-server metadata', () => {
  vi.useFakeTimers();
  try {
    const makeDoc = (id: string, createdAt: number, fromCache: boolean, hasPendingWrites: boolean) => ({
      id, data: () => ({ id: 'ignored', date: '2026-12-16', createdAt }),
      metadata: { fromCache, hasPendingWrites },
    });
    const month = vi.fn<(rows: TransactionRecord[]) => void>();
    const endMonth = subscribeMonthTransactions('contract', 'household', '2026-12', month, vi.fn());
    const cached = [makeDoc('old', 1, true, false), makeDoc('new', 2, true, true)];
    callbacks.next?.({ docs: cached });
    expect(month.mock.lastCall?.[0].map(({ id, pendingSync, serverConfirmed }) => [id, pendingSync, serverConfirmed]))
      .toEqual([['new', true, false], ['old', false, false]]);
    callbacks.next?.({ docs: [makeDoc('old', 1, false, false), makeDoc('new', 2, false, false)] });
    expect(month.mock.lastCall?.[0].map(({ id, pendingSync, serverConfirmed }) => [id, pendingSync, serverConfirmed]))
      .toEqual([['new', false, true], ['old', false, true]]);
    endMonth();

    const history = vi.fn<(rows: TransactionRecord[]) => void>();
    const endHistory = subscribeTransactionsUpTo('contract', 'household', '2026-12', history, vi.fn());
    callbacks.next?.({ docs: cached });
    expect(history.mock.lastCall?.[0].map(({ id }) => id)).toEqual(['old', 'new']);
    endHistory();
    vi.runAllTimers();
  } finally { vi.useRealTimers(); }
});

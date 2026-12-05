import { describe, expect, it } from 'vitest';
import type { TransactionRecord } from './types';
import { trackSyncConfirmation } from './syncConfirmation';

const row = (updatedAt: number, pendingSync: boolean, serverConfirmed = false) =>
  ({ id: 'synthetic', updatedAt, pendingSync, serverConfirmed }) as TransactionRecord;

describe('transaction sync confirmation', () => {
  it('waits for the server instead of interpreting a cache snapshot as an acknowledgement', () => {
    const pending = trackSyncConfirmation(new Map(), [row(42, true)]);
    const cache = trackSyncConfirmation(pending.waiting, [row(42, false)]);
    expect(cache.confirmed).toEqual([]);
    expect(trackSyncConfirmation(cache.waiting, [row(42, false, true)]).confirmed).toEqual(['synthetic']);
  });
  it('does not report a rejected edit reverting to an older revision as synced', () => {
    const pending = trackSyncConfirmation(new Map(), [row(42, true)]);
    const rollback = trackSyncConfirmation(pending.waiting, [row(41, false, true)]);
    expect(rollback.confirmed).toEqual([]);
    expect(rollback.waiting.size).toBe(0);
  });
});

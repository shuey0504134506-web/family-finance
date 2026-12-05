import type { TransactionRecord } from './types';

/** Only a server-confirmed, unchanged write may transition from pending to synced.
 * The pending version is retained while waiting for a non-cache snapshot. */
export function trackSyncConfirmation(previous: ReadonlyMap<string, number>, items: readonly TransactionRecord[]): {
  waiting: Map<string, number>;
  confirmed: string[];
} {
  const waiting = new Map<string, number>();
  const confirmed: string[] = [];
  for (const item of items) {
    if (item.pendingSync) {
      waiting.set(item.id, item.updatedAt);
    } else if (previous.get(item.id) === item.updatedAt) {
      if (item.serverConfirmed) confirmed.push(item.id);
      else waiting.set(item.id, item.updatedAt);
    }
    // A different version is a rollback or concurrent edit, not our confirmation.
  }
  return { waiting, confirmed };
}

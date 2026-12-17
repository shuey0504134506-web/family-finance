import { findSimilarAfter } from '../domain/standingOrder';
import type { Transaction } from '../domain/types';

const WAIT_MS = 1500;

/** A suggestion is optional; a slow or failed read must not hold the saved form open. */
export async function findStandingOrderSuggestions(
  transaction: Transaction,
  loadLater: () => Promise<Transaction[]>,
): Promise<Transaction[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let later: Transaction[];
  try {
    const cutoff = new Promise<Transaction[]>((resolve) => {
      timer = setTimeout(() => resolve([]), WAIT_MS);
    });
    later = await Promise.race([loadLater(), cutoff]);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
  return findSimilarAfter(transaction, later);
}

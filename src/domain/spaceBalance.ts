import { businessIdOf } from './spaces';
import { householdTotals, totalsOf, transferFromBusinesses } from './summary';
import type { BusinessTransferMode, Transaction } from './types';

type Entry = Pick<Transaction, 'date' | 'type' | 'amountAgorot' | 'businessId'>;

export function earliestDate(...groups: (readonly {date:string}[])[]) {
  let since: string | null = null;
  for (const rows of groups) {
    for (const row of rows) if (since === null || row.date < since) since = row.date;
  }
  return since;
}

/** Null selects the household. Empty history differs from a zero net balance. */
export function spaceBalance(
  businesses: readonly Entry[],
  home: readonly Entry[],
  businessId: string | null,
  included: readonly string[],
  mode: BusinessTransferMode,
) {
  if (businessId !== null) {
    const own = businesses.filter(row => businessIdOf(row) === businessId);
    return own.length ? { balanceAgorot: totalsOf(own).balanceAgorot, since: earliestDate(own) } : null;
  }
  const counted = new Set(included);
  const rows = businesses.filter(row => counted.has(businessIdOf(row)));
  const transfer = transferFromBusinesses(rows, mode);
  if (!home.length && transfer === 0) return null;
  return { balanceAgorot: householdTotals(home, transfer).balanceAgorot, since: earliestDate(home, rows) };
}

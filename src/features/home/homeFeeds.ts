import type { MonthStatus } from '../../domain/dates';
import type { Scope } from '../../domain/types';

/** Which existing feeds contribute to Home, separately from what blocks the monthly balance. */
export function homeTransactionFeeds(
  scope: Scope, countedBusinessCount: number, hasHousehold: boolean, monthStatus: MonthStatus,
) {
  const household = scope === 'household';
  const business = !household || countedBusinessCount > 0;
  const previous = monthStatus !== 'future';
  return {
    monthBusiness: business,
    monthHousehold: household,
    previousBusiness: previous && business,
    previousHousehold: previous && household,
    historyBusiness: business,
    historyHousehold: household && hasHousehold,
  };
}

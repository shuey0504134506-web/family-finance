import type { YearMonth } from '../domain/dates';
import type { Scope } from '../domain/types';
import { useTransactionFeed } from './useTransactionFeed';

/** פעולות של חודש אחד, בזמן אמת. */
export function useMonthTransactions(uid: string, scope: Scope, yearMonth: YearMonth, enabled: boolean) {
  return useTransactionFeed('month', uid, scope, yearMonth, enabled);
}

import type { YearMonth } from '../domain/dates';
import type { Scope } from '../domain/types';
import { useTransactionFeed } from './useTransactionFeed';

/** כל הפעולות עד סוף החודש הנבחר, בזמן אמת. */
export function useTransactionsUpTo(uid: string, scope: Scope, yearMonth: YearMonth, enabled: boolean) {
  const { items, all, loading, error } = useTransactionFeed('upTo', uid, scope, yearMonth, enabled);
  return { items, all, loading, error };
}

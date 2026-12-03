import { useEffect, useState } from 'react';
import { useConvertedTransactions } from './useConvertedTransactions';
import type { YearMonth } from '../domain/dates';
import type { Scope, TransactionRecord } from '../domain/types';
import { peekTransactionSnapshot, subscribeMonthTransactions, subscribeTransactionsUpTo } from '../services/transactionService';

interface TransactionResult {
  /** לחישובים: פעולות במטבע הראשי, כולל פעולות שהומרו לפי שער יום הפעולה. */
  items: TransactionRecord[];
  /** הפעולות במטבע המקורי, כולל פעולות ששער ההמרה שלהן עוד לא הגיע. */
  all: TransactionRecord[];
  loading: boolean;
  error: Error | null;
}

const EMPTY: TransactionRecord[] = [];
type FeedKind = 'month' | 'upTo';
const listeners = { month: subscribeMonthTransactions, upTo: subscribeTransactionsUpTo };

export function useTransactionFeed(
  kind: FeedKind,
  uid: string,
  scope: Scope,
  yearMonth: YearMonth,
  enabled: boolean,
): TransactionResult & { retry: () => void } {
  const key = `${uid}|${scope}|${kind}|${yearMonth}`;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    key: string;
    items: TransactionRecord[];
    error: Error | null;
  }>(() => {
    const cached = enabled ? peekTransactionSnapshot(uid, scope, kind, yearMonth) : null;
    return { key: cached === null ? '' : key, items: cached ?? [], error: null };
  });

  useEffect(() => {
    if (!enabled) return;
    return listeners[kind](
      uid,
      scope,
      yearMonth,
      (items) => setState({ key, items, error: null }),
      (error) => setState({ key, items: [], error }),
    );
  }, [uid, scope, kind, yearMonth, enabled, key, attempt]);

  const isCurrent = enabled && state.key === key;
  const converted = useConvertedTransactions(isCurrent ? state.items : EMPTY);
  return {
    items: converted.items,
    all: converted.all,
    loading: enabled && !isCurrent,
    error: isCurrent ? state.error : null,
    retry: () => {
      setState({ key: '', items: [], error: null });
      setAttempt((n) => n + 1);
    },
  };
}

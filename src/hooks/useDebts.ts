import type { Debt } from '../domain/debt';
import { subscribeDebts } from '../services/debtService';
import { useAccountSubscription } from './useAccountSubscription';

const empty: Debt[] = [];

export function useDebts(uid: string): { debts: Debt[]; loading: boolean; error: boolean } {
  const { data, loading, error } = useAccountSubscription(uid, subscribeDebts);
  return { debts: data ?? empty, loading, error };
}

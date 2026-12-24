import { useMemo } from 'react';
import { debtCatalogForSpace } from '../domain/debtCategoryCatalog';
import { subscribeHiddenDebtCategories } from '../services/debtCategoriesService';
import { useAccountSubscription } from './useAccountSubscription';

export function useHiddenDebtCategories(uid: string, space: string) {
  const { data, loading, error } = useAccountSubscription(uid, subscribeHiddenDebtCategories, true);
  return useMemo(() => ({
    ...debtCatalogForSpace(data ?? [], space), loading, error,
  }), [data, space, loading, error]);
}

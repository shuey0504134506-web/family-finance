import { useEffect, useMemo, useState } from 'react';
import { debtCatalogForSpace, type DebtCatalogEntry } from '../domain/debtCategoryCatalog';
import { subscribeHiddenDebtCategories } from '../services/debtCategoriesService';

export function useHiddenDebtCategories(uid: string, space: string) {
  const [snapshot, setSnapshot] = useState<{ uid: string; entries: DebtCatalogEntry[] }>();
  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeHiddenDebtCategories(uid, (entries) => {
      if (active) setSnapshot({ uid, entries });
    }, () => {
      // Keep the last valid snapshot for this account on a transient read error.
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [uid]);
  return useMemo(() => debtCatalogForSpace(snapshot?.uid === uid ? snapshot.entries : [], space), [snapshot, uid, space]);
}

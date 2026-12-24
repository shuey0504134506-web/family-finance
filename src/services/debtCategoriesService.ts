import { doc, runTransaction, type Unsubscribe } from 'firebase/firestore';
import { onSnapshot } from '../firebase/cacheFirst';
import { db } from '../firebase/config';
import { isDebtCatalog, updateDebtCategoryVisibility, type DebtCatalogEntry } from '../domain/debtCategoryCatalog';

export function subscribeHiddenDebtCategories(
  uid: string,
  onChange: (entries: DebtCatalogEntry[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(doc(db, 'users', uid, 'settings', 'debtCategories'), (snapshot) => {
    const entries = snapshot.data()?.hidden ?? [];
    if (isDebtCatalog(entries)) onChange(entries);
    else onError(Error('Invalid debt category catalog'));
  }, onError);
}

export function setDebtHidden(uid: string, space: string, name: string, hide: boolean): Promise<void> {
  const ref = doc(db, 'users', uid, 'settings', 'debtCategories');
  // Read the latest catalog before replacing it; a cached whole-document write can erase other spaces.
  return runTransaction(db, async (transaction) => {
    const entries = (await transaction.get(ref)).data()?.hidden ?? [];
    if (!isDebtCatalog(entries)) throw Error('Invalid debt category catalog');
    transaction.set(ref, { hidden: updateDebtCategoryVisibility(entries, space, name, hide), updatedAt: Date.now() });
  });
}

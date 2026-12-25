import { collection, deleteDoc, doc, runTransaction, type Unsubscribe } from 'firebase/firestore';
import { onSnapshot } from '../firebase/cacheFirst';
import { db } from '../firebase/config';
import { validatePayment, type Debt } from '../domain/debt';

/** כל החובות של המשתמש (מעטים), מהחדש לישן. */
export function subscribeDebts(
  uid: string,
  onChange: (debts: Debt[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, 'users', uid, 'debts'),
    (snapshot) => {
      const debts = snapshot.docs.map((d) => ({ ...(d.data() as Debt), id: d.id }));
      debts.sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1));
      onChange(debts);
    },
    onError,
  );
}

export function saveDebt(uid: string, debt: Debt, base: Debt | null, paymentOnly = false): Promise<void> {
  const ref = doc(db, 'users', uid, 'debts', debt.id);
  return runTransaction(db, async tx => {
    const current = (await tx.get(ref)).data() as Debt | undefined;
    if (!base) {
      if (current) throw Error('duplicate debt');
      tx.set(ref, debt);
      return;
    }
    if (!current || current.createdAt !== base.createdAt) throw Error('stale debt');
    if (!paymentOnly) {
      if (current.updatedAt !== base.updatedAt || JSON.stringify(current.payments) !== JSON.stringify(base.payments))
        throw Error('stale debt');
      tx.set(ref, debt);
      return;
    }
    const added = debt.payments.filter(p => !base.payments.some(old => old.id === p.id));
    const removed = base.payments.filter(p => !debt.payments.some(next => next.id === p.id));
    const payments = current.payments.filter(p => !removed.some(old => old.id === p.id));
    for (const p of added) {
      const existing = payments.find(old => old.id === p.id);
      if (existing && existing.amountAgorot === p.amountAgorot && existing.date === p.date) continue;
      if (existing || validatePayment({ ...current, payments }, p.amountAgorot, p.date)) throw Error('payment conflict');
      payments.push(p);
    }
    if (payments.length === current.payments.length && !removed.length) return;
    tx.set(ref, { ...current, payments, updatedAt: Math.max(current.updatedAt + 1, debt.updatedAt) });
  });
}

export function deleteDebt(uid: string, id: string): Promise<void> {
  return deleteDoc(doc(db, 'users', uid, 'debts', id));
}

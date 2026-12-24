import { doc, runTransaction, type Unsubscribe } from 'firebase/firestore';
import { onSnapshot } from '../firebase/cacheFirst';
import { db } from '../firebase/config';
import { MAX_CUSTOM_METHODS, MAX_PAYMENT_LABEL, type CustomMethods } from '../domain/payment';

/** אמצעי תשלום שהמשתמש הוסיף, לכל סוג (הכנסה / הוצאה). מסמך אחד, משותף לכל המכשירים. */
export type { CustomMethods } from '../domain/payment';

export const NO_CUSTOM_METHODS: CustomMethods = { income: [], expense: [] };

const clean = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x.length <= MAX_PAYMENT_LABEL)
        .slice(0, MAX_CUSTOM_METHODS)
    : [];

export function subscribeCustomMethods(
  uid: string,
  onChange: (methods: CustomMethods) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', uid, 'settings', 'paymentMethods'),
    (snapshot) => {
      const data = snapshot.data() as { income?: unknown; expense?: unknown } | undefined;
      onChange({ income: clean(data?.income), expense: clean(data?.expense) });
    },
    onError,
  );
}

export function saveCustomMethods(uid: string, type: keyof CustomMethods, methods: CustomMethods): Promise<void> {
  const ref = doc(db, 'users', uid, 'settings', 'paymentMethods');
  return runTransaction(db, async tx => {
    const current = await tx.get(ref);
    const patch = { [type]: methods[type], updatedAt: Date.now() };
    if (current.exists()) tx.set(ref, { ...current.data(), ...patch });
    else tx.set(ref, { ...NO_CUSTOM_METHODS, ...patch });
  });
}

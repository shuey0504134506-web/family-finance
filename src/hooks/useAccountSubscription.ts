import { useEffect, useState } from 'react';

type Subscribe<T> = (uid: string, change: (value: T) => void, error: (cause: Error) => void) => () => void;

interface Resource<T> {
  data: T | undefined;
  loading: boolean;
  error: boolean;
}

interface AccountResource<T> extends Resource<T> {
  uid: string;
}

const pending: Resource<never> = { data: undefined, loading: true, error: false };

/** An earlier account's snapshot or a late emission must not become the current account's data. */
export function useAccountSubscription<T>(uid: string, subscribe: Subscribe<T>, retainOnError = false): Resource<T> {
  const [snapshot, setSnapshot] = useState<AccountResource<T>>();
  useEffect(() => {
    let active = true;
    const unsubscribe = subscribe(uid, data => {
      if (active) setSnapshot({ uid, data, loading: false, error: false });
    }, () => {
      if (active) setSnapshot(previous => ({
        uid, data: retainOnError && previous?.uid === uid ? previous.data : undefined, loading: false, error: true,
      }));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [uid, subscribe, retainOnError]);

  return snapshot?.uid === uid ? snapshot : pending;
}

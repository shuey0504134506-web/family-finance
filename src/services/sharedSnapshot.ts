type Stop = () => void;
type Listener<T> = { next: (value: T) => void; error: (error: Error) => void };
type Start<T> = (next: Listener<T>['next'], error: Listener<T>['error']) => Stop;

interface Subscription<T> {
  listeners: Set<Listener<T>>;
  latest: T | null;
  stop?: Stop;
  expiry?: ReturnType<typeof setTimeout>;
  closed: boolean;
}

/** Shares one upstream listener per key; null is reserved for an unseen snapshot. */
export function createSharedSnapshot<T>(graceMs: number) {
  const subscriptions = new Map<string, Subscription<T>>();

  function close(key: string, entry: Subscription<T>) {
    if (entry.closed) return;
    entry.closed = true;
    if (subscriptions.get(key) === entry) subscriptions.delete(key);
    if (entry.expiry !== undefined) clearTimeout(entry.expiry);
    entry.listeners.clear();
    entry.stop?.();
  }

  function subscribe(key: string, start: Start<T>, next: Listener<T>['next'], error: Listener<T>['error']): Stop {
    const listener = { next, error };
    const existing = subscriptions.get(key);
    const entry: Subscription<T> = existing ?? { listeners: new Set(), latest: null, closed: false };
    if (entry.expiry !== undefined) clearTimeout(entry.expiry);
    entry.expiry = undefined;
    entry.listeners.add(listener);

    if (existing) {
      if (entry.latest !== null) next(entry.latest);
    } else {
      subscriptions.set(key, entry);
      try {
        const stop = start(
          (value) => {
            if (entry.closed) return;
            entry.latest = value;
            for (const subscriber of [...entry.listeners]) {
              if (entry.closed) break;
              if (entry.listeners.has(subscriber)) subscriber.next(value);
            }
          },
          (failure) => {
            if (entry.closed) return;
            const subscribers = [...entry.listeners];
            close(key, entry);
            for (const subscriber of subscribers) subscriber.error(failure);
          },
        );
        // An upstream listener can fail before returning its unsubscribe.
        if (entry.closed) stop();
        else entry.stop = stop;
      } catch (failure) {
        close(key, entry);
        throw failure;
      }
    }

    return () => {
      if (!entry.listeners.delete(listener) || entry.listeners.size > 0) return;
      entry.expiry = setTimeout(() => close(key, entry), graceMs);
    };
  }

  return { subscribe, peek: (key: string) => subscriptions.get(key)?.latest ?? null };
}

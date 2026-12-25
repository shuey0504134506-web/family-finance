import { lazy, useState, type ComponentType, type ReactNode } from 'react';

// A rejected import must not reload the shell or discard the caller's draft.
export function retryScreen<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  failure?: (props: P, retry: () => void, busy: boolean) => ReactNode,
) {
  function Failed(props: P) {
    const [Loaded, setLoaded] = useState<ComponentType<P>>();
    const [busy, setBusy] = useState(false);
    async function retry() {
      setBusy(true);
      try {
        const module = await load();
        setLoaded(() => module.default);
      } catch {
        setBusy(false);
      }
    }
    if (Loaded) return <Loaded {...props} />;
    if (failure) return failure(props, () => void retry(), busy);
    return <div className="card stack" role="alert">
      <p>המסך לא נטען. בדקו את החיבור ונסו שוב.</p>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void retry()}>ניסיון חוזר</button>
    </div>;
  }
  return lazy(() => load().catch(() => ({ default: Failed })));
}
